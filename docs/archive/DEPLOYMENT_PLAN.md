# UIABO deployment plan

Recorded 10 November 2026 (Singapore time). The backend is deployed to Cloud Run with 4 GiB memory after correcting a startup out-of-memory failure. Public health, missing-auth rejection and live authenticated feature smoke checks pass. The mobile app points to Cloud Run and its first signed APK build completed successfully; the downloaded APK's signature and package metadata were verified. Real-device acceptance testing and website download publication remain. See [deployment status](../../deploy/README.md), [APK build status](../setup/APK_BUILD.md) and [Docker setup](../setup/DOCKER_SETUP.md).

## Agreed hosting direction

- Host the website and APK download on Firebase Hosting.
- Deploy the FastAPI backend to Google Cloud Run.
- Configure the mobile app to call the Cloud Run HTTPS endpoint directly.
- Do not route long analysis requests through Firebase Hosting rewrites: Hosting has a 60-second request timeout.
- Keep Firebase Authentication, Firestore and optional private image Storage connected to the hosted backend.
- Host the staff portal as a static web build. Its browser API requests should also target the backend directly, with the portal origin explicitly allowed by backend CORS and existing staff authentication preserved.

## Timeout plan

| Layer | Planned setting |
| --- | --- |
| OpenAI research and assessment budget | Retain the current 180 seconds |
| Mobile text-analysis request | Retain the current 240 seconds |
| Cloud Run request timeout | Configure explicitly to 300 seconds |

The 180-second budget covers research/assessment, not every part of the HTTP request. Check startup, authentication, storage and response overhead during deployment testing. Review each image/OCR/link endpoint's own limits too. Larger timeouts do not guarantee successful processing or recovery from a lost phone connection.

If stronger disconnect recovery is needed later, use durable queued analysis jobs with a job ID and status/result endpoints. Do not rely on an in-process task continuing after an HTTP response or instance shutdown.

## Docker recommendation

Dockerise the backend to specify its Python environment, system dependencies, application dependencies and model installation reproducibly. This is recommended for UIABO's PyTorch/timm image detector and FastAPI stack, although Cloud Run can also build a container from source without a Dockerfile.

Do not Dockerise the Android app for distribution. Build a signed standalone APK with Expo's build service. End users install the APK and do not need Docker, Python, Expo Go or a connection to the development PC.

The static website and staff portal do not need Docker. Firebase-managed services do not need containers maintained by this project.

## Backend preparation before deployment

- Dockerfile, restricted .dockerignore, local Compose setup and Linux dependency lock are implemented. Follow docs/setup/DOCKER_SETUP.md to build and run them.
- Resolve and pin compatible Linux/Python and machine-learning dependencies; a successful Windows setup is not proof the Linux image builds.
- The pinned detector checkpoint is baked into the image and verified by SHA-256. The model uses a strict full checkpoint load; redundant pretrained timm weights are no longer downloaded first.
- Measure memory, CPU inference time and startup time before choosing Cloud Run resources and concurrency. Docker does not provide a GPU or remove those requirements.
- Bind the server to 0.0.0.0 and the Cloud Run PORT environment variable.
- Keep API keys and service-account JSON out of the Docker image, APK, source submission and public download directory. Use appropriate cloud identity and secret configuration.
- Scheduled account cleanup and an embedded-worker toggle are implemented and tested locally. The deploy/Deploy-Backend.ps1 script creates the job and scheduler; verify their live executions after deployment.
- Preserve Firebase token verification, account ownership, allowances, idempotency and staff authorization.

## Release order

1. Prepare and test the backend container.
2. Deploy the backend and configure credentials, permissions, resources and timeouts.
3. Set the mobile build's EXPO_PUBLIC_API_URL to the hosted HTTPS endpoint; never ship the emulator default 10.0.2.2:8000 as the production endpoint.
4. Configure Expo APK builds, signing and versioning; audit native dependencies and the build context.
5. Test the installed APK on a real phone over mobile data with the development backend and Expo stopped. Include text, link, OCR, both image checks, accounts, history, images, allowances and failure recovery.
6. Publish the tested APK and connect the website Download button.
7. Regenerate the clean source submission from the final working code after deployment/build changes. The existing submission folder is an earlier snapshot and will not update automatically.

## Official references

- Firebase Hosting and Cloud Run, including the Hosting timeout: https://firebase.google.com/docs/hosting/cloud-run
- Cloud Run request timeout: https://docs.cloud.google.com/run/docs/configuring/request-timeout
- Cloud Run source/container builds: https://docs.cloud.google.com/run/docs/deploying-source-code
- Expo APK builds: https://docs.expo.dev/build-reference/apk/
