# Builds and uploads the backend, then deploys Cloud Run and scheduled cleanup.
# Contains no API-key values and does not read the developer's .env.
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$projectId = 'uiabo-69497'
$region = 'asia-southeast1'
$serviceName = 'uiabo-backend'
$runtimeAccount = "uiabo-backend@$projectId.iam.gserviceaccount.com"
$schedulerName = 'uiabo-cleanup-scheduler'
$schedulerAccount = "$schedulerName@$projectId.iam.gserviceaccount.com"
$jobName = 'uiabo-account-cleanup'
$repoRoot = Split-Path -Parent $PSScriptRoot
$gcloudPath = (Get-Command gcloud.cmd -ErrorAction SilentlyContinue).Source
if (-not $gcloudPath) {
    $gcloudPath = Join-Path $env:LOCALAPPDATA 'Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd'
}
if (-not (Test-Path -LiteralPath $gcloudPath)) { throw 'Install Google Cloud CLI first.' }
# Docker's gcloud credential helper also needs to find the CLI.
$env:Path += ';' + (Split-Path -Parent $gcloudPath)

function Invoke-Gcloud {
    param([string[]]$CliArgs)
    & $gcloudPath @CliArgs
    if ($LASTEXITCODE -ne 0) { throw "Google Cloud command failed: $($CliArgs[0..1] -join ' ')" }
}

