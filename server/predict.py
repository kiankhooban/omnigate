"""
OmniGate — Task C3: the prediction endpoint (Phase C: Predict & Audit).

Predicts "what happens if I perturb X" by (1) asking Claude to pick 3-5
BIOLOGICAL analogs from the C1 atlas (server/atlas.json) -- blind to their
signatures, so the pick is grounded in pathway/target/domain, never in
numeric similarity -- then (2) COMPUTING the predicted signature as a
deterministic blend of those analogs' REAL measured signatures via
predict_core.blend, and (3) asking Claude a second time to write mechanism/
novelty/worth-testing prose grounded in the analogs and the computed top
genes. The moat: predicted numbers (de_genes, confidence, audit) are always
a computed function of real atlas data, never a model-emitted number.
Claude's only numeric-adjacent output is analog selection (ids) and the
free-text targets/type it infers from the query -- neither is a
measurement.

Honest-failure discipline mirrors engine.py: if Claude's analog ids don't
validate against the atlas (bogus id, or the atlas has nothing biologically
close), predict() never fabricates a measurement -- it returns
status="predicted" with confidence.level="low" and an empty/no-signal
de_genes, exactly like engine.CONTRACT's "honest refusal" for missing
metadata.

Load-once contract: ATLAS and AUDIT are computed at import time, from disk
and from predict_core only -- no Anthropic client, no network call. Tests
never touch these globals: predict() takes atlas/audit as injectable
params so tests pass small synthetic ones and a FAKE client.
"""

import json
import os
import re
from collections import Counter

import numpy as np

from engine import INTERPRET_MODEL
from predict_core import blend, clip_signature, cosine_similarity, leave_one_out

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ATLAS_PATH = os.path.join(SCRIPT_DIR, "atlas.json")

# How many neighbors the startup self-audit leaves out per held-out
# perturbation. Independent of how many analogs Claude picks per query
# (3-5, instructed in the analog-selection prompt below); this is just the
# audit's own k, chosen to match typical neighbor-set size on a 13-item
# atlas without leaving too few candidates.
LOO_K = 3

# How many top |value| genes (by the blended signature) to report as
# de_genes, mixed up/down. Matches the atlas's own top_up/top_down
# convention of 25 entries per perturbation (server/atlas.json, Task C1).
DE_GENES_N = 25

# The clip cap used by predict_core.clip_signature (its default). Genes whose
# blended value sits AT this cap are denominator-blowup artifacts (near-zero
# control mean in a low-expression locus), not trustworthy effect sizes, so
# they are dropped from the reported de_genes. See _top_de_genes.
CLIP_CAP = 10.0

# --- confidence thresholds (documented here since C4 renders confidence.reason) ---
# Coherence = mean pairwise cosine_similarity among the chosen analogs'
# CLIPPED signatures. >=0.5 counts as strong mutual agreement; <0.2 counts
# as disagreement (the analogs are telling different biological stories).
# Values in between are ambiguous, neither confirms nor refutes agreement.
COHERENCE_HIGH = 0.5
COHERENCE_LOW = 0.2

# Domain-fraction penalty: what fraction of the chosen analogs share the
# modal (most common) domain among them. 1.0 = every analog agrees on
# domain ("all-within-domain"). <=0.5 = no domain has a clear majority
# ("all cross-domain": the analogs don't even agree with each other on
# which biological domain is relevant), which alone forces low confidence
# regardless of coherence.
DOMAIN_FRAC_ALL = 1.0
DOMAIN_FRAC_CROSS = 0.5

# Audit anchor: if the modal domain's own cosine_neighbors directional
# accuracy (from the leave-one-out self-audit) is below this floor, the
# atlas has historically been a poor predictor for that domain even with
# oracle neighbor selection -- so a would-be "high" never clears the floor
# and is downgraded to "medium".
AUDIT_ACCURACY_FLOOR = 0.3


def _load_atlas() -> dict:
    with open(ATLAS_PATH) as f:
        return json.load(f)


