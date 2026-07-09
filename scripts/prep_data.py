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


# ---------------------------------------------------------------------------
# sciplex2 (Task E2, 2026-07-09)
# ---------------------------------------------------------------------------
# Source file: SrivatsanTrapnell2020_sciplex2.h5ad, from scPerturb Zenodo
# 7041849 (Peidli et al. 2024). Original assay: Srivatsan et al. 2020
# (sci-Plex), a chemical (drug) screen in A549 lung adenocarcinoma cells.
#
# Measured directly on the source file (2026-07-09): 24262 cells x 58347
# genes. obs["perturbation"] in {Dex, Nutlin, SAHA, BMS, control} (8064 /
# 5956 / 5530 / 4183 / 529 cells respectively). obs["dose_value"] is the
# dose ladder: {0, 0.1, 0.5, 1, 5, 10, 50, 100} for the 4 drugs, plus NaN
# for the "control" rows. NaN dose_value coincides exactly with
# perturbation == "control" (529/529 rows): those are genuinely untreated
# cells, distinct from dose_value == 0, which is a drug well's own vehicle
# (0-dose) control -- both are honestly labeled and kept as-is, no
# relabeling or fabrication. The dose ladder is preserved by stratifying on
# (perturbation, dose_value) jointly: 4 drugs x 8 doses = 32 strata plus the
# 1 control stratum (NaN dose) = 33 groups total, every one kept.
#
# SIZE, and why it needs MORE than just a cell cap (verify, don't assume,
# per Phase E's own rule and the E1 lesson): sciplex's gene axis (58347) is
# 3.5x papalexi's (16826), and PCA/HVG/normalize cost scales with genes,
# not just cells. A first attempt at a cell-only cap (100 cells/stratum,
# seed=42 -> 3286 cells, all 58347 genes kept) was run through the same
# representative heavy pipeline used for E1 (normalize, HVG, PCA,
# neighbors, Leiden, UMAP, rank_genes_groups DE) via
# sandbox.run_in_subprocess and cost noticeably more CPU time per cell than
# papalexi did, confirming genes -- not just cells -- drive cost here. So
# this prep also filters genes AFTER cell subsampling, keeping only genes
# expressed (count > 0) in at least SCIPLEX_MIN_CELLS_PER_GENE of the
# capped cells -- ordinary scanpy QC (equivalent to sc.pp.filter_genes),
# not a data change any real analysis pipeline would skip before HVG
# anyway. At min_cells=20 on the 100/stratum cell cap this keeps ~17.5k
# genes, in papalexi's ballpark. See .superpowers/sdd/taskE2-report.md for
# the measured timings that confirmed CELLS_PER_GROUP_CAP=100 (n=3286
# cells) plus this gene floor finish comfortably under both the 30s CPU
# rlimit and the 45s wall-clock timeout.
SCIPLEX_FULL_SRC = os.path.join(
    os.path.expanduser("~"), "Desktop", "cell-sandbox", "data", "raw",
    "SrivatsanTrapnell2020_sciplex2.h5ad",
)
SCIPLEX_CAPPED_DEST = os.path.join(DATA_DIR, "sciplex2_capped.h5ad")
SCIPLEX_CELLS_PER_GROUP_CAP = 100
SCIPLEX_MIN_CELLS_PER_GENE = 20
SCIPLEX_SEED = 42


def prep_sciplex_capped() -> None:
    """Reproduce data/raw/sciplex2_capped.h5ad from the scPerturb source:
    stratified subsample on (perturbation, dose_value) so every drug AND
    every dose level survives (see the note above), then a standard
    min-cells gene filter on the capped subset (genes need cost-scaling
    control too here, unlike papalexi -- see the SIZE note above).

    Requires local read access to cell-sandbox's data/raw/ (a dead sibling
    project; copying data out of it is authorized, its own files are never
    modified). If cell-sandbox is unavailable, re-derive
    SrivatsanTrapnell2020_sciplex2.h5ad directly from scPerturb Zenodo
    7041849 instead and point SCIPLEX_FULL_SRC at it.
    """
    if not os.path.exists(SCIPLEX_FULL_SRC):
        raise FileNotFoundError(
            f"source not found: {SCIPLEX_FULL_SRC}\n"
            "Re-derive it from scPerturb Zenodo 7041849 "
            "(https://zenodo.org/records/7041849), file "
            "SrivatsanTrapnell2020_sciplex2.h5ad, and place it there, "
            "or point this script at wherever you downloaded it."
        )
    os.makedirs(DATA_DIR, exist_ok=True)

    adata = anndata.read_h5ad(SCIPLEX_FULL_SRC)

    # Stratify jointly on (perturbation, dose_value) so the dose ladder
    # survives per drug. "control" rows all carry dose_value == NaN
    # (genuinely untreated, not a 0-dose vehicle well); dropna=False keeps
    # that (control, NaN) pair as its own stratum instead of groupby's
    # default of silently dropping NaN keys.
    rng = np.random.default_rng(SCIPLEX_SEED)
    keep_idx = []
    for _key, sub in adata.obs.groupby(
        ["perturbation", "dose_value"], observed=True, dropna=False
    ):
        idx = sub.index.to_numpy()
        n = min(SCIPLEX_CELLS_PER_GROUP_CAP, len(idx))
        keep_idx.extend(rng.choice(idx, size=n, replace=False).tolist())

    capped = adata[keep_idx].copy()

    # Ordinary min-cells gene QC on the capped subset (see the SIZE note
    # above for why sciplex needs this and papalexi didn't).
    gene_ncells = np.asarray((capped.X > 0).sum(axis=0)).ravel()
    capped = capped[:, gene_ncells >= SCIPLEX_MIN_CELLS_PER_GENE].copy()

    capped.write_h5ad(SCIPLEX_CAPPED_DEST)
    print(
        f"wrote {SCIPLEX_CAPPED_DEST}: {capped.n_obs} cells x {capped.n_vars} "
        f"genes (capped at {SCIPLEX_CELLS_PER_GROUP_CAP}/stratum over "
        f"perturbation x dose_value, gene floor >= "
        f"{SCIPLEX_MIN_CELLS_PER_GENE} cells, seed={SCIPLEX_SEED}), "
        f"perturbations: {sorted(capped.obs['perturbation'].astype(str).unique())}, "
        f"dose_value levels: "
        f"{sorted(capped.obs['dose_value'].astype(str).fillna('NaN').unique())}"
    )


if __name__ == "__main__":
    prep_papalexi_full()
    prep_sciplex_capped()
