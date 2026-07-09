"""
OmniGate FastAPI app.

Serves the dataset registry to the frontend. The Vite dev server runs on
http://localhost:5173; CORS allows that origin for local development.
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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
