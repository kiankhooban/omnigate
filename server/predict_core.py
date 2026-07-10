"""
OmniGate — Task C2: pure, deterministic math core of the leave-one-out
self-audit (Phase C: Predict & Audit). No Anthropic client, no file I/O, no
FastAPI: every function here takes its atlas/perturbation list as an
argument and returns computed numbers. C3 wires this to /api/predict (real
atlas.json, injected Claude neighbor picks); C5 serves leave_one_out at
/api/audit.

Robustness (C1 reviewer catch, BINDING): raw log2FC signatures contain
extreme single-gene outliers (near-zero-control-mean denominator blowups,
e.g. a single gene at +-19). An unclipped dot product lets one gene dominate
cosine similarity and blend. clip_signature is applied consistently at both
of those points, at a configurable cap (default +-10.0).
"""

import numpy as np


def clip_signature(sig, cap: float = 10.0) -> np.ndarray:
    """Elementwise clip to [-cap, cap]."""
    return np.clip(np.asarray(sig, dtype=float), -cap, cap)


def cosine_similarity(a, b) -> float:
    """Cosine similarity of two vectors, as given (callers are responsible
    for clipping first, e.g. via clip_signature, so the SAME clip is used
    consistently wherever similarity feeds a downstream decision). Zero-norm
    input (either vector) returns 0.0, never NaN."""
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    norm_a = np.linalg.norm(a)
    norm_b = np.linalg.norm(b)
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return float(np.dot(a, b) / (norm_a * norm_b))


def cosine_neighbors(sig, atlas_perts: list[dict], k: int, exclude_id: str,
                      cap: float = 10.0) -> list[str]:
    """The k perturbations in atlas_perts (excluding exclude_id) whose
    (clipped) signature has the highest cosine similarity to the (clipped)
    query sig. Ties break by id ascending, so results are deterministic
    even among equal-similarity candidates. Uses the query signature
    directly, so at audit time this is the ORACLE arm (it sees the
    held-out's own signature) -- not a deployable neighbor picker.

    Returns exactly k ids, or fewer only if atlas_perts has fewer than k
    candidates once exclude_id is removed.
    """
    clipped_query = clip_signature(sig, cap)
    candidates = [p for p in atlas_perts if p["id"] != exclude_id]
    scored = [
        (cosine_similarity(clipped_query, clip_signature(p["signature"], cap)), p["id"])
        for p in candidates
    ]
    scored.sort(key=lambda t: (-t[0], t[1]))
    return [pid for _, pid in scored[:k]]


def random_neighbors(atlas_perts: list[dict], k: int, exclude_id: str, seed: int) -> list[str]:
    """k ids drawn uniformly without replacement from atlas_perts minus
    exclude_id, seeded via np.random.default_rng(seed) so the same seed
    always returns the same picks. This is the FLOOR arm of the audit: no
    signal used, only "did we get lucky". Returns exactly k ids, or fewer
    only if atlas_perts has fewer than k candidates once exclude_id is
    removed.
    """
    candidate_ids = sorted(p["id"] for p in atlas_perts if p["id"] != exclude_id)
    rng = np.random.default_rng(seed)
    n = min(k, len(candidate_ids))
    idx = rng.choice(len(candidate_ids), size=n, replace=False)
    return [candidate_ids[i] for i in idx]


def blend(neighbor_sigs: list, weights=None, cap: float = 10.0) -> np.ndarray:
    """Weighted mean of the (clipped) neighbor signatures -- this is the
    predicted signature. weights=None -> uniform mean. Length matches the
    input signature length. Same clipping (default cap +-10.0) as
    cosine_similarity/cosine_neighbors, for the same reason: one outlier
    gene must not dominate the blend."""
    clipped = np.array([clip_signature(s, cap) for s in neighbor_sigs])
    if weights is None:
        return clipped.mean(axis=0)
    weights = np.asarray(weights, dtype=float)
    return np.average(clipped, axis=0, weights=weights)


def _top_n_indices(vec: np.ndarray, n: int) -> np.ndarray:
    """Indices of the top-n entries of vec by |value|, descending. n is
    clamped to len(vec) if larger. Ties broken by index (stable sort) for
    determinism."""
    n = min(n, len(vec))
    order = np.argsort(-np.abs(vec), kind="stable")
    return order[:n]


