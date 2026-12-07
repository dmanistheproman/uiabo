# Run the UIABO backend with Docker

This packages the backend only. Expo, the Android APK, website and staff portal are separate. Run the commands below from `C:\Dev\uiabo-openai` with Docker Desktop running in Linux-container mode.

## 1. Build

```powershell
cd C:\Dev\uiabo-openai
docker build --platform linux/amd64 -t uiabo-backend:local ./backend
```

The first build downloads Python dependencies and the image detector checkpoint. Allow several minutes and several GB of disk space. Later builds reuse Docker's cache. The image uses CPU inference; it does not require a GPU or an OCR server on your desktop.

`backend/.dockerignore` permits only runtime Python source and build inputs. Your `.env`, Firebase credentials, virtual environment, tests, Git history and local model cache are excluded. The published detector checkpoint is downloaded separately at a pinned revision and checked by SHA-256 during build and startup.

## 2. Start locally

Keep your existing root `.env`. Provide the absolute path to your existing Firebase service-account JSON file, **not its contents**:

```powershell
$env:UIABO_FIREBASE_CREDENTIALS = 'C:\path\to\your\service-account.json'
docker compose up -d
docker compose logs --tail 30 backend
Invoke-RestMethod http://127.0.0.1:8000/health
```

Replace the example path. Compose mounts the JSON and `.env` read-only; neither goes into the image. It replaces the Windows credentials path with the correct path inside the container. Values are loaded with python-dotenv so quoted values in your existing `.env` work normally. Environment variables injected by the host/cloud take precedence.

Port 8000 must be free. Stop your old Uvicorn process first, or use another host port:

```powershell
$env:UIABO_HTTP_PORT = '8001'
docker compose up -d
```

If you change the host port, update the app's `EXPO_PUBLIC_API_URL` and portal API configuration accordingly. With port 8000, an Android emulator can keep `http://10.0.2.2:8000`.

After a backend source change:

```powershell
docker compose up -d --build
```

After changing `.env` or credentials, restart the backend so it reloads them:

```powershell
docker compose restart backend
```

Stop the backend:

```powershell
docker compose down
```

This removes the local service container, not your Firebase data. Docker Desktop/WSL may remain running until you quit Docker Desktop.

## 3. Hosting later

No cloud deployment is performed by these files.

- Deploy this Linux AMD64 image to Cloud Run. It binds to `0.0.0.0` and the supplied `PORT` (8080 by default), and uses one Uvicorn worker to avoid duplicate model copies.
- Inject provider keys through secrets. Use a Cloud Run service identity with the required Firebase/Firestore/Storage/Vision permissions instead of mounting a downloaded service-account JSON. Set the appropriate Google project configuration.
- Set `TEXT_ANALYSIS_MODE=openai_web`, `OCR_PROVIDER=google_vision`, and the other feature settings used by the current `.env` explicitly in the hosted service. The local `.env` is not deployed.
- Set `CORS_ALLOWED_ORIGINS` to the exact HTTPS staff-portal/website origins, separated by commas. Local development origins remain supported. Do not use a wildcard for the portal.
- Configure a **300-second Cloud Run request timeout**. Keep the current 180-second research/assessment budget and 240-second mobile text timeout. A health check succeeding does not verify provider keys, billing or Firebase permissions.
- Point the APK directly to the backend's HTTPS URL. Firebase Hosting rewrites have a 60-second timeout, so do not proxy analysis through them.
- Measure memory, startup time and CPU inference before choosing resources. Start evaluation with one concurrent request per instance; avoid unbounded scaling while assessing API spending and the deletion worker below.
- Use the prepared [cloud deployment script](../../deploy/README.md): it disables the hosted API's embedded deletion worker and schedules the separate cleanup job every 15 minutes. The job uses a Firestore lease to avoid overlapping scheduled executions. Stop any local backend's embedded worker against the production database once the cloud job is active. Local Docker retains the embedded worker unless you set `ACCOUNT_DELETION_WORKER_ENABLED=0`.
- Test all authenticated features on a real phone before distributing the APK. The image detector's synthetic smoke test only proves it runs; it does not measure accuracy.

Cloud Run also has platform startup and shutdown limits. The image bakes in model weights to avoid network downloads during startup. Long analysis remains synchronous: a lost mobile connection still needs appropriate retry/recovery handling.

## Files

| File | Purpose |
| --- | --- |
| `backend/Dockerfile` | Linux CPU image, model installation, non-root server |
| `backend/.dockerignore` | Restricts build context and excludes secrets |
| `backend/requirements-container.txt` | Container runtime dependency versions |
| `backend/docker/start.py` | Loads optional mounted settings and honours `PORT` |
| `backend/docker/healthcheck.py` | Checks liveness without spending API credits |
| `backend/app/deepfakeAI_analysis/model_assets.py` | Pins and verifies detector checkpoint |
| `compose.yaml` | Local port mapping and read-only credential mounts |

## Validation completed on 10 November 2026

- Built `uiabo-backend:local` for Linux AMD64; dependency consistency check passed.
- Started the complete API and ran CPU detector inference with Docker networking disabled and no credentials. Health, missing-auth rejection, allowed/blocked CORS origins and non-root execution passed.
- Started the real Uvicorn entry point on a temporary port. Confirmed `PORT` overrides a conflicting mounted `.env` value and quoted `.env` settings load correctly.
- Ran the container health-check command and confirmed a clean stop with exit code 0. Removed the temporary server container afterwards.
- Validated Compose syntax with the existing local credential-path setting, without displaying credential contents.
- Observed approximately 748 MiB idle container memory on this desktop. This is not peak memory, a cloud sizing guarantee, or an end-to-end analysis timing measurement.

The test used a synthetic image, no paid provider calls and no production Firebase credentials. Live feature acceptance testing and cloud deployment are still required. Docker Desktop remains running after the build; quit it when you do not need local containers.

The clean source submission folder is an earlier snapshot. Regenerate it after finalising deployment files; do not copy a built Docker image or credentials into the source submission.

References: [Docker build guidance](https://docs.docker.com/build/building/best-practices/), [Cloud Run container requirements](https://docs.cloud.google.com/run/docs/container-contract), [Cloud Run CPU/billing settings](https://docs.cloud.google.com/run/docs/configuring/billing-settings), [Firebase Hosting timeout](https://firebase.google.com/docs/hosting/cloud-run).
