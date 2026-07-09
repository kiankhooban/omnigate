"""
Data provenance and prep notes for OmniGate's preloaded datasets.

`data/raw/` is gitignored (large binary files), so this script is the
committed record of where each .h5ad came from and how it was produced,
so a future worker can reproduce the local copy without the file being
shipped in git. This is documentation-as-code, not a pipeline: it does not
auto-download the multi-GB scPerturb source (that is a manual step, see
below). Run individual prep functions directly if/when you need to
regenerate a file.

Source: scPerturb (Peidli et al. 2024, "scPerturb: harmonized single-cell
perturbation data", Nature Methods), Zenodo record 7041849
(https://zenodo.org/records/7041849). CC-BY licensed; attribute Peidli et
al. 2024 and the original data generators when reusing.
"""

import os

import anndata
import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
DATA_DIR = os.path.join(REPO_ROOT, "data", "raw")


# ---------------------------------------------------------------------------
# papalexi (Task E1, 2026-07-09)
# ---------------------------------------------------------------------------
# Source file: PapalexiSatija2021_eccite_arrayed_RNA.h5ad, from scPerturb
# Zenodo 7041849 (Peidli et al. 2024). Original assay: Papalexi et al. 2021,
# ECCITE-seq CRISPR knockout screen in THP-1 monocytes probing interferon
# signaling.
#
# Measured directly on the source file (2026-07-09): 8984 cells x 16826
# genes. obs["perturbation"] has 11 clean values, no LABEL cleaning needed:
#   control (2009), ETV7 (1789), IRF1 (994), ATF2 (794), IRF7 (750),
#   MARCH8 (723), IFNGR1 (701), STAT2 (576), CAV1 (409), PDL1 (235),
#   IFNGR2 (4)
# obs["guide_id"] includes two non-targeting guides (NTg5, NTg7), both
# labeled perturbation == "control", useful as a known-null DE pair.
#
# The OmniGate `papalexi` dataset previously pointed at a 4-perturbation
# subset (papalexi_subset.h5ad: control, IRF1, IFNGR1, STAT2). Task E1
# repoints it at the richer 11-perturbation file below.
#
# CELL CAP, and why (verify, don't assume, per Phase E's own rule): the
# task brief assumed all 8984 cells could ship uncapped ("small, fast").
# Measured reality disagreed. A representative heavy pipeline (normalize,
# HVG, PCA, neighbors, Leiden, UMAP, rank_genes_groups DE across all 11
# perturbation groups) run through sandbox.run_in_subprocess on the
# UNCAPPED 8984-cell file reproducibly hit sandbox.py's internal
# CPU_LIMIT_SECONDS=30 rlimit (SIGXCPU kill) at ~32s wall-clock -- inside
# the 45s wall-clock budget, but killed by the stricter CPU guard before
# reaching it. sc.pp.neighbors + sc.tl.umap alone accounted for ~30s of
# that in a fresh subprocess (no numba JIT warm cache across processes).
# Applying Phase E's own unifying safety rule -- CAP CELLS PER GROUP, keep
# ALL conditions, seed=42 -- at 600 cells/group (smaller groups, e.g.
# PDL1=235 and IFNGR2=4, keep everything they have) yields 5424 cells,
# still all 11 perturbations, and the same heavy pipeline reproducibly
# finishes in ~18-20s: comfortable margin under both the 30s CPU rlimit
# and the 45s wall-clock timeout. See .superpowers/sdd/taskE1-report.md
# for the measured timings.
PAPALEXI_FULL_SRC = os.path.join(
    os.path.expanduser("~"), "Desktop", "cell-sandbox", "data", "raw",
    "PapalexiSatija2021_eccite_arrayed_RNA.h5ad",
)
PAPALEXI_FULL_DEST = os.path.join(DATA_DIR, "papalexi_full.h5ad")
PAPALEXI_CELLS_PER_GROUP_CAP = 600
PAPALEXI_SEED = 42


def prep_papalexi_full() -> None:
    """Reproduce data/raw/papalexi_full.h5ad from the scPerturb source:
    labels need no cleaning, but cells ARE capped per perturbation group
    (see the CELL CAP note above) so the sandbox's heavy-pipeline path
    stays well under its resource limits. Groups smaller than the cap
    (PDL1, IFNGR2) keep all of their cells; every one of the 11
    perturbations survives.

    Requires local read access to cell-sandbox's data/raw/ (a dead sibling
    project; copying data out of it is authorized, its own files are never
    modified). If cell-sandbox is unavailable, re-derive
    PapalexiSatija2021_eccite_arrayed_RNA.h5ad directly from scPerturb
    Zenodo 7041849 instead and point PAPALEXI_FULL_SRC at it.
    """
    if not os.path.exists(PAPALEXI_FULL_SRC):
        raise FileNotFoundError(
            f"source not found: {PAPALEXI_FULL_SRC}\n"
            "Re-derive it from scPerturb Zenodo 7041849 "
            "(https://zenodo.org/records/7041849), file "
            "PapalexiSatija2021_eccite_arrayed_RNA.h5ad, and place it there, "
            "or point this script at wherever you downloaded it."
        )
    os.makedirs(DATA_DIR, exist_ok=True)

    adata = anndata.read_h5ad(PAPALEXI_FULL_SRC)
    rng = np.random.default_rng(PAPALEXI_SEED)
    keep_idx = []
    for _group, sub in adata.obs.groupby("perturbation", observed=True):
        idx = sub.index.to_numpy()
        n = min(PAPALEXI_CELLS_PER_GROUP_CAP, len(idx))
        keep_idx.extend(rng.choice(idx, size=n, replace=False).tolist())

    capped = adata[keep_idx].copy()
    capped.write_h5ad(PAPALEXI_FULL_DEST)
    print(
        f"wrote {PAPALEXI_FULL_DEST}: {capped.n_obs} cells x {capped.n_vars} "
        f"genes (capped at {PAPALEXI_CELLS_PER_GROUP_CAP}/group, seed="
        f"{PAPALEXI_SEED}), perturbations: "
        f"{sorted(capped.obs['perturbation'].astype(str).unique())}"
    )


if __name__ == "__main__":
    prep_papalexi_full()
