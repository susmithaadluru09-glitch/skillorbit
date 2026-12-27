"""Make the demo database ahead of time: python -m app.prepare

A free host starts from the uploaded files on every wake. Doing the slow part while the site is being
built means visitors wait only for the server itself.
"""

from fastapi.testclient import TestClient

from app.main import app

if __name__ == "__main__":
    with TestClient(app) as client:
        print("Demo data is ready:", client.get("/api/health").json()["counts"])
