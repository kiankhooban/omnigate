// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import PredictionCard from '../PredictionCard'
import type { Prediction } from '../../lib/predict'

const FULL_PREDICTION: Prediction = {
  status: 'predicted',
  query: 'what happens if I knock out JAK1?',
  targets: ['JAK1'],
  type: 'gene_ko',
  confidence: { level: 'high', score: 0.83, reason: 'strong analog agreement across the interferon domain' },
  de_genes: [
    { gene: 'STAT1', direction: 'down', score: 1.234 },
    { gene: 'IRF1', direction: 'down', score: 0.9 },
  ],
  analogs: [
    { id: 'stat2_ko', label: 'STAT2 knockout', domain: 'interferon', reason: 'same JAK/STAT pathway', similarity: 0.6612 },
  ],
  mechanism: 'JAK1 loss blocks type I/II interferon signal transduction upstream of STAT1/STAT2.',
  novelty: 'No prior measured JAK1 knockout exists in the atlas.',
  worth_testing: { verdict: 'Yes, strong candidate for wet-lab validation', reason: 'high analog coherence and a clear mechanistic story' },
  provenance:
    'Computed distance-weighted blend of 3 real measured signatures: [STAT2_ko, IFNGR1_ko, IRF1_ko]. Predicted, not measured.',
  audit: {
    domain: 'interferon',
    n: 5,
    random_neighbors_mean: { jaccard: 0.12, directional: 0.48 },
    cosine_neighbors_mean: { jaccard: 0.34, directional: 0.71 },
    arm_difference_ci: {
      pair: 'cosine_neighbors-random_neighbors',
      directional: { mean_diff: 0.22, ci_low: 0.05, ci_high: 0.4 },
      jaccard: { mean_diff: 0.1, ci_low: 0.02, ci_high: 0.2 },
    },
  },
  analog_similarity: { stat2_ko: 0.6612 },
}

const LOW_CONFIDENCE_PREDICTION: Prediction = {
  status: 'predicted',
  query: 'what happens if I treat with a made-up compound?',
  targets: [],
  type: 'drug',
  confidence: { level: 'low', score: 0.1, reason: 'no close analog in the atlas' },
  de_genes: [],
  analogs: [],
  mechanism: '',
  novelty: '',
  worth_testing: { verdict: '', reason: '' },
  provenance: 'No analogs available; nothing computed. Predicted, not measured.',
  audit: {
    domain: 'unknown',
    n: 0,
    random_neighbors_mean: { jaccard: 0, directional: 0 },
    cosine_neighbors_mean: { jaccard: 0, directional: 0 },
    arm_difference_ci: {
      pair: 'cosine_neighbors-random_neighbors',
      directional: { mean_diff: 0, ci_low: 0, ci_high: 0 },
      jaccard: { mean_diff: 0, ci_low: 0, ci_high: 0 },
    },
  },
  analog_similarity: {},
}

afterEach(() => {
  cleanup()
})

describe('PredictionCard', () => {
  it('renders the title, PREDICTED badge, confidence chip, verdict, mechanism, analogs, and provenance', () => {
    render(<PredictionCard prediction={FULL_PREDICTION} />)

    expect(screen.getByRole('heading', { name: 'JAK1' })).toBeInTheDocument()
    expect(screen.getByText('Predicted')).toBeInTheDocument()
    expect(screen.getByText('high confidence')).toBeInTheDocument()
    expect(screen.getByText('Yes, strong candidate for wet-lab validation')).toBeInTheDocument()
    expect(screen.getByText(/JAK1 loss blocks type I\/II interferon/)).toBeInTheDocument()
    expect(screen.getByText('STAT2 knockout', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(FULL_PREDICTION.provenance)).toBeInTheDocument()
  })

  it('moat check: every rendered number traces exactly to the prediction prop, nothing invented', () => {
    render(<PredictionCard prediction={FULL_PREDICTION} />)

    // DE gene score: rendered text must equal the prop's score, formatted only.
    expect(screen.getByText(`▼ -${FULL_PREDICTION.de_genes[0].score.toFixed(2)}`)).toBeInTheDocument()

    // Analog similarity: rendered value must equal analog_similarity[id] from the prop.
    const expectedSimilarity = FULL_PREDICTION.analog_similarity['stat2_ko'].toFixed(2)
    expect(screen.getByText(expectedSimilarity)).toBeInTheDocument()

    // Audit figures traced straight from prop.
    expect(
      screen.getByText(new RegExp(`jaccard ${FULL_PREDICTION.audit.random_neighbors_mean.jaccard.toFixed(2)}`)),
    ).toBeInTheDocument()
  })

  it('low-confidence / empty prediction renders the honest low state with no crash and no fabricated chart', () => {
    render(<PredictionCard prediction={LOW_CONFIDENCE_PREDICTION} />)

    expect(screen.getByText('low confidence')).toBeInTheDocument()
    expect(screen.getByText('no close analog in the atlas')).toBeInTheDocument()
    expect(screen.getByText('No close measured analog.')).toBeInTheDocument()
    expect(screen.queryByText('Differential expression')).not.toBeInTheDocument()
    expect(screen.queryByText('Mechanism')).not.toBeInTheDocument()
    expect(screen.queryByText('Novelty')).not.toBeInTheDocument()
  })
})