# Loaded ONCE at import: no Anthropic client, no network. leave_one_out with
# claude_choices=None is the key-free audit (random_neighbors +
# cosine_neighbors arms only); recomputing it per request would be wasted
# work since neither the atlas nor predict_core's math changes at runtime.
ATLAS = _load_atlas()
AUDIT = leave_one_out(ATLAS["perturbations"], k=LOO_K, claude_choices=None)


def _extract_json(text: str) -> dict:
    """Robustly parse a JSON object out of Claude's response text: strips a
    markdown code fence if present (same fence-stripping idea as
    engine.extract_code, but for ```json blocks instead of ```python), then
    json.loads. Raises ValueError (never a raw JSONDecodeError) on failure
    so callers can treat a malformed response as an honest failure instead
    of crashing."""
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    candidate = (m.group(1) if m else text).strip()
    try:
        parsed = json.loads(candidate)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Claude response was not valid JSON: {text!r}") from exc
    if not isinstance(parsed, dict):
        raise ValueError(f"Claude response JSON was not an object: {text!r}")
    return parsed


def _select_analogs(client, query: str, perturbations: list[dict]) -> dict:
    """Claude call #1 (generative, mockable): give Claude the query and the
    atlas's perturbation catalog WITHOUT signatures (id, label, type,
    domain, cell_line, targets only), so any analogy it draws is biological
    (shared pathway/target/domain), not numeric similarity it cannot see.
    Returns the parsed {targets, type, analogs} dict; ids are validated by
    the caller, not here."""
    catalog = [
        {
            "id": p["id"],
            "label": p["label"],
            "type": p["type"],
            "domain": p["domain"],
            "cell_line": p["cell_line"],
            "targets": p["targets"],
        }
        for p in perturbations
    ]
    prompt = (
        "A researcher asks a hypothetical single-cell perturbation question:\n\n"
        f"{query}\n\n"
        "Here is a catalog of REAL measured perturbations in an atlas (id, "
        "label, type, domain, cell_line, targets). Their expression "
        "signatures are NOT shown to you -- choose analogs on BIOLOGICAL "
        "grounds only (shared pathway, shared targets, related domain), "
        "never on a numeric similarity you cannot see:\n\n"
        f"{json.dumps(catalog, indent=2)}\n\n"
        "Return ONLY a JSON object (no prose, no markdown fence) with this "
        "exact shape:\n"
        '{"targets": ["<gene or drug name(s) the query is about>"], '
        '"type": "gene_ko" or "drug", '
        '"analogs": [{"id": "<one of the catalog ids above>", '
        '"reason": "<one sentence, biological>"}]}\n'
        "Choose 3 to 5 analogs. Every id must come from the catalog above."
    )
    resp = client.messages.create(
        model=INTERPRET_MODEL,
        max_tokens=1024,
        messages=[{"role": "user", "content": prompt}],
    )
    raw = "".join(b.text for b in resp.content if getattr(b, "type", None) == "text")
    return _extract_json(raw)


def _decision_layer(client, query: str, analog_ctx: list[dict], de_genes: list[dict]) -> dict:
    """Claude call #2 (generative, mockable): given the query, the chosen
    analogs (label/domain/reason -- no raw signatures), and the ALREADY
    COMPUTED top up/down genes of the blend, write mechanism/novelty/
    worth-testing prose grounded in that computed evidence. Mirrors
    engine.interpret's discipline of embedding the real computed facts and
    forbidding invention beyond them."""
    prompt = (
        f"A researcher asked: {query}\n\n"
        "The predicted response below is a COMPUTED blend of these REAL "
        "measured atlas analogs. Ground every claim in these analogs and "
        "genes; do not invent new analogs, targets, or genes:\n\n"
        f"{json.dumps(analog_ctx, indent=2)}\n\n"
        "The computed top differentially-expressed genes of the blended "
        "prediction (already computed, not for you to alter):\n\n"
        f"{json.dumps(de_genes, indent=2)}\n\n"
        "Return ONLY a JSON object (no prose, no markdown fence) with this "
        "exact shape:\n"
        '{"mechanism": "<2 to 4 sentences on the likely mechanism, '
        'grounded in the analogs above>", "novelty": "<1 to 2 sentences on '
        'how novel this prediction is relative to the analogs>", '
        '"worth_testing": {"verdict": "<short verdict>", "reason": "<1 to '
        '2 sentences>"}}'
    )
    resp = client.messages.create(
        model=INTERPRET_MODEL,
        max_tokens=1024,
        messages=[{"role": "user", "content": prompt}],
    )
    raw = "".join(b.text for b in resp.content if getattr(b, "type", None) == "text")
    return _extract_json(raw)


