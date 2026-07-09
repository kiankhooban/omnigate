// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import StatsReadout from '../StatsReadout'

afterEach(() => {
  cleanup()
})

describe('StatsReadout (generic dict renderer -- must not hardcode any key names)', () => {
  it('shape A (a plain summary-stat dict): renders every key generically, first key as the headline', () => {
    render(<StatsReadout result={{ mean_expression: 1.5, n_cells: 320 }} />)

    // Headline: first entry's key (label) and value, emphasized.
    expect(screen.getByText('mean expression')).toBeInTheDocument()
    expect(screen.getByText('1.5')).toBeInTheDocument()
    // Remaining entry still renders.
    expect(screen.getByText('n cells')).toBeInTheDocument()
    expect(screen.getByText('320')).toBeInTheDocument()
  })

  it('shape B (a totally different, permutation-test-shaped dict): renders every key generically, first key as the headline', () => {
    render(
      <StatsReadout
        result={{ observed: 3.2, null_mean: 0.15, null_sd: 0.0421, empirical_p: 0.033, n_perm: 200 }}
      />,
    )

    expect(screen.getByText('observed')).toBeInTheDocument()
    expect(screen.getByText('3.2')).toBeInTheDocument()
    expect(screen.getByText('null mean')).toBeInTheDocument()
    expect(screen.getByText('null sd')).toBeInTheDocument()
    expect(screen.getByText('empirical p')).toBeInTheDocument()
    expect(screen.getByText('n perm')).toBeInTheDocument()
    expect(screen.getByText('200')).toBeInTheDocument()
  })

  it('rounds a long float reasonably instead of dumping full precision', () => {
    render(<StatsReadout result={{ score: 0.033333333333 }} />)
    expect(screen.getByText('0.0333')).toBeInTheDocument()
    expect(screen.queryByText('0.033333333333')).not.toBeInTheDocument()
  })

  it('renders integers without decimals', () => {
    render(<StatsReadout result={{ n_cells: 4200 }} />)
    expect(screen.getByText('4,200')).toBeInTheDocument()
  })

  it('handles a nested list value compactly rather than dumping [object Object]', () => {
    render(<StatsReadout result={{ headline: 1, top_genes: ['IFIT1', 'IFIT3', 'MX1'] }} />)
    expect(screen.getByText('[IFIT1, IFIT3, MX1]')).toBeInTheDocument()
  })

  it('handles a nested dict value compactly', () => {
    render(<StatsReadout result={{ headline: 1, thresholds: { low: 0.1, high: 0.9 } }} />)
    expect(screen.getByText('{low: 0.1, high: 0.9}')).toBeInTheDocument()
  })

  it('renders nothing for an empty result dict', () => {
    const { container } = render(<StatsReadout result={{}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('uses a distinct region label when overridden (for the control-panel reuse)', () => {
    render(<StatsReadout result={{ observed: 1 }} label="Negative control stats" />)
    expect(screen.getByRole('region', { name: 'Negative control stats' })).toBeInTheDocument()
  })
})
