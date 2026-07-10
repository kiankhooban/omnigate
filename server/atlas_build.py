"""
OmniGate — Task C1: Atlas builder (Phase C: Predict & Audit).

Builds server/atlas.json: ~13 real perturbation signatures from the FULL
papalexi (THP-1 interferon KOs) and sciplex2 (A549 drugs) scPerturb files.
adamson is EXCLUDED (unverifiable control; see docs/PHASE-C-PREDICT-AND-AUDIT.md
AMENDMENT 2026-07-09). Do NOT read or copy the adamson file here.

DE recipe reused (read-only reference, not imported) from
~/Desktop/cell-sandbox/pipeline/build_perturbations.py:
  sc.pp.normalize_total(target_sum=1e4) + sc.pp.log1p, then
  sc.tl.rank_genes_groups(groupby, groups=['perturbed'], reference='control',
  method='wilcoxon'), drop RPL/RPS/MT- genes, filter pvals_adj < 0.05, take
  top-N per tail by |logfoldchange|.

Usage (from server/):
  uv run python atlas_build.py
"""

import json
import os
import sys

import anndata
import numpy as np
import pandas as pd
import scanpy as sc

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
DATA_DIR = os.path.join(REPO_ROOT, "data", "raw")

PAPALEXI_PATH = os.path.join(DATA_DIR, "atlas_papalexi.h5ad")
SCIPLEX_PATH = os.path.join(DATA_DIR, "atlas_sciplex2.h5ad")
OUT_PATH = os.path.join(SCRIPT_DIR, "atlas.json")

RNG_SEED = 42
DE_PADJ_CUTOFF = 0.05
N_TOP_PER_TAIL = 25

# Papalexi: 9 KOs vs control. IFNGR2 dropped (only 4 cells).
PAPALEXI_KOS = [
    "ETV7", "IRF1", "ATF2", "IRF7", "MARCH8", "IFNGR1", "STAT2", "CAV1", "PDL1",
]
# Sciplex2: 4 drugs vs control, aggregated across all doses.
SCIPLEX_DRUGS = ["BMS", "Dex", "Nutlin", "SAHA"]

RIBO_MITO_PREFIXES = ("RPL", "RPS", "MT-")


def _drop_ribo_mito(genes: pd.Index) -> pd.Index:
    return genes[~genes.str.startswith(RIBO_MITO_PREFIXES)]


def build_shared_genes(papalexi: anndata.AnnData, sciplex: anndata.AnnData) -> list[str]:
    """Sorted intersection of var_names, minus RPL/RPS/MT- genes."""
    shared = sorted(set(papalexi.var_names) & set(sciplex.var_names))
    shared = [g for g in shared if not g.startswith(RIBO_MITO_PREFIXES)]
    assert len(shared) > 0, "shared_genes must be non-empty"
    return shared


def _joint_de(control: anndata.AnnData, perturbed: anndata.AnnData) -> pd.DataFrame:
    """Normalize the joint control+perturbed subset and run Wilcoxon DE.

    Returns a DataFrame with columns gene, lfc, padj, RPL/RPS/MT- already
    dropped (matches the sibling pipeline's QC pattern).
    """
    control = control.copy()
    perturbed = perturbed.copy()
    control.obs["__group__"] = "control"
    perturbed.obs["__group__"] = "perturbed"
    joint = sc.concat([control, perturbed], join="inner")
    joint.obs_names_make_unique()

    sc.pp.normalize_total(joint, target_sum=1e4)
    sc.pp.log1p(joint)

    sc.tl.rank_genes_groups(
        joint, groupby="__group__", groups=["perturbed"], reference="control",
        method="wilcoxon",
    )
    names = joint.uns["rank_genes_groups"]["names"]["perturbed"]
    lfcs = joint.uns["rank_genes_groups"]["logfoldchanges"]["perturbed"]
    padjs = joint.uns["rank_genes_groups"]["pvals_adj"]["perturbed"]
    df = pd.DataFrame({
        "gene": [str(g) for g in names],
        "lfc": np.asarray(lfcs, dtype=float),
        "padj": np.asarray(padjs, dtype=float),
    })
    df = df[~df["gene"].str.startswith(RIBO_MITO_PREFIXES)]
    return df


def _signature_vector(de_df: pd.DataFrame, shared_genes: list[str]) -> list[float]:
    """log2FC over shared_genes, in order; genes absent from de_df -> 0.0."""
    lfc_by_gene = dict(zip(de_df["gene"], de_df["lfc"]))
    return [round(float(lfc_by_gene.get(g, 0.0)), 6) for g in shared_genes]