def _top_de_genes(
    vector: np.ndarray,
    shared_genes: list[str],
    n: int,
    candidate_genes: set[str] | None = None,
) -> list[dict]:
    """Top-n genes of the (already blended+clipped) vector by |value|,
    mapped to shared_genes symbols and split up/down by sign. Ties broken
    by index for determinism.

    When ``candidate_genes`` is given, the ranking is RESTRICTED to that
    pool (the union of the chosen analogs' significance-QC-filtered
    top_up/top_down symbols) and clip-saturated genes are dropped. This is
    the deployed path and it matters: the raw blended vector is dominated by
    ~130+ genes pinned at the ±CLIP_CAP clip cap -- denominator-blowup
    artifacts in low-expression loci (antisense/accession genes) whose true
    log2FC is unknowable. Ranking the raw vector by |value| therefore
    surfaces an alphabetical wall of ±10 junk and buries the real DE signal
    (e.g. MX1/CXCL10/HLA genes at |1-2|). The analogs' own top_up/top_down
    are the real, significant, RPL/RPS/MT--filtered DE genes, so ranking
    within that pool (and dropping anything still at the cap) surfaces
    biology, not artifacts. Falls back to the full-vector ranking when no
    pool is available (e.g. synthetic atlases without top_up/top_down)."""
    if candidate_genes:
        idx_of = {g: i for i, g in enumerate(shared_genes)}
        cand = [idx_of[g] for g in candidate_genes if g in idx_of]
        # Drop clip-saturated (unreliable outlier) genes, then rank by
        # |value| with a deterministic index tie-break.
        cand = [i for i in cand if abs(vector[i]) < CLIP_CAP - 1e-6]
        cand.sort(key=lambda i: (-abs(vector[i]), i))
        order: list[int] = cand[:n]
    else:
        m = min(n, len(vector))
        order = list(np.argsort(-np.abs(vector), kind="stable")[:m])
    return [
        {
            "gene": shared_genes[i],
            "direction": "up" if vector[i] > 0 else "down",
            "score": round(float(abs(vector[i])), 4),
        }
        for i in order
    ]


def _modal_domain(valid_analogs: list[dict], by_id: dict) -> tuple[str, Counter]:
    """The most common domain among the chosen analogs (ties broken by
    first-occurrence order in valid_analogs, so the result is
    deterministic)."""
    domains = [by_id[a["id"]]["domain"] for a in valid_analogs]
    counts = Counter(domains)
    max_count = max(counts.values())
    for d in domains:
        if counts[d] == max_count:
            return d, counts
    raise AssertionError("unreachable: domains is non-empty")


def _coherence(valid_analogs: list[dict], by_id: dict) -> float | None:
    """Mean pairwise cosine_similarity among the chosen analogs' CLIPPED
    signatures. None if fewer than 2 analogs (no pair exists to agree or
    disagree)."""
    sigs = [clip_signature(by_id[a["id"]]["signature"]) for a in valid_analogs]
    if len(sigs) < 2:
        return None
    sims = [
        cosine_similarity(sigs[i], sigs[j])
        for i in range(len(sigs))
        for j in range(i + 1, len(sigs))
    ]
    return float(np.mean(sims))


def _domain_accuracy(audit: dict, domain: str) -> float | None:
    """Mean directional overlap of the audit's cosine_neighbors (oracle)
    arm, restricted to held-outs in `domain`. This anchors confidence to
    how well the atlas can predict THIS domain even under the best-case
    neighbor pick. None if the audit has no held-outs in that domain."""
    vals = [
        r["directional"]
        for r in audit["cosine_neighbors"]["per_perturbation"]
        if r["domain"] == domain
    ]
    return float(np.mean(vals)) if vals else None


