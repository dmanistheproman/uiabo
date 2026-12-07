# Hosted backend setup

The current service and deployment script use a minimum of **0** instances and a maximum of **2**. The November release notes below describe settings at the time of each release.

## Deepfake provider recovery update — 17 November 2026

- Production revision: `uiabo-backend-deepfake-retry-1117`, receiving 100% traffic.
- Immutable image: `asia-southeast1-docker.pkg.dev/uiabo-69497/uiabo/backend@sha256:2f5d76f3020c4da30dd90574e6ff14d805a25854bb2b5c9ecb7fb3c34f69e347`.
- Cloud Build: `ac285528-2199-42c3-a2fb-29338d1d88d2`. Only the shared image-provider helper and deepfake service were layered onto the previous production image.
- Deepfake visual review makes at most three provider attempts, with approximately 2- and 5-second waits plus a small jitter. A bounded provider Retry-After is honoured. All attempts share the existing 180-second deadline and three-call ceiling; the SDK cannot multiply retries.
- Detector inference runs once. Attempts reuse its result and do not repeat result saving or allowance charging. Failed checks remain uncharged, and model disagreement still produces Uncertain.
- Every provider attempt records operation, attempt number, duration, outcome and recovery status. Failures also record the numeric provider status, exception category, next wait and stop reason. Images, prompts, credentials and raw provider messages are excluded.
- Image-context stages retain their existing retry policy and shared call limit. No model, model weights, scoring rule, mobile API contract, or fallback provider was changed.
- Validation: 129 affected offline tests passed and three optional live tests were skipped. Real-SDK mock-transport tests verify three requests at most. The tagged live demo returned Fake in 9.27 seconds, saved one result and consumed one allowance; same-key replay returned that result without another charge. This successful live request needed no retry and is not a timing or provider-availability guarantee.
- Production health and protected-route checks passed. Environment/secrets, runtime identity, CPU, memory, concurrency, startup probe and timeout match the previous revision. Service limits remain minimum 1 and maximum 2 instances. No APK update is needed.
- Rollback revision: `uiabo-backend-auditfix-1113`.

## Deepfake reliability update â€” 12 November 2026

- Production revision: `uiabo-backend-deepfake-v2-1112`.
- Immutable image: `asia-southeast1-docker.pkg.dev/uiabo-69497/uiabo/backend@sha256:22c060f73aeed0ba9ec85ebe7de7ce1572d12c502cc7c306a1a9cdb0cb1f2a0e`.
- Cloud Build: `07a83246-108b-4d6a-93f5-6a5701cd370b`; two reviewed runtime files layered onto the previous image. Runtime identity, environment/secrets, resources, concurrency and timeout were checked against the prior revision and retained.
- Temporary visual-service failures receive one bounded provider-stage retry. Detector inference and result saving are not repeated by that retry. Future failures log the exception category and numeric provider status without uploaded images, tokens or provider messages.
- Uncertain results retain the separate visual findings, limitations and explicit disagreement explanation. Model weights, preprocessing and the agreement requirement are unchanged; the supplied generated woman image still returns Uncertain because the detector predicts Real while the visual review identifies AI artifacts.
- Tagged-revision live validation passed: supplied image analysis, saved explanation, saved-image download, same-key replay and a single allowance charge. Temporary identity, stored image and test records were removed. The analysis took 11.86 seconds in that run; this is not a processing-time guarantee.
- Offline checks: 58 backend tests and 28 targeted mobile tests passed; two opt-in backend live tests were skipped. Android Hermes export passed.
- Rollback revision: `uiabo-backend-context-v5-1112`.
- Mobile build 7 is published at https://uiabo-69497.web.app/downloads/uiabo-1.0.1-7.apk. The website download page points to it; the publicly downloaded APK matches the verified release hash and the existing signing certificate. See [APK build details](../docs/setup/APK_BUILD.md).

```powershell
gcloud.cmd run services update-traffic uiabo-backend --to-revisions=uiabo-backend-context-v5-1112=100 --region=asia-southeast1 --project=uiabo-69497
```