def _top_up_down(de_df: pd.DataFrame, n: int = N_TOP_PER_TAIL) -> tuple[list[dict], list[dict]]:
    """Top ~n significant genes per tail by |logFC|, RPL/RPS/MT- already dropped."""
    sig = de_df[de_df["padj"] < DE_PADJ_CUTOFF]
    up = sig[sig["lfc"] >= 0].sort_values("lfc", ascending=False).head(n)
    down = sig[sig["lfc"] < 0].sort_values("lfc", ascending=True).head(n)
    top_up = [{"gene": r["gene"], "log2fc": round(float(r["lfc"]), 4)} for _, r in up.iterrows()]
    top_down = [{"gene": r["gene"], "log2fc": round(float(r["lfc"]), 4)} for _, r in down.iterrows()]
    return top_up, top_down


def build_papalexi_entry(adata: anndata.AnnData, gene: str, shared_genes: list[str]) -> dict:
    control = adata[adata.obs["perturbation"].astype(str) == "control"]
    perturbed = adata[adata.obs["perturbation"].astype(str) == gene]
    n_cells = perturbed.n_obs
    print(f"  papalexi_{gene}: control={control.n_obs} perturbed={n_cells}")

    de_df = _joint_de(control, perturbed)
    signature = _signature_vector(de_df, shared_genes)
    top_up, top_down = _top_up_down(de_df)
    if len(top_up) < N_TOP_PER_TAIL:
        print(f"    [note] only {len(top_up)} significant up genes")
    if len(top_down) < N_TOP_PER_TAIL:
        print(f"    [note] only {len(top_down)} significant down genes")

    return {
        "id": f"papalexi_{gene}",
        "label": f"{gene} KO",
        "type": "gene_ko",
        "domain": "interferon",
        "cell_line": "THP-1",
        "targets": [gene],
        "n_cells": int(n_cells),
        "signature": signature,
        "top_up": top_up,
        "top_down": top_down,
    }


def build_sciplex_entry(adata: anndata.AnnData, drug: str, shared_genes: list[str]) -> dict:
    control = adata[adata.obs["perturbation"].astype(str) == "control"]
    perturbed = adata[adata.obs["perturbation"].astype(str) == drug]
    n_cells = perturbed.n_obs
    doses = sorted(
        float(d) for d in perturbed.obs["dose_value"].astype(float).unique()
    )
    print(f"  sciplex_{drug}: control={control.n_obs} perturbed={n_cells} doses={doses}")

    de_df = _joint_de(control, perturbed)
    signature = _signature_vector(de_df, shared_genes)
    top_up, top_down = _top_up_down(de_df)
    if len(top_up) < N_TOP_PER_TAIL:
        print(f"    [note] only {len(top_up)} significant up genes")
    if len(top_down) < N_TOP_PER_TAIL:
        print(f"    [note] only {len(top_down)} significant down genes")

    return {
        "id": f"sciplex_{drug}",
        "label": f"{drug}",
        "type": "drug",
        "domain": "drug",
        "cell_line": "A549",
        "targets": [drug],
        "n_cells": int(n_cells),
        "doses": doses,
        "signature": signature,
        "top_up": top_up,
        "top_down": top_down,
    }


def main():
    np.random.seed(RNG_SEED)

    for path, expected_n_obs in ((PAPALEXI_PATH, 8984), (SCIPLEX_PATH, 24262)):
        if not os.path.exists(path):
            print(f"ERROR: missing {path}. Copy the full h5ad from "
                  f"~/Desktop/cell-sandbox/data/raw/ first.", file=sys.stderr)
            return 1

    print("Loading papalexi...")
    papalexi = anndata.read_h5ad(PAPALEXI_PATH)
    assert papalexi.n_obs == 8984, f"papalexi n_obs mismatch: {papalexi.n_obs}"

    print("Loading sciplex2...")
    sciplex = anndata.read_h5ad(SCIPLEX_PATH)
    assert sciplex.n_obs == 24262, f"sciplex n_obs mismatch: {sciplex.n_obs}"

    shared_genes = build_shared_genes(papalexi, sciplex)
    print(f"shared_genes: {len(shared_genes)}")

    perturbations = []

    print("\n=== papalexi KOs ===")
    for gene in PAPALEXI_KOS:
        perturbations.append(build_papalexi_entry(papalexi, gene, shared_genes))

    print("\n=== sciplex drugs ===")
    for drug in SCIPLEX_DRUGS:
        perturbations.append(build_sciplex_entry(sciplex, drug, shared_genes))

    artifact = {
        "shared_genes": shared_genes,
        "perturbations": perturbations,
        "meta": {
            "built": "2026-07-09 (Task C1)",
            "datasets": ["papalexi", "sciplex2"],
            "note": "adamson excluded: control unverifiable",
        },
    }

    with open(OUT_PATH, "w") as f:
        json.dump(artifact, f)

    size_mb = os.path.getsize(OUT_PATH) / 1e6
    print(f"\nWrote {len(perturbations)} perturbations, "
          f"{len(shared_genes)} shared genes to {OUT_PATH} ({size_mb:.1f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
