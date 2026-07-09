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
