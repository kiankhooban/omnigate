import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePredict } from '../usePredict'
import { postPredict, PredictHttpError } from '../../lib/predict'
import type { Prediction } from '../../lib/predict'

vi.mock('../../lib/predict', async () => {
  const actual = await vi.importActual<typeof import('../../lib/predict')>('../../lib/predict')
  return {
    ...actual,
    postPredict: vi.fn(),
  }
})

const postPredictMock = vi.mocked(postPredict)

const FAKE_PREDICTION: Prediction = {
  status: 'predicted',
  query: 'knock out JAK1',
  targets: ['JAK1'],
  type: 'gene_ko',
  confidence: { level: 'high', score: 0.8, reason: 'strong analog agreement' },
  de_genes: [{ gene: 'STAT1', direction: 'down', score: 1.2 }],
  analogs: [{ id: 'stat2_ko', label: 'STAT2 knockout', domain: 'interferon', reason: 'same pathway', similarity: 0.7 }],
  mechanism: 'blocks interferon signaling',
  novelty: '',
  worth_testing: { verdict: 'yes, high value', reason: 'clear mechanism' },
  provenance: 'Computed distance-weighted blend of 3 real measured signatures.',
  audit: {
    domain: 'interferon',
    n: 3,
    random_neighbors_mean: { jaccard: 0.1, directional: 0.5 },
    cosine_neighbors_mean: { jaccard: 0.3, directional: 0.7 },
    arm_difference_ci: {
      pair: 'cosine_neighbors-random_neighbors',
      directional: { mean_diff: 0.2, ci_low: 0.05, ci_high: 0.35 },
      jaccard: { mean_diff: 0.1, ci_low: 0.02, ci_high: 0.2 },
    },
  },
  analog_similarity: { stat2_ko: 0.7 },
}

beforeEach(() => {
  usePredict.getState().reset()
  postPredictMock.mockReset()
})

describe('usePredict store', () => {
  it('predict() sets loading immediately, then done+prediction on resolve', async () => {
    let resolvePromise: (p: Prediction) => void = () => {}
    postPredictMock.mockReturnValue(
      new Promise((resolve) => {
        resolvePromise = resolve
      }),
    )

    usePredict.getState().predict('knock out JAK1')

    expect(usePredict.getState().status).toBe('loading')
    expect(usePredict.getState().query).toBe('knock out JAK1')

    resolvePromise(FAKE_PREDICTION)
    await vi.waitFor(() => {
      expect(usePredict.getState().status).toBe('done')
    })
    expect(usePredict.getState().prediction).toEqual(FAKE_PREDICTION)
    expect(usePredict.getState().error).toBeNull()
  })

  it('predict() sets error+message on reject', async () => {
    postPredictMock.mockRejectedValue(new Error('network down'))

    usePredict.getState().predict('knock out JAK1')

    await vi.waitFor(() => {
      expect(usePredict.getState().status).toBe('error')
    })
    expect(usePredict.getState().error).toBe('network down')
    expect(usePredict.getState().prediction).toBeNull()
  })

  it('a 503 PredictHttpError surfaces the honest no-API-key message', async () => {
    postPredictMock.mockRejectedValue(new PredictHttpError(503, 'Service Unavailable'))

    usePredict.getState().predict('knock out JAK1')

    await vi.waitFor(() => {
      expect(usePredict.getState().status).toBe('error')
    })
    expect(usePredict.getState().error).toMatch(/no api key/i)
  })

  it('predict() aborts a prior in-flight request before starting a new one', async () => {
    let firstReject: (err: unknown) => void = () => {}
    postPredictMock.mockImplementationOnce(
      (_query: string, signal?: AbortSignal) =>
        new Promise((_resolve, reject) => {
          firstReject = reject
          signal?.addEventListener('abort', () => {
            const err = new DOMException('aborted', 'AbortError')
            reject(err)
          })
        }),
    )
    postPredictMock.mockResolvedValueOnce(FAKE_PREDICTION)

    usePredict.getState().predict('first query')
    usePredict.getState().predict('second query')

    // First call's signal should have been aborted by the second predict().
    const firstCallSignal = postPredictMock.mock.calls[0][1]
    expect(firstCallSignal?.aborted).toBe(true)
    firstReject(new DOMException('aborted', 'AbortError'))

    await vi.waitFor(() => {
      expect(usePredict.getState().status).toBe('done')
    })
    expect(usePredict.getState().query).toBe('second query')
    expect(usePredict.getState().prediction).toEqual(FAKE_PREDICTION)
  })

  it('reset() returns to idle', async () => {
    postPredictMock.mockResolvedValue(FAKE_PREDICTION)
    usePredict.getState().predict('knock out JAK1')
    await vi.waitFor(() => {
      expect(usePredict.getState().status).toBe('done')
    })

    usePredict.getState().reset()

    expect(usePredict.getState().status).toBe('idle')
    expect(usePredict.getState().prediction).toBeNull()
    expect(usePredict.getState().query).toBeNull()
    expect(usePredict.getState().error).toBeNull()
  })
})
