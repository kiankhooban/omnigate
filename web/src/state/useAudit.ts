/**
 * Store for the Task C5 self-audit (GET /api/audit). The audit is
 * GLOBAL/static, not per-query (unlike usePredict's per-query prediction),
 * so `load()` is idempotent: calling it while already `loading`/`done` is a
 * no-op -- it must NOT refetch per prediction (C4 CARRY). No prior in-flight
 * request to abort-and-replace (unlike usePredict.ts): the idempotency
 * guard means a second `load()` never starts a competing fetch, so there is
 * no module-scope AbortController to track between calls -- a fresh one is
 * created per (single) request, purely to give `fetchAudit` a signal.
 */

import { create } from 'zustand'
import { fetchAudit, type Audit } from '../lib/audit'

export type AuditStatus = 'idle' | 'loading' | 'done' | 'error'

export interface AuditState {
  status: AuditStatus
  audit: Audit | null
  error: string | null
  load: () => void
}

export const useAudit = create<AuditState>((set, get) => ({
  status: 'idle',
  audit: null,
  error: null,

  load: () => {
    if (get().status === 'loading' || get().status === 'done') return

    const controller = new AbortController()

    set({ status: 'loading', audit: null, error: null })

    fetchAudit(controller.signal)
      .then((audit) => {
        if (controller.signal.aborted) return
        set({ status: 'done', audit, error: null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        const message = err instanceof Error ? err.message : String(err)
        set({ status: 'error', error: message })
      })
  },
}))
