// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import AuditPanel from '../AuditPanel'
import { useAudit } from '../../state/useAudit'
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
  per_perturbation: [
    { id: 'papalexi_ETV7', domain: 'interferon', jaccard: 0.02, directional: 0.75 },
    { id: 'sciplex_BMS', domain: 'drug', jaccard: 0.01, directional: 0.62 },
  ],
  mean: { jaccard: 0.02, directional: 0.7323 },
  within_domain: { jaccard: 0.02, directional: 0.74 },
  cross_domain: { jaccard: 0.01, directional: 0.6 },
}

const FAKE_AUDIT: Audit = {
  n: 13,
  claude_neighbors: { ...ARM, mean: { jaccard: 0.0176, directional: 0.7323 } },
  random_neighbors: { ...ARM, mean: { jaccard: 0.021, directional: 0.6923 } },
  cosine_neighbors: { ...ARM, mean: { jaccard: 0.03, directional: 0.8154 } },
  shuffle_baseline: { ...ARM, mean: { jaccard: 0.0, directional: 0.1 } },
  arm_difference_ci: {
    pair: 'claude_minus_random',
    directional: { mean_diff: 0.04, ci_low: 0.0015, ci_high: 0.0831 },
    jaccard: { mean_diff: -0.0034, ci_low: -0.012, ci_high: 0.0058 },
  },
}

function resetStore() {
  useAudit.setState({ status: 'idle', audit: null, error: null })
}

beforeEach(() => {
  resetStore()
  fetchAuditMock.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('AuditPanel', () => {
  it('renders the headline claim with claude vs random percentages, the arm-difference CI, and the oracle-ceiling label', async () => {
    fetchAuditMock.mockResolvedValue(FAKE_AUDIT)

    render(<AuditPanel />)

    // Claude 73.23% rounds to 73%, random 69.23% rounds to 69%.
    const heading = await screen.findByText(/Claude-picked neighbors recover/)
    expect(heading.textContent).toContain('73%')
    expect(heading.textContent).toContain('69%')
    expect(heading.textContent).toContain('13 held-out real perturbations')

    expect(screen.getByText(/0\.04 \[0\.00, 0\.08\]/)).toBeInTheDocument()
    expect(screen.getAllByText(/oracle ceiling/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/sees the held-out answer, not achievable/i)).toBeInTheDocument()
  })

  it('moat check: the rendered claude/random percentages trace exactly to the mocked Audit prop, nothing invented', async () => {
    fetchAuditMock.mockResolvedValue(FAKE_AUDIT)

    render(<AuditPanel />)

    const expectedClaudePct = `${Math.round(FAKE_AUDIT.claude_neighbors.mean.directional * 100)}%`
    const expectedRandomPct = `${Math.round(FAKE_AUDIT.random_neighbors.mean.directional * 100)}%`

    const heading = await screen.findByText(/Claude-picked neighbors recover/)
    expect(heading.textContent).toContain(expectedClaudePct)
    expect(heading.textContent).toContain(expectedRandomPct)

    // arm_difference_ci.directional.mean_diff traced verbatim (formatted only).
    expect(
      screen.getByText(new RegExp(FAKE_AUDIT.arm_difference_ci.directional.mean_diff.toFixed(2))),
    ).toBeInTheDocument()
  })

  it('honest loading state renders legibly, not blank', () => {
    fetchAuditMock.mockReturnValue(new Promise(() => {})) // never resolves

    render(<AuditPanel />)

    expect(screen.getByText(/loading the leave-one-out self-audit/i)).toBeInTheDocument()
  })

  it('honest 503/error state renders legibly, not blank', async () => {
    fetchAuditMock.mockRejectedValue(new Error('self-audit not available'))

    render(<AuditPanel />)

    expect(await screen.findByText(/self-audit not available/i)).toBeInTheDocument()
  })
})