def _confidence(valid_analogs: list[dict], by_id: dict, audit: dict) -> tuple[dict, str]:
    """Computed confidence: coherence + domain-fraction + audit-accuracy
    anchor. See the threshold constants above for the exact numbers this
    applies. Returns (confidence_dict, modal_domain)."""
    modal_domain, counts = _modal_domain(valid_analogs, by_id)
    n = len(valid_analogs)
    frac_within = counts[modal_domain] / n
    coherence = _coherence(valid_analogs, by_id)
    domain_acc = _domain_accuracy(audit, modal_domain)

    if coherence is not None and coherence < COHERENCE_LOW:
        level = "low"
        reason = (
            f"{n} analogs disagree with each other (mean pairwise agreement "
            f"{coherence:.2f} < {COHERENCE_LOW}); no consistent signal to predict from."
        )
    elif frac_within <= DOMAIN_FRAC_CROSS:
        level = "low"
        reason = (
            f"analogs split across domains, no dominant domain "
            f"(only {frac_within:.0%} share '{modal_domain}')."
        )
    elif frac_within >= DOMAIN_FRAC_ALL and coherence is not None and coherence >= COHERENCE_HIGH:
        level = "high"
        reason = (
            f"{n} within-domain analogs ('{modal_domain}'), strong mutual "
            f"agreement between analogs (mean pairwise {coherence:.2f})."
        )
        if domain_acc is not None and domain_acc < AUDIT_ACCURACY_FLOOR:
            level = "medium"
            reason += (
                f" Downgraded: the leave-one-out audit shows only "
                f"{domain_acc:.2f} directional accuracy historically for "
                f"'{modal_domain}'."
            )
    else:
        level = "medium"
        coherence_str = f"{coherence:.2f}" if coherence is not None else "n/a (single analog)"
        reason = (
            f"{n} analogs, {counts[modal_domain]} within domain "
            f"'{modal_domain}' (mean pairwise agreement between analogs {coherence_str})."
        )

    coherence_norm = ((coherence if coherence is not None else 0.0) + 1) / 2
    coherence_norm = max(0.0, min(1.0, coherence_norm))
    domain_acc_for_score = domain_acc if domain_acc is not None else 0.0
    score = 0.5 * coherence_norm + 0.3 * frac_within + 0.2 * domain_acc_for_score
    score = max(0.0, min(1.0, round(score, 4)))

    return {"level": level, "score": score, "reason": reason}, modal_domain


def _domain_audit_summary(audit: dict, domain: str | None, perturbations: list[dict]) -> dict:
    """The `audit` field of the return schema: the arms' means restricted
    to `domain` (or the whole atlas if domain is None, e.g. the
    zero-valid-analogs honest-failure case where no domain was chosen),
    plus n and the global arm_difference_ci (predict_core's leave_one_out
    does not compute arm_difference_ci per domain, so the overall CI is
    reported as-is)."""

    def _domain_mean(arm: dict) -> dict | None:
        if domain is None:
            return arm["mean"]
        vals = [r for r in arm["per_perturbation"] if r["domain"] == domain]
        if not vals:
            return None
        return {
            "jaccard": float(np.mean([r["jaccard"] for r in vals])),
            "directional": float(np.mean([r["directional"] for r in vals])),
        }

    n = len(perturbations) if domain is None else sum(1 for p in perturbations if p["domain"] == domain)
    return {
        "domain": domain,
        "n": n,
        "random_neighbors_mean": _domain_mean(audit["random_neighbors"]),
        "cosine_neighbors_mean": _domain_mean(audit["cosine_neighbors"]),
        "arm_difference_ci": audit["arm_difference_ci"],
    }


def _honest_failure(query: str, targets: list, ptype: str, audit: dict, perturbations: list[dict]) -> dict:
    """Zero valid analogs: never fabricate a measurement. status stays
    "predicted" (there is no fake "measured" status), confidence is low,
    de_genes/analogs are empty, and mechanism plainly says the atlas has no
    close analog. No second Claude call is made -- there is nothing real to
    ground decision prose in."""
    reason = "No valid atlas analogs for this query: the atlas has no close biological match."
    return {
        "status": "predicted",
        "query": query,
        "targets": targets,
        "type": ptype,
        "confidence": {"level": "low", "score": 0.0, "reason": reason},
        "de_genes": [],
        "analogs": [],
        "mechanism": "The atlas lacks a close analog for this query; no mechanism can be grounded honestly.",
        "novelty": "",
        "worth_testing": {
            "verdict": "insufficient evidence",
            "reason": "No atlas analog is close enough to ground a prediction.",
        },
        "provenance": "No valid analog found in the atlas; no computed blend was produced.",
        "audit": _domain_audit_summary(audit, None, perturbations),
        "analog_similarity": {},
    }


