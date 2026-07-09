/**
 * API base + typed fetch helpers for the OmniGate backend.
 *
 * Default to http://localhost:8000 (the FastAPI dev server started via
 * `cd server && uv run uvicorn app:app --port 8000`); override with
 * VITE_API_BASE for other environments.
 */

export const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:8000'

export interface Dataset {
  id: string
  label: string
  cell_type: string
  n_cells: number
  n_genes: number
  description: string
}

export async function fetchDatasets(signal?: AbortSignal): Promise<Dataset[]> {
  const res = await fetch(`${API_BASE}/api/datasets`, { signal })
  if (!res.ok) {
    throw new Error(`GET /api/datasets failed: ${res.status} ${res.statusText}`)
  }
  return (await res.json()) as Dataset[]
}
