"""
Tests for the Task C1 atlas artifact (server/atlas.json). Loads the
committed file directly (built by atlas_build.py from the real papalexi +
sciplex2 full h5ad files) -- no API key, no rebuild needed to run tests.
"""

import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPT_DIR))

ATLAS_PATH = SCRIPT_DIR / "atlas.json"

ISG_GENES = {"MX1", "ISG15", "IFI6", "STAT1", "IRF1", "CXCL10"}


def _load_atlas():
    with open(ATLAS_PATH) as f:
        return json.load(f)


def test_atlas_file_exists():
    assert ATLAS_PATH.exists(), "run `uv run python atlas_build.py` from server/ first"


def test_at_least_12_perturbations():
    atlas = _load_atlas()
    assert len(atlas["perturbations"]) >= 12


def test_both_domains_present():
    atlas = _load_atlas()
    domains = {p["domain"] for p in atlas["perturbations"]}
    assert "interferon" in domains
    assert "drug" in domains


def test_no_adamson_or_upr_domain():
    atlas = _load_atlas()
    for p in atlas["perturbations"]:
        assert p["domain"] != "upr"
        assert "adamson" not in p["id"]
    assert "adamson" not in atlas["meta"]["datasets"]


def test_shared_genes_non_empty():
    atlas = _load_atlas()
    assert len(atlas["shared_genes"]) > 0


def test_every_signature_matches_shared_genes_length():
    atlas = _load_atlas()
    n_shared = len(atlas["shared_genes"])
    for p in atlas["perturbations"]:
        assert len(p["signature"]) == n_shared, p["id"]


def test_every_entry_has_nonempty_top_up_and_top_down():
    atlas = _load_atlas()
    for p in atlas["perturbations"]:
        assert len(p["top_up"]) > 0, p["id"]
        assert len(p["top_down"]) > 0, p["id"]


def test_entry_schema_fields():
    atlas = _load_atlas()
    required = {
        "id", "label", "type", "domain", "cell_line", "targets",
        "n_cells", "signature", "top_up", "top_down",
    }
    for p in atlas["perturbations"]:
        assert required.issubset(p.keys()), p["id"]
        assert p["n_cells"] > 0
        assert isinstance(p["targets"], list) and len(p["targets"]) > 0


def test_ribo_mito_genes_excluded_from_shared_genes():
    atlas = _load_atlas()
    for g in atlas["shared_genes"]:
        assert not g.startswith(("RPL", "RPS", "MT-")), g


def test_biology_sanity_ifngr1_ko_reduces_isg_program():
    """IFNGR1 KO should REDUCE the interferon-stimulated gene program: at
    least one canonical ISG (MX1/ISG15/IFI6/STAT1/IRF1/CXCL10) must appear
    in its top_down list."""
    atlas = _load_atlas()
    ifngr1 = next(p for p in atlas["perturbations"] if p["id"] == "papalexi_IFNGR1")
    down_genes = {g["gene"] for g in ifngr1["top_down"]}
    assert down_genes & ISG_GENES, (
        f"expected an ISG in IFNGR1 KO top_down, got {sorted(down_genes)[:20]}"
    )