def overlap(pred, true, n: int = 50) -> dict:
    """Deterministic comparison of a predicted vs a true signature:

    - jaccard: |top-n(pred) genes ∩ top-n(true) genes| / |union|, where
      top-n is by |value|.
    - directional: among pred's top-n genes (by |value|), the fraction
      whose sign matches true's sign at that same index. true==0 at an
      index counts as a mismatch (no sign to agree with).

    Both range [0, 1]. n is clamped to the signature length if larger.
    """
    pred = np.asarray(pred, dtype=float)
    true = np.asarray(true, dtype=float)

    pred_top = set(_top_n_indices(pred, n).tolist())
    true_top = set(_top_n_indices(true, n).tolist())
    union = pred_top | true_top
    jaccard = len(pred_top & true_top) / len(union) if union else 0.0

    if pred_top:
        matches = sum(1 for i in pred_top if np.sign(pred[i]) == np.sign(true[i]) and true[i] != 0)
        directional = matches / len(pred_top)
    else:
        directional = 0.0

    return {"jaccard": jaccard, "directional": directional}


def _bootstrap_ci(diffs: np.ndarray, seed: int, n_boot: int = 1000) -> dict:
    """95% bootstrap CI on the mean of paired differences: resample the n
    diffs with replacement n_boot times, take the 2.5th/97.5th percentile of
    the resampled means. Deterministic under a fixed seed. This is the
    honesty check on arm_difference_ci -- never read mean_diff alone."""
    diffs = np.asarray(diffs, dtype=float)
    n = len(diffs)
    if n == 0:
        return {"mean_diff": 0.0, "ci_low": 0.0, "ci_high": 0.0}
    mean_diff = float(diffs.mean())
    rng = np.random.default_rng(seed)
    resample_idx = rng.integers(0, n, size=(n_boot, n))
    boot_means = diffs[resample_idx].mean(axis=1)
    ci_low = float(np.percentile(boot_means, 2.5))
    ci_high = float(np.percentile(boot_means, 97.5))
    return {"mean_diff": mean_diff, "ci_low": ci_low, "ci_high": ci_high}


def _summarize_arm(records: list[tuple], domain_by_id: dict) -> dict:
    """Roll up one arm's per-held-out (id, domain, neighbor_ids, overlap)
    records into per_perturbation, mean, and within/cross-domain breakdowns.

    within_domain / cross_domain definition (documented here since the
    brief leaves this a design choice): a held-out perturbation's overlap
    score is bucketed into within_domain if a MAJORITY of its k selected
    neighbors share its domain (ties go to within_domain), else
    cross_domain. Each bucket reports the mean jaccard/directional over the
    held-outs assigned to it; a bucket is None if no held-out qualifies
    (e.g. an arm with 0 neighbors selected everywhere, or an atlas with a
    single domain).
    """
    per_perturbation = [
        {"id": hid, "domain": dom, "jaccard": ov["jaccard"], "directional": ov["directional"]}
        for hid, dom, _nids, ov in records
    ]
    mean = {
        "jaccard": float(np.mean([r["jaccard"] for r in per_perturbation])),
        "directional": float(np.mean([r["directional"] for r in per_perturbation])),
    }

    within = {"jaccard": [], "directional": []}
    cross = {"jaccard": [], "directional": []}
    for hid, dom, nids, ov in records:
        if not nids:
            continue
        n_within = sum(1 for nid in nids if domain_by_id[nid] == dom)
        bucket = within if n_within * 2 >= len(nids) else cross
        bucket["jaccard"].append(ov["jaccard"])
        bucket["directional"].append(ov["directional"])

    def _mean_or_none(vals: list) -> float | None:
        return float(np.mean(vals)) if vals else None

    return {
        "per_perturbation": per_perturbation,
        "mean": mean,
        "within_domain": {k: _mean_or_none(v) for k, v in within.items()},
        "cross_domain": {k: _mean_or_none(v) for k, v in cross.items()},
    }


