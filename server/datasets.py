"""
Dataset registry for OmniGate.

Exposes the 3 preloaded real scPerturb datasets (data/raw/*.h5ad) plus the
schema_card() helper that describes a dataset honestly to the code-writing
model. schema_card is ported verbatim from reference/omnigate_prototype.py:
same logic, same output format, do not change its behavior here.
"""

import os

import anndata
import pandas as pd

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
DATA_DIR = os.path.join(REPO_ROOT, "data", "raw")

DATASETS = {
    "papalexi": {
        "id": "papalexi",
        "label": "Papalexi CRISPR KO screen",
        "path": os.path.join(DATA_DIR, "papalexi_full.h5ad"),
        "cell_type": "THP-1 monocytes",
        "description": (
            "CRISPR knockout screen (control plus 10 interferon-pathway "
            "knockouts: IRF1, IFNGR1, IFNGR2, STAT2, IRF7, ATF2, ETV7, "
            "MARCH8, CAV1, PDL1) in THP-1 monocytes probing immune and "
            "interferon biology."
        ),
    },
    "sciplex2": {
        "id": "sciplex2",
        "label": "sci-Plex2 drug screen",
        "path": os.path.join(DATA_DIR, "sciplex2_capped.h5ad"),
        "cell_type": "A549 lung adenocarcinoma",
        "description": (
            "Drug screen (Dexamethasone, Nutlin, SAHA, BMS across the full "
            "dose ladder 0 to 100 including each drug's vehicle, plus untreated control) in A549 lung "
            "adenocarcinoma cells."
        ),
    },
    "adamson": {
        "id": "adamson",
        "label": "Adamson Perturb-seq CRISPRi",
        "path": os.path.join(DATA_DIR, "adamson_subset.h5ad"),
        "cell_type": "K562",
        "description": (
            "Perturb-seq CRISPRi screen in K562 cells probing the unfolded "
            "protein response (DDIT3/CHOP)."
        ),
    },
}


def schema_card(adata) -> str:
    """Compact, honest description of the dataset for the model."""
    obs = adata.obs
    lines = [
        f"AnnData shape: {adata.n_obs} cells x {adata.n_vars} genes",
        f"X: {type(adata.X).__name__}, dtype {adata.X.dtype} "
        f"(values look {'log-like' if float(adata.X.max()) < 30 else 'count-like'}, "
        f"max {float(adata.X.max()):.1f})",
        "obs columns (name: dtype, example values):",
    ]
    for c in obs.columns:
        col = obs[c]
        if col.dtype == object or str(col.dtype).startswith("category"):
            vals = list(pd.Series(col.astype(str)).value_counts().head(4).index)
            lines.append(f"  - {c}: categorical, e.g. {vals}")
        else:
            lines.append(f"  - {c}: {col.dtype}, range "
                         f"[{float(col.min()):.2f}, {float(col.max()):.2f}]")
    lines.append(f"var_names are HGNC gene symbols, e.g. "
                 f"{list(adata.var_names[:6])} ... (interferon genes like "
                 f"MX1, ISG15, IFI6, STAT1, IRF1, CXCL10 may be present)")
    return "\n".join(lines)


def load(dataset_id: str) -> anndata.AnnData:
    """Load and return the AnnData for a given dataset id."""
    if dataset_id not in DATASETS:
        raise ValueError(
            f"Unknown dataset id: {dataset_id!r}. "
            f"Known ids: {sorted(DATASETS.keys())}"
        )
    return anndata.read_h5ad(DATASETS[dataset_id]["path"])


def list_datasets() -> list[dict]:
    """Return id, label, cell_type, n_cells, n_genes, description per dataset."""
    out = []
    for entry in DATASETS.values():
        # backed mode: reads shape/obs/var without loading the full X matrix
        adata = anndata.read_h5ad(entry["path"], backed="r")
        out.append({
            "id": entry["id"],
            "label": entry["label"],
            "cell_type": entry["cell_type"],
            "n_cells": adata.n_obs,
            "n_genes": adata.n_vars,
            "description": entry["description"],
        })
    return out
