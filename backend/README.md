# UIABO backend

The FastAPI service checks text, URLs and images, enforces access and allowances, and saves results to Firebase. The Android app and staff portal use the same API. The hosted service runs on Cloud Run and can scale to zero when idle.

## Run locally

Use Python 3.14, or use the [Docker setup](../docs/setup/DOCKER_SETUP.md). From the repository root in PowerShell:

```powershell
Copy-Item backend/.env.example .env
py -3.14 -m venv backend/.venv
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --env-file ../.env --host 0.0.0.0 --port 8000
```

Fill in the root `.env` before starting. Use authorised Firebase credentials and enable Firestore, Cloud Storage and Cloud Vision in the configured Google Cloud project as needed. The example uses the same analysis modes as production. The first setup downloads the pinned AI-image detector checkpoint and verifies its checksum.

Use `http://127.0.0.1:8000/health` to confirm the API is serving requests. For tests, run `.\.venv\Scripts\python.exe -m pytest -q` from this folder. Review the [deployment guide](../deploy/README.md) before publishing a release.
