"""
OmniGate FastAPI app.

Serves the dataset registry and the POST /api/analyze SSE endpoint to the
frontend. The Vite dev server runs on http://localhost:5173; CORS allows
that origin for local development.

Key hygiene: the Anthropic API key is read via engine.load_key() ONLY
inside the request generator below (never at import time, never logged or
returned), so importing this module never touches the key or requires one.
"""

import json

from anthropic import Anthropic
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

import engine
from datasets import list_datasets

app = FastAPI(title="OmniGate")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/datasets")
def get_datasets():
    return list_datasets()


class AnalyzeRequest(BaseModel):
    dataset_id: str
    question: str


@app.post("/api/analyze")
def post_analyze(body: AnalyzeRequest):
    """Streams engine.analyze()'s events to the frontend as Server-Sent
    Events, one `data: <json>\\n\\n` frame per event, in the order analyze
    yields them: code_delta (streamed live as Claude writes the code),
    code_done, run_start, run_error/run_retry on a self-debug retry,
    result, figure, interpretation, then the terminal done or failed event.

    Runs the blocking analyze() generator directly in the request task,
    which is fine at demo scale (single user, one analysis at a time); it
    is not meant to serve concurrent requests.
    """

    def event_stream():
        try:
            # Read the key lazily, per request, only when the stream actually
            # starts: never at import time, never logged or echoed back. This
            # is inside the try because engine.load_key() raises SystemExit
            # (a BaseException, not an Exception) when no key is configured;
            # catching it here turns a missing key into an honest `failed`
            # frame instead of a silently truncated stream. str(exc) is the
            # load_key message ("No ANTHROPIC_API_KEY ...") which never
            # contains the key itself.
            key = engine.load_key()
            client = Anthropic(api_key=key)
            for event in engine.analyze(client, body.dataset_id, body.question):
                yield f"data: {json.dumps(event)}\n\n"
        except (Exception, SystemExit) as exc:
            # analyze() already handles its own known failure modes via the
            # `failed` event; this is a last-resort net for anything
            # genuinely unexpected (including a missing/unloadable key) so the
            # stream ends with a visible failure instead of silently dying.
            yield f"data: {json.dumps({'type': 'failed', 'reason': str(exc)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")
