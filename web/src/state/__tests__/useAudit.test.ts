import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAudit } from '../useAudit'
import { fetchAudit } from '../../lib/audit'
import type { Audit } from '../../lib/audit'

vi.mock('../../lib/audit', async () => {
  const actual = await vi.importActual<typeof import('../../lib/audit')>('../../lib/audit')
  return {
    ...actual,
    fetchAudit: vi.fn(),
  }
})

const fetchAuditMock = vi.mocked(fetchAudit)

const ARM = {
  per_perturbation: [{ id: 'p1', domain: 'd1', jaccard: 0.1, directional: 0.7 }],
  mean: { jaccard: 0.1, directional: 0.7 },
  within_domain: { jaccard: 0.1, directional: 0.7 },
  cross_domain: { jaccard: null, directional: null },
}

const FAKE_AUDIT: Audit = {
  n: 13,
  random_neighbors: { ...ARM, mean: { jaccard: 0.02, directional: 0.69 } },
  claude_neighbors: { ...ARM, mean: { jaccard: 0.018, directional: 0.73 } },
  cosine_neighbors: { ...ARM, mean: { jaccard: 0.03, directional: 0.82 } },
  shuffle_baseline: { ...ARM, mean: { jaccard: 0.0, directional: 0.1 } },
  arm_difference_ci: {
    pair: 'claude_minus_random',
    directional: { mean_diff: 0.04, ci_low: 0.0015, ci_high: 0.083 },
    jaccard: { mean_diff: -0.003, ci_low: -0.012, ci_high: 0.006 },
  },
}

function resetStore() {
  useAudit.setState({ status: 'idle', audit: null, error: null })
}

beforeEach(() => {
  resetStore()
  fetchAuditMock.mockReset()
})

describe('useAudit store', () => {
  it('load() sets loading immediately, then done+audit on resolve', async () => {
    let resolvePromise: (a: Audit) => void = () => {}
    fetchAuditMock.mockReturnValue(
      new Promise((resolve) => {
        resolvePromise = resolve
      }),
    )

    useAudit.getState().load()

    expect(useAudit.getState().status).toBe('loading')

    resolvePromise(FAKE_AUDIT)
    await vi.waitFor(() => {
      expect(useAudit.getState().status).toBe('done')
    })
    expect(useAudit.getState().audit).toEqual(FAKE_AUDIT)
    expect(useAudit.getState().error).toBeNull()
  })

  it('load() sets error+message on reject', async () => {
    fetchAuditMock.mockRejectedValue(new Error('backend down'))

    useAudit.getState().load()

    await vi.waitFor(() => {
      expect(useAudit.getState().status).toBe('error')
    })
    expect(useAudit.getState().error).toBe('backend down')
    expect(useAudit.getState().audit).toBeNull()
  })

  it('a second load() while loading does NOT refetch', async () => {
    fetchAuditMock.mockReturnValue(new Promise(() => {})) // never resolves

    useAudit.getState().load()
    useAudit.getState().load()
    useAudit.getState().load()

    expect(fetchAuditMock).toHaveBeenCalledTimes(1)
  })

  it('a second load() while done does NOT refetch', async () => {
    fetchAuditMock.mockResolvedValue(FAKE_AUDIT)

    useAudit.getState().load()
    await vi.waitFor(() => {
      expect(useAudit.getState().status).toBe('done')
    })

    useAudit.getState().load()

    expect(fetchAuditMock).toHaveBeenCalledTimes(1)
  })
})
