// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import ControlPanel from '../ControlPanel'

afterEach(() => {
  cleanup()
})

describe('ControlPanel (negative control, generic per the 2026-07-08 amendment)', () => {
  it('(a) renders an ARBITRARY control result dict generically (not the observed/null_mean/etc field names) plus the null figure', () => {
    render(
      <ControlPanel
        control={{
          result: { delta_score: 0.9, shuffles: 250, survived: true },
          figureB64: 'nullfig123',
        }}
      />,
    )

    // Generic keys, not the documented-but-not-required observed/null_mean shape.
    expect(screen.getByText('delta score')).toBeInTheDocument()
    expect(screen.getByText('0.9')).toBeInTheDocument()
    expect(screen.getByText('shuffles')).toBeInTheDocument()
    expect(screen.getByText('250')).toBeInTheDocument()
    expect(screen.getByText('survived')).toBeInTheDocument()
    expect(screen.getByText('true')).toBeInTheDocument()

    // The null-histogram figure.
    const img = screen.getByRole('img')
    expect(img).toHaveAttribute('src', 'data:image/png;base64,nullfig123')

    // The falsification one-liner.
    expect(screen.getByText(/shuffling the labels/i)).toBeInTheDocument()
  })

  it('(a continued) proves generic rendering with a SECOND, differently-shaped control dict', () => {
    render(
      <ControlPanel
        control={{
          result: { effect_size: 1.2, iterations: 200 },
        }}
      />,
    )
    expect(screen.getByText('effect size')).toBeInTheDocument()
    expect(screen.getByText('iterations')).toBeInTheDocument()
    expect(screen.getByText('200')).toBeInTheDocument()
  })

  it('(b) shows the honest failure text and NO fabricated numbers when control.failedReason is set', () => {
    render(<ControlPanel control={{ failedReason: 'not enough perturbations for a null' }} />)

    expect(
      screen.getByText('negative control could not be computed: not enough perturbations for a null'),
    ).toBeInTheDocument()
    // No stats table, no figure -- nothing fabricated.
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Negative control stats' })).not.toBeInTheDocument()
  })

  it('(c) renders nothing when there is no control at all', () => {
    const { container } = render(<ControlPanel control={{}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('failure takes precedence over any partial result (defensive: the contract never sends both, but honesty wins if it did)', () => {
    render(
      <ControlPanel
        control={{ failedReason: 'boom', result: { would_be_fabricated: 999 } }}
      />,
    )
    expect(screen.getByText(/negative control could not be computed: boom/)).toBeInTheDocument()
    expect(screen.queryByText('would be fabricated')).not.toBeInTheDocument()
  })
})
