// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import DeGeneChart from '../DeGeneChart'
import type { DeGene } from '../../lib/predict'

describe('DeGeneChart', () => {
  it('renders up genes on the warm side and down genes on the cool side', () => {
    const genes: DeGene[] = [
      { gene: 'STAT1', direction: 'up', score: 1.5 },
      { gene: 'IRF1', direction: 'down', score: 0.9 },
    ]
    render(<DeGeneChart genes={genes} />)

    const up = screen.getByText('STAT1').previousElementSibling
    const down = screen.getByText('IRF1').nextElementSibling

    expect(up).toHaveClass('text-warm')
    expect(down).toHaveClass('text-cool')
  })

  it('a signed/negative score never produces a negative-width bar (abs guard)', () => {
    const genes: DeGene[] = [{ gene: 'DDIT3', direction: 'down', score: -2 }]
    const { container } = render(<DeGeneChart genes={genes} />)

    const bar = container.querySelector('.bg-cool.rounded-l-sm') as HTMLElement
    expect(bar).toBeInTheDocument()
    const width = bar.style.width
    expect(width).not.toMatch(/^-/)
    expect(width).toBe('100%')
  })

  it('empty genes renders the "No differential expression" fallback', () => {
    render(<DeGeneChart genes={[]} />)
    expect(screen.getByText(/no differential expression/i)).toBeInTheDocument()
  })
})