## Aligned fact-check verdicts â€” 12 November 2026

- Production revision: `uiabo-backend-context-v5-1112`, receiving 100% traffic.
- Image digest: `sha256:afbf21b46c7485b3c74caa6b0d1a38dddd237722dd0beb5fecb228bbe7ca0995` in the existing backend repository.
- Cloud Build: `64e1d34f-ea5e-48c2-93a8-1f20f20b22bd`. The release layers six reviewed runtime files onto the previous deployed v4 image.
- New image-context records carry the same seven explicit factual verdicts as text checking. The older concern field remains for older-client compatibility. Search now includes a bounded verification query and the assessment distinguishes central contradictions from incidental sensible advice.
- Staged live checks passed for negative and positive image verdicts, OCR-to-text assessment, saved-result verdict persistence, saved images, missing-context clarification without an allowance charge, and reporting. Report snapshot persistence was separately checked against a temporary owned fixture copied from the successful v5 assessment, because the submission response is only a receipt. All temporary accounts and data were removed.
- Two additional image replays encountered the provider's explicit temporary high-demand HTTP 503. These remained failed checks rather than factual verdicts. The deployment does not guarantee external provider availability.
- Rollback target: `uiabo-backend-context-v4-1111`. CPU, memory, instance limits, authentication, secrets and scheduled cleanup configuration are retained.

```powershell
gcloud.cmd run services update-traffic uiabo-backend --to-revisions=uiabo-backend-context-v4-1111=100 --region=asia-southeast1 --project=uiabo-69497
```

## Image-context release â€” 11 November 2026

- Production revision: `uiabo-backend-context-v4-1111`, receiving 100% traffic.
- Immutable image: `asia-southeast1-docker.pkg.dev/uiabo-69497/uiabo/backend@sha256:fbdeab47294241f0107b9d07260126df9923fd31cce7a5402ce4b9c253af9b10`.
- Built with Google Cloud Build `7af6f101-a666-4832-bff3-327e7ae619fd` using the previous deployed image as its base and the five reviewed image-context runtime files. Docker Desktop could not start on the development PC.
- The pipeline now accepts factual statements printed inside infographics and screenshots. Supplied descriptions undergo claim extraction; missing claims ask for clarification before evidence search. Clarification saves no result and uses no allowance.
- Staged live checks passed using a temporary Firebase account: the supplied infographic returned `Low Concern` without a typed caption in 7.38 seconds; blank-image clarification returned HTTP 422 without reducing allowance; result retrieval and saved-image download passed. Temporary test identity, records and images were removed.
- The existing runtime configuration, service account, resource limits and scheduled cleanup job are retained. The original revision `uiabo-backend-00002-g2f` remains available for rollback.

Rollback if necessary:

```powershell
gcloud.cmd run services update-traffic uiabo-backend --to-revisions=uiabo-backend-00002-g2f=100 --region=asia-southeast1 --project=uiabo-69497
```

## Current deployment status â€” 10 November 2026

- Backend: `https://uiabo-backend-ur4e5qdefq-as.a.run.app`
- Ready revision: `uiabo-backend-00002-g2f`; 100% traffic routed successfully.
- Startup memory raised from 2 GiB to 4 GiB after a confirmed Cloud Run out-of-memory termination. CPU remains 2, concurrency 1, maximum instances 2, request timeout 300 seconds; one minimum instance is now kept ready to reduce idle startup delays (idle billing applies).
- Verified the public `/health` response is `ok` and unauthenticated `POST /analysis/text` returns 401. No paid analysis or production-data mutation was used in these checks.
- Cleanup scheduler is enabled; execution `uiabo-account-cleanup-fkw4n` completed successfully in 18.08 seconds.
- Live hosted smoke checks passed for accounts, allowances, demo upgrade, all five checking features, stored images/results and reporting. A temporary test identity and its data were removed. These synthetic checks do not replace real-device acceptance testing or measure detection accuracy.
- The mobile app now uses this hosted URL. See [APK build status](../docs/setup/APK_BUILD.md) for packaging progress.

