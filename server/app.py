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
from typing import Optional

from anthropic import Anthropic
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

import audit_api
import engine
import predict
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
    # Phase F refine loop: optional prior turns ({question, code, result}
    # dicts, oldest first) from this session's thread. Loosely typed (a raw
    # list, not a strict per-item model) so pydantic rejects a wrong TOP-LEVEL
    # type (e.g. a string) with a normal 422 instead of a 500, while
    # per-item shape is defensively re-checked in _clean_history below
    # rather than hard-failing the whole request on a malformed turn.
    history: Optional[list] = None


def _clean_history(history):
    """Defensively validate an optional history list before forwarding to
    engine.analyze: only well-shaped turns ({question, code, result} dicts)
    survive, malformed entries are dropped rather than crashing the
    request. Returns None if history is not a list, is empty, or every turn
    is malformed, so analyze()'s history=None first-turn path is unaffected
    (never a silent 500)."""
    if not isinstance(history, list):
        return None
    cleaned = [
        turn for turn in history
        if isinstance(turn, dict)
        and isinstance(turn.get("question"), str)
        and isinstance(turn.get("code"), str)
        and isinstance(turn.get("result"), dict)
    ]
    return cleaned or None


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

    body.history (Phase F refine loop) is an optional list of prior turns
    from this session's thread; when present, it is cleaned by
    _clean_history and forwarded to engine.analyze so this run's code-gen
    builds on the prior turns instead of starting fresh. Same SSE event
    contract either way: a refine is just another analyze() run.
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
            history = _clean_history(body.history)
            for event in engine.analyze(client, body.dataset_id, body.question, history=history):
                yield f"data: {json.dumps(event)}\n\n"
        except (Exception, SystemExit) as exc:
            # analyze() already handles its own known failure modes via the
            # `failed` event; this is a last-resort net for anything
            # genuinely unexpected (including a missing/unloadable key) so the
            # stream ends with a visible failure instead of silently dying.
            yield f"data: {json.dumps({'type': 'failed', 'reason': str(exc)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


class PredictRequest(BaseModel):
    query: str


@app.post("/api/predict")
def post_predict(body: PredictRequest):
    """Task C3: a single computed response (not SSE -- predict() is one
    bounded pipeline, not a long streaming loop), returning predict.predict's
    dict as JSON.

    Key handling mirrors /api/analyze: engine.load_key() raises SystemExit
    (a BaseException) when no key is configured. Caught here and turned into
    an honest 503 with the load_key message as `detail` -- never a raw 500
    stack leak, and predict() (which would fabricate nothing anyway) is
    never reached without a client.
    """
    try:
        key = engine.load_key()
    except SystemExit as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    client = Anthropic(api_key=key)
    return predict.predict(client, body.query)


@app.get("/api/atlas")
def get_atlas():
    """Composition of the Predict reference atlas, so the UI can tell users what
    Predict actually reasons from (it is NOT the Analyze dataset picker -- Predict
    blends measured signatures across the atlas). Key-free: read straight off the
    committed predict.ATLAS, no network call, no fabrication. Grouped by domain
    with the real perturbation labels."""
    perts = predict.ATLAS["perturbations"]
    by_domain: dict[str, list[str]] = {}
    for p in perts:
        by_domain.setdefault(p["domain"], []).append(p["label"])
    return {
        "datasets": predict.ATLAS.get("meta", {}).get("datasets", []),
        "n": len(perts),
        "domains": [
            {"domain": domain, "count": len(labels), "labels": labels}
            for domain, labels in by_domain.items()
        ],
    }


@app.get("/api/audit")
def get_audit():
    """Task C5: the full 3-arm leave-one-out self-audit (random_neighbors
    floor, claude_neighbors deployed pipeline, cosine_neighbors oracle
    ceiling, shuffle_baseline, arm_difference_ci) -- audit_api.AUDIT is
    computed ONCE at import from the committed atlas.json + audit_claude.json
    artifact, so this route is key-free and makes no network call. If the
    artifact was never precomputed, audit_api.AUDIT is None and this
    returns an honest 503 rather than a fabricated audit.
    """
    if audit_api.AUDIT is None:
        raise HTTPException(status_code=503, detail="self-audit artifact not precomputed")
    return audit_api.AUDIT