def predict(client, query: str, atlas: dict | None = None, audit: dict | None = None) -> dict:
    """The C3 prediction: see module docstring for the full pipeline. atlas/
    audit default to the module-loaded globals; tests inject small
    synthetic ones so no real atlas.json or startup audit is required."""
    atlas = ATLAS if atlas is None else atlas
    audit = AUDIT if audit is None else audit
    perturbations = atlas["perturbations"]
    shared_genes = atlas["shared_genes"]
    by_id = {p["id"]: p for p in perturbations}

    try:
        selection = _select_analogs(client, query, perturbations)
    except ValueError:
        selection = {}

    raw_targets = selection.get("targets")
    if isinstance(raw_targets, str):
        targets = [raw_targets]
    elif isinstance(raw_targets, list):
        targets = raw_targets
    else:
        targets = []

    ptype = selection.get("type")
    if ptype not in ("gene_ko", "drug"):
        ptype = "gene_ko"

    raw_analogs = selection.get("analogs") or []

    valid = [
        a for a in raw_analogs
        if isinstance(a, dict) and a.get("id") in by_id
    ]

    if not valid:
        return _honest_failure(query, targets, ptype, audit, perturbations)

    blended = blend([by_id[a["id"]]["signature"] for a in valid])
    # Rank de_genes within the chosen analogs' real significant-DE genes
    # (top_up/top_down), not the raw 13.8k-gene vector, so clip-saturated
    # low-expression artifacts do not bury the signal. See _top_de_genes.
    candidate_genes = {
        d["gene"]
        for a in valid
        for d in by_id[a["id"]].get("top_up", []) + by_id[a["id"]].get("top_down", [])
    }
    de_genes = _top_de_genes(blended, shared_genes, DE_GENES_N, candidate_genes)
    confidence, modal_domain = _confidence(valid, by_id, audit)

    clipped_blend = clip_signature(blended)
    analog_similarity = {
        a["id"]: cosine_similarity(clip_signature(by_id[a["id"]]["signature"]), clipped_blend)
        for a in valid
    }

    analog_ctx = [
        {
            "id": a["id"],
            "label": by_id[a["id"]]["label"],
            "domain": by_id[a["id"]]["domain"],
            "reason": a.get("reason", ""),
        }
        for a in valid
    ]
    try:
        decision = _decision_layer(client, query, analog_ctx, de_genes)
    except ValueError:
        decision = {}

    labels = ", ".join(by_id[a["id"]]["label"] for a in valid)
    provenance = (
        f"Computed blend of {len(valid)} real measured signatures: "
        f"[{labels}]. Predicted, not measured."
    )

    worth_testing = decision.get("worth_testing")
    if not (
        isinstance(worth_testing, dict)
        and isinstance(worth_testing.get("verdict"), str)
        and isinstance(worth_testing.get("reason"), str)
    ):
        worth_testing = {"verdict": "", "reason": ""}

    return {
        "status": "predicted",
        "query": query,
        "targets": targets,
        "type": ptype,
        "confidence": confidence,
        "de_genes": de_genes,
        "analogs": [
            {
                "id": a["id"],
                "label": by_id[a["id"]]["label"],
                "domain": by_id[a["id"]]["domain"],
                "reason": a.get("reason", ""),
                "similarity": analog_similarity[a["id"]],
            }
            for a in valid
        ],
        "mechanism": str(decision.get("mechanism") or ""),
        "novelty": str(decision.get("novelty") or ""),
        "worth_testing": worth_testing,
        "provenance": provenance,
        "audit": _domain_audit_summary(audit, modal_domain, perturbations),
        "analog_similarity": analog_similarity,
    }