def leave_one_out(atlas_perts: list[dict], k: int, claude_choices: dict | None = None,
                   n: int = 50, seed: int = 0, n_boot: int = 1000,
                   cap: float = 10.0) -> dict:
    """The leave-one-out self-audit: for each perturbation held out (its own
    `signature` is the ground truth), pick k neighbors among the rest via
    each arm, blend them, and score the blend against the true signature
    with overlap(). Same held-out set, same blend, same overlap for every
    arm, so arms are directly comparable.

    Arms:
    - random_neighbors: the floor. Neighbors via random_neighbors, seeded
      deterministically per held-out (seed + held-out's index in
      atlas_perts) so the whole audit is reproducible under one seed.
    - claude_neighbors: the deployed pipeline. Neighbors = claude_choices
      injected by the caller (held_out_id -> neighbor ids), so this pure
      function stays key-free. Omitted entirely when claude_choices is
      None.
    - cosine_neighbors: the oracle ceiling. Neighbors via cosine_neighbors
      using the held-out's OWN (true) signature -- it can see the answer,
      so report it as a ceiling, never as achievable performance.
    - shuffle_baseline: reuses cosine_neighbors' blended prediction for
      each held-out, but scores it against the true signature with gene
      POSITIONS shuffled (seeded per held-out). Answers "is the overlap
      metric nontrivial": if shuffling doesn't collapse overlap, the metric
      isn't measuring real correspondence. cosine_neighbors is chosen
      (rather than random) because it is the strongest arm, giving the
      hardest test of the metric's validity.

    arm_difference_ci: a 95% bootstrap CI (see _bootstrap_ci) on the paired
    per-held-out difference (claude - random) of directional and jaccard.
    If claude_choices is None, reports (cosine - random) instead so the
    field is always populated; `pair` names which comparison it is. The CI,
    not the point estimate, is the answer: a narrow point-estimate gap with
    a CI straddling zero is NOT evidence of a real difference.
    """
    domain_by_id = {p["id"]: p["domain"] for p in atlas_perts}
    sig_by_id = {p["id"]: p["signature"] for p in atlas_perts}

    random_records: list[tuple] = []
    cosine_records: list[tuple] = []
    claude_records: list[tuple] = []
    shuffle_records: list[tuple] = []

    for i, held in enumerate(atlas_perts):
        hid = held["id"]
        dom = held["domain"]
        true_sig = held["signature"]
        per_heldout_seed = seed + i

        random_ids = random_neighbors(atlas_perts, k, exclude_id=hid, seed=per_heldout_seed)
        random_pred = blend([sig_by_id[nid] for nid in random_ids], cap=cap)
        random_records.append((hid, dom, random_ids, overlap(random_pred, true_sig, n)))

        cosine_ids = cosine_neighbors(true_sig, atlas_perts, k, exclude_id=hid, cap=cap)
        cosine_pred = blend([sig_by_id[nid] for nid in cosine_ids], cap=cap)
        cosine_records.append((hid, dom, cosine_ids, overlap(cosine_pred, true_sig, n)))

        if claude_choices is not None:
            claude_ids = claude_choices.get(hid, [])
            claude_pred = (
                blend([sig_by_id[nid] for nid in claude_ids], cap=cap)
                if claude_ids else np.zeros(len(true_sig))
            )
            claude_records.append((hid, dom, claude_ids, overlap(claude_pred, true_sig, n)))

        shuffle_rng = np.random.default_rng(per_heldout_seed)
        perm = shuffle_rng.permutation(len(true_sig))
        shuffled_true = np.asarray(true_sig, dtype=float)[perm]
        shuffle_records.append((hid, dom, cosine_ids, overlap(cosine_pred, shuffled_true, n)))

    result = {
        "n": len(atlas_perts),
        "random_neighbors": _summarize_arm(random_records, domain_by_id),
        "cosine_neighbors": _summarize_arm(cosine_records, domain_by_id),
        "shuffle_baseline": _summarize_arm(shuffle_records, domain_by_id),
    }
    if claude_choices is not None:
        result["claude_neighbors"] = _summarize_arm(claude_records, domain_by_id)
        treatment_records, pair_name = claude_records, "claude_minus_random"
    else:
        treatment_records, pair_name = cosine_records, "cosine_minus_random"

    directional_diffs = np.array([
        t[3]["directional"] - r[3]["directional"] for t, r in zip(treatment_records, random_records)
    ])
    jaccard_diffs = np.array([
        t[3]["jaccard"] - r[3]["jaccard"] for t, r in zip(treatment_records, random_records)
    ])
    result["arm_difference_ci"] = {
        "pair": pair_name,
        "directional": _bootstrap_ci(directional_diffs, seed, n_boot),
        "jaccard": _bootstrap_ci(jaccard_diffs, seed, n_boot),
    }
    return result
