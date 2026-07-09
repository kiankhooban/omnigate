"""
Tests for datasets.py. These load the real .h5ad files in data/raw/, no
mocks, no API key required.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from datasets import list_datasets, load, schema_card


def test_list_datasets_returns_three_entries_with_correct_ids():
    entries = list_datasets()
    assert len(entries) == 3
    ids = {e["id"] for e in entries}
    assert ids == {"papalexi", "sciplex2", "adamson"}
    for e in entries:
        assert e["n_cells"] > 0
        assert e["n_genes"] > 0
        assert e["label"]
        assert e["cell_type"]
        assert e["description"]


def test_papalexi_is_the_full_11_perturbation_dataset():
    # Task E1: papalexi was repointed from a 4-perturbation subset (4280
    # cells) to the full 11-perturbation scPerturb file. The source file
    # measures 8984 cells, but a representative heavy pipeline (cluster +
    # DE across all 11 groups) reproducibly hit the sandbox's internal
    # CPU_LIMIT_SECONDS=30 rlimit at that size (verified via
    # sandbox.run_in_subprocess, see .superpowers/sdd/taskE1-report.md), so
    # scripts/prep_data.py caps at 600 cells/group (seed=42, all 11 groups
    # kept) -> 5424 cells. Guard against a silent regression back to the
    # old 4-perturbation subset (4280 cells).
    entries = list_datasets()
    papalexi = next(e for e in entries if e["id"] == "papalexi")
    assert papalexi["n_cells"] > 5000


def test_load_unknown_dataset_raises():
    try:
        load("not_a_real_dataset")
        assert False, "expected ValueError"
    except ValueError:
        pass


def test_schema_card_contains_obs_columns_and_perturbation_values():
    adata = load("papalexi")
    card = schema_card(adata)
    assert "obs columns" in card
    # the papalexi CRISPR KO screen: at least one of the real perturbation
    # labels described in docs/SPEC.md must show up in the schema card.
    assert any(label in card for label in ["IRF1", "IFNGR1", "STAT2", "control"])


def test_papalexi_obs_contains_new_full_dataset_perturbations():
    # Task E1: perturbations only present in the full 11-perturbation file
    # (not the old 4-perturbation subset) must actually be in the data,
    # proving the registry points at the enriched file, not just a bigger
    # n_cells count.
    #
    # NOTE: this checks adata.obs directly rather than schema_card()'s
    # rendered text. schema_card() shows only the top-4 most frequent
    # values per categorical column (value_counts().head(4)), and its
    # own docstring in datasets.py says it is "ported verbatim ... do not
    # change its behavior here" (a DATA-ONLY task must not touch it).
    # IFNGR2 has only 4 cells, the rarest of the 11 perturbations even
    # after capping, so it never surfaces in that top-4 slice; asserting
    # on schema_card's text for it would either be false or require
    # changing schema_card, both out of scope. The real, honest signal
    # that the file is enriched is the underlying obs column.
    adata = load("papalexi")
    perturbations = set(adata.obs["perturbation"].astype(str))
    for label in ["IFNGR2", "IRF7", "MARCH8"]:
        assert label in perturbations, f"expected new perturbation {label!r} in obs"


def test_schema_card_contains_new_full_dataset_perturbations_when_frequent_enough():
    # A milder, honest schema_card-level check: at least one perturbation
    # that was NOT in the old 4-perturbation subset (control, IRF1,
    # IFNGR1, STAT2) is frequent enough to appear in schema_card's top-4
    # categorical preview. Post-cap several groups are tied at 600 cells,
    # so which exact labels land in the top-4 can shift with pandas'
    # tie-breaking; check for ANY new-only label rather than one specific
    # name, so the test doesn't depend on tie-break order.
    adata = load("papalexi")
    card = schema_card(adata)
    new_only_labels = ["ATF2", "ETV7", "IRF7", "MARCH8", "CAV1", "PDL1", "IFNGR2"]
    assert any(label in card for label in new_only_labels)


def test_papalexi_retains_both_nontargeting_control_guides():
    # Phase A2's DE-gene-list negative control builds its known-null by
    # comparing the two non-targeting control guides NTg5 vs NTg7. The E1
    # per-perturbation cell cap must not drop either guide, or that control
    # silently breaks. Lock this in now, before Phase A2 depends on it.
    adata = load("papalexi")
    guides = set(adata.obs["guide_id"].astype(str))
    assert "NTg5" in guides, "NTg5 non-targeting guide missing after cap"
    assert "NTg7" in guides, "NTg7 non-targeting guide missing after cap"
