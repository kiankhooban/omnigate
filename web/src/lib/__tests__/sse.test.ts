import { afterEach, describe, expect, it, vi } from 'vitest'
import { analyze } from '../sse'
import type { AnalyzeEvent } from '../sse'

/** Builds a fetch Response whose body streams the given raw text chunks. */
function streamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    },
  })
  return new Response(stream, { status })
}

function frame(event: object): string {
  return `data: ${JSON.stringify(event)}\n\n`
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('analyze() SSE parsing', () => {
  it('dispatches typed events, including a frame split across two chunks', async () => {
    const f1 = frame({ type: 'code_delta', text: 'import pandas' })
    const f2 = frame({ type: 'code_done', attempt: 1, code: 'import pandas' })
    const f3 = frame({ type: 'done', attempts: 1 })
    const full = f1 + f2 + f3

    // Split partway through f2's JSON body so the parser must buffer a
    // partial frame across a chunk boundary and only emit once complete.
    const splitPoint = f1.length + Math.floor(f2.length / 2)
    const chunks = [full.slice(0, splitPoint), full.slice(splitPoint)]

    const fetchMock = vi.fn().mockResolvedValue(streamResponse(chunks))
    vi.stubGlobal('fetch', fetchMock)

    const events: AnalyzeEvent[] = []
    await new Promise<void>((resolve, reject) => {
      analyze('papalexi', 'what is the mean?', {
        onEvent: (e) => events.push(e),
        onClose: () => resolve(),
        onError: (e) => reject(e),
      })
    })

    expect(events).toEqual([
      { type: 'code_delta', text: 'import pandas' },
      { type: 'code_done', attempt: 1, code: 'import pandas' },
      { type: 'done', attempts: 1 },
    ])

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/analyze'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ dataset_id: 'papalexi', question: 'what is the mean?' }),
      }),
    )
  })

  it('includes history in the POST body only when passed a non-empty array', async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse([frame({ type: 'done', attempts: 1 })]))
    vi.stubGlobal('fetch', fetchMock)

    const history = [{ question: 'q1', code: 'c1', result: { mean: 1 } }]
    await new Promise<void>((resolve, reject) => {
      analyze(
        'papalexi',
        'redo on log dose',
        { onClose: () => resolve(), onError: (e) => reject(e) },
        history,
      )
    })

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/analyze'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ dataset_id: 'papalexi', question: 'redo on log dose', history }),
      }),
    )
  })

  it('omits history from the POST body when passed an empty array', async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse([frame({ type: 'done', attempts: 1 })]))
    vi.stubGlobal('fetch', fetchMock)

    await new Promise<void>((resolve, reject) => {
      analyze('papalexi', 'q', { onClose: () => resolve(), onError: (e) => reject(e) }, [])
    })

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/analyze'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ dataset_id: 'papalexi', question: 'q' }),
      }),
    )
  })

  it('handles the full control_* event trio and terminal done', async () => {
    const frames = [
      frame({ type: 'run_start', attempt: 1 }),
      frame({ type: 'result', result: { mean: 1.5 } }),
      frame({ type: 'figure', png_b64: 'abc' }),
      frame({ type: 'interpretation', text: 'the mean is 1.5' }),
      frame({ type: 'control_start' }),
      frame({
        type: 'control_result',
        result: { observed: 1.5, null_mean: 0.1, null_sd: 0.2, empirical_p: 0.03, n_perm: 1000 },
      }),
      frame({ type: 'control_figure', png_b64: 'def' }),
      frame({ type: 'done', attempts: 1 }),
    ].join('')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(streamResponse([frames])))

    const events: AnalyzeEvent[] = []
    await new Promise<void>((resolve, reject) => {
      analyze('papalexi', 'q', {
        onEvent: (e) => events.push(e),
        onClose: () => resolve(),
        onError: (e) => reject(e),
      })
    })

    expect(events.map((e) => e.type)).toEqual([
      'run_start',
      'result',
      'figure',
      'interpretation',
      'control_start',
      'control_result',
      'control_figure',
      'done',
    ])
  })

  it('surfaces a network error via onError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))

    const error = await new Promise<Error>((resolve) => {
      analyze('papalexi', 'q', {
        onError: (e) => resolve(e),
      })
    })

    expect(error.message).toBe('network down')
  })

  it('surfaces a non-ok HTTP response via onError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(streamResponse([], 500)))

    const error = await new Promise<Error>((resolve) => {
      analyze('papalexi', 'q', {
        onError: (e) => resolve(e),
      })
    })

    expect(error.message).toContain('500')
  })

  it('abort() stops dispatching further events and suppresses onError', async () => {
    let releaseSecondChunk: () => void = () => {}
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve
    })
    const encoder = new TextEncoder()
    const f1 = frame({ type: 'code_delta', text: 'first' })
    const f2 = frame({ type: 'code_delta', text: 'second' })

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(f1))
        await secondChunkGate
        controller.enqueue(encoder.encode(f2))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream, { status: 200 })))

    const events: AnalyzeEvent[] = []
    let onErrorCalled = false
    const handle = analyze('papalexi', 'q', {
      onEvent: (e) => events.push(e),
      onError: () => {
        onErrorCalled = true
      },
    })

    // Give the first frame a tick to be parsed and dispatched.
    await new Promise((r) => setTimeout(r, 0))
    expect(events).toEqual([{ type: 'code_delta', text: 'first' }])

    handle.abort()
    releaseSecondChunk()
    await new Promise((r) => setTimeout(r, 0))

    expect(events).toEqual([{ type: 'code_delta', text: 'first' }])
    expect(onErrorCalled).toBe(false)
  })

  it('abort() while a partial data: frame is buffered does not dispatch it or fire onError', async () => {
    // The stream yields a truncated `data:` frame with NO trailing \n\n, then
    // hangs until the test releases it. This reproduces a user re-submitting
    // mid code_delta: abort() must not JSON.parse-fail the partial fragment
    // and surface a spurious onError (which would force a 'failed' phase on
    // a fresh run).
    let releaseTail: () => void = () => {}
    const tailGate = new Promise<void>((resolve) => {
      releaseTail = resolve
    })
    const encoder = new TextEncoder()
    const partial = 'data: {"type":"code_delta","text":"xxxx'

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(partial))
        await tailGate
        controller.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream, { status: 200 })))

    const events: AnalyzeEvent[] = []
    let onErrorCalled = false
    let onCloseCalled = false
    const handle = analyze('papalexi', 'q', {
      onEvent: (e) => events.push(e),
      onError: () => {
        onErrorCalled = true
      },
      onClose: () => {
        onCloseCalled = true
      },
    })

    // Let the partial frame be read into the buffer (no \n\n, so nothing
    // should dispatch yet), then abort mid-frame.
    await new Promise((r) => setTimeout(r, 0))
    handle.abort()
    releaseTail()
    await new Promise((r) => setTimeout(r, 0))

    expect(events).toEqual([])
    expect(onErrorCalled).toBe(false)
    expect(onCloseCalled).toBe(false)
  })
})