Run from the OpenAI working repository after uploading the four secrets and granting the backend service account the documented permissions:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\Deploy-Backend.ps1
```

Docker Desktop must be running. This command creates/updates **billable cloud resources** in project `uiabo-69497`, region `asia-southeast1`:

- A timestamped backend image in the existing `uiabo` Artifact Registry repository.
- `uiabo-backend`: Cloud Run, 2 CPU, 4 GiB memory, concurrency 1, minimum 0 and maximum 2 instances, 300-second request timeout. The service can scale to zero when idle and start on demand. The initial 2 GiB deployment failed during startup (Cloud Run measured 2,285 MiB against a 2,048 MiB limit), so 4 GiB provides startup headroom. The earlier desktop idle-memory measurement was not a startup peak measurement. Continue monitoring memory during live image checks.
- `uiabo-account-cleanup`: a Cloud Run Job with one 512 MiB / 1 CPU task, a 600-second timeout and no immediate automatic retries. It loads the account-cleanup code without loading the image detector.
- A scheduler identity allowed to execute that job, and a Cloud Scheduler trigger every 15 minutes. Neither the cleanup job nor its scheduler receives API-key secrets.

The API uses secret **version 1** for each of the four named keys. Values are never printed, added to source or passed as shell arguments. If you rotate a key, change the version binding in the script before redeploying.

`cloud-run.env.yaml` contains public configuration only. There is no Windows credentials path: Google services use the assigned service account. Demo Premium payments remain enabled, matching the existing app. Add the staff portal's exact HTTPS origin to `CORS_ALLOWED_ORIGINS` when deploying that portal.

The public HTTPS entry point is necessary for the mobile app's Firebase-token requests. Protected app and staff routes still perform their existing authentication, authorization and allowance checks.

## Account deletion

Hosted API instances set `ACCOUNT_DELETION_WORKER_ENABLED=0`. A scheduled cleanup job reads existing deletion requests. It does not create new requests or delete active accounts merely because they exist. The original five-minute grace period remains. Under normal operation, cleanup can start approximately 5â€“20 minutes after a request, depending on schedule alignment; service failures may delay it further.

A transactional Firestore lease prevents overlapping scheduled executions. The lease lasts 20 minutes, longer than the 10-minute job timeout. A killed job leaves its pending requests intact; a later scheduled execution can resume them after lease expiry. Per-account failures retain the existing `retry_pending` status.

Local Uvicorn keeps the original embedded worker by default. Once the cloud job is active, set `ACCOUNT_DELETION_WORKER_ENABLED=0` in local `.env` and restart any local backend using this production database, or stop that backend, so only the scheduled job performs cleanup.

## After deployment

The command prints the backend HTTPS URL and checks `/health`. Health is liveness only: verify login/allowances, all five checks, saved images/results, reports and account deletion before distributing an APK. Confirm one scheduled job execution succeeds in Cloud Run and that the scheduler does not report authorization errors.

No APK or website is published by this script. Configure Expo with the printed URL only after those checks. Account-deletion scheduling, CPU, memory and timeouts must be retained in future deployments.

References: [Cloud Run deployment flags](https://docs.cloud.google.com/sdk/gcloud/reference/run/deploy), [scheduled Cloud Run jobs](https://docs.cloud.google.com/run/docs/execute/jobs-on-schedule), [Cloud Run secrets](https://docs.cloud.google.com/run/docs/configuring/services/secrets).

## Hosted staff portal

The operational portal is live at https://uiabo-portal-69497.web.app and uses the shared Cloud Run API. Its separate Firebase Hosting target is in `../portal/.firebaserc`. Publish portal updates with `python scripts/deploy-firebase.py` from `portal/` after Google Cloud CLI login. The script reads `.env.production` public browser settings; keep server keys in Secret Manager. The two staff domains are authorised in Firebase Authentication and allowed by `CORS_ALLOWED_ORIGINS` in `cloud-run.env.yaml`. Staff roles and verified-email checks remain enforced by the backend.
