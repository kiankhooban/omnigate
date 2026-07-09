// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import Interpretation from '../Interpretation'

afterEach(() => {
  cleanup()
})

describe('Interpretation', () => {
  it('renders the tiny tracked "Interpretation" label', () => {
    render(<Interpretation text="Interferon response genes are up. This suggests activation." />)
    expect(screen.getByText('Interpretation')).toBeInTheDocument()
  })

  it('renders the first sentence as the serif headline', () => {
    render(<Interpretation text="Interferon response genes are up. This suggests activation." />)
    const heading = screen.getByRole('heading')
    expect(heading).toHaveTextContent('Interferon response genes are up.')
  })

  it('renders the remaining sentence(s) as body text', () => {
    render(
      <Interpretation text="Interferon response genes are up. This suggests activation. The effect held up under the negative control." />,
    )
    expect(
      screen.getByText('This suggests activation. The effect held up under the negative control.'),
    ).toBeInTheDocument()
  })

  it('falls back to the whole string as the headline when there is no sentence break', () => {
    render(<Interpretation text="no punctuation here" />)
    expect(screen.getByRole('heading')).toHaveTextContent('no punctuation here')
  })
})