Push-Location $repoRoot
try {
    Write-Host 'Checking the project, runtime identity and four secret versions...'
    Invoke-Gcloud -CliArgs @('projects', 'describe', $projectId, '--format=value(projectId)')
    Invoke-Gcloud -CliArgs @('iam', 'service-accounts', 'describe', $runtimeAccount, "--project=$projectId", '--format=value(email)')
    $secretIds = @('uiabo-openai-api-key', 'uiabo-gemini-api-key', 'uiabo-tavily-api-key', 'uiabo-web-risk-api-key')
    foreach ($secret in $secretIds) {
        $state = Invoke-Gcloud -CliArgs @('secrets', 'versions', 'describe', '1', "--secret=$secret", "--project=$projectId", '--format=value(state)')
        if (($state -join '').Trim().ToUpperInvariant() -ne 'ENABLED') { throw "Secret $secret version 1 is not enabled." }
    }
    Invoke-Gcloud -CliArgs @('services', 'enable', 'cloudscheduler.googleapis.com', "--project=$projectId", '--quiet')
    Invoke-Gcloud -CliArgs @('auth', 'configure-docker', "$region-docker.pkg.dev", '--quiet')

    $releaseTag = 'hosted-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
    $imageUri = "$region-docker.pkg.dev/$projectId/uiabo/backend:$releaseTag"
    Write-Host 'Building and uploading the version with scheduled cleanup support...'
    & docker build --platform linux/amd64 -t $imageUri ./backend
    if ($LASTEXITCODE -ne 0) { throw 'Docker build failed.' }
    & docker push $imageUri
    if ($LASTEXITCODE -ne 0) { throw 'Docker upload failed.' }
    # Pin the immutable digest, so moving a tag cannot change a later deployment.
    $digest = Invoke-Gcloud -CliArgs @('artifacts', 'docker', 'images', 'describe', $imageUri, "--project=$projectId", '--format=value(image_summary.digest)')
    $digest = ($digest -join '').Trim()
    if ($digest -notmatch '^sha256:[a-f0-9]{64}$') { throw 'Could not verify the uploaded image digest.' }
    $immutableImage = "$region-docker.pkg.dev/$projectId/uiabo/backend@$digest"

    Write-Host 'Preparing the cleanup job and its scheduler identity...'
    $existingAccounts = Invoke-Gcloud -CliArgs @('iam', 'service-accounts', 'list', "--project=$projectId", '--format=value(email)')
    if ($existingAccounts -notcontains $schedulerAccount) {
        Invoke-Gcloud -CliArgs @('iam', 'service-accounts', 'create', $schedulerName, "--project=$projectId", '--display-name=UIABO cleanup scheduler', '--quiet')
    }
    Invoke-Gcloud -CliArgs @('run', 'jobs', 'deploy', $jobName, "--project=$projectId", "--region=$region",
        "--image=$immutableImage", "--service-account=$runtimeAccount", '--command=python', '--args=-m,app.accounts.cleanup_job',
        '--tasks=1', '--parallelism=1', '--max-retries=0', '--task-timeout=600s', '--cpu=1', '--memory=512Mi',
        "--set-env-vars=GOOGLE_CLOUD_PROJECT=$projectId,FIREBASE_STORAGE_BUCKET=$projectId.firebasestorage.app", '--quiet')
    Invoke-Gcloud -CliArgs @('run', 'jobs', 'add-iam-policy-binding', $jobName, "--project=$projectId", "--region=$region",
        "--member=serviceAccount:$schedulerAccount", '--role=roles/run.invoker', '--quiet', '--format=none')
    $scheduleNames = Invoke-Gcloud -CliArgs @('scheduler', 'jobs', 'list', "--project=$projectId", "--location=$region", '--format=value(name)')
    $schedulePath = "projects/$projectId/locations/$region/jobs/$jobName"
    $scheduleAction = if ($scheduleNames -contains $schedulePath) { 'update' } else { 'create' }
    $headerOption = if ($scheduleAction -eq 'update') { '--update-headers=Content-Type=application/json' } else { '--headers=Content-Type=application/json' }
    Invoke-Gcloud -CliArgs @('scheduler', 'jobs', $scheduleAction, 'http', $jobName, "--project=$projectId", "--location=$region",
        '--schedule=*/15 * * * *', '--time-zone=Asia/Singapore', '--http-method=POST',
        "--uri=https://run.googleapis.com/v2/projects/$projectId/locations/$region/jobs/${jobName}:run",
        "--oauth-service-account-email=$schedulerAccount", '--oauth-token-scope=https://www.googleapis.com/auth/cloud-platform',
        '--message-body={}', $headerOption, '--attempt-deadline=60s', '--max-retry-attempts=0', '--quiet')

    Write-Host 'Deploying the API (public HTTPS entry; app routes retain Firebase authentication)...'
    $secretBindings = 'OPENAI_API_KEY=uiabo-openai-api-key:1,GEMINI_API_KEY=uiabo-gemini-api-key:1,TAVILY_API_KEY=uiabo-tavily-api-key:1,WEB_RISK_API_KEY=uiabo-web-risk-api-key:1'
    Invoke-Gcloud -CliArgs @('run', 'deploy', $serviceName, "--project=$projectId", "--region=$region",
        "--image=$immutableImage", "--service-account=$runtimeAccount", '--allow-unauthenticated', '--port=8080',
        '--cpu=2', '--memory=4Gi', '--concurrency=1', '--min=0', '--max=2', '--cpu-throttling', '--cpu-boost', '--timeout=300s',
        '--startup-probe=httpGet.path=/health,httpGet.port=8080,timeoutSeconds=5,periodSeconds=10,failureThreshold=24',
        "--env-vars-file=$PSScriptRoot\cloud-run.env.yaml", "--set-secrets=$secretBindings", '--quiet')
    $serviceUrl = Invoke-Gcloud -CliArgs @('run', 'services', 'describe', $serviceName, "--project=$projectId", "--region=$region", '--format=value(status.url)')
    $serviceUrl = ($serviceUrl -join '').Trim()
    if ($serviceUrl -notmatch '^https://') { throw 'Cloud Run did not return an HTTPS URL.' }
    $health = Invoke-RestMethod -Uri "$serviceUrl/health" -TimeoutSec 60
    if ($health.status -ne 'ok') { throw 'The hosted health check did not pass.' }
    Write-Host "Backend URL: $serviceUrl"
    Write-Host 'Health passed. Authenticated feature tests and the APK build are next.'
}
finally {
    Pop-Location
}
