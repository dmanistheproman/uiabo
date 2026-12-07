# UIABO Android APK

## Configuration

- Expo project: [@dmanistheproman/uiabo](https://expo.dev/accounts/dmanistheproman/projects/uiabo)
- Android package: `sg.edu.uiabo`
- App version: `1.0.1`
- Build profile: `apk` in `mobile/eas.json`
- Backend: `https://uiabo-backend-ur4e5qdefq-as.a.run.app`
- The APK is a signed release build, not an Expo Go/development-client build. It uses the hosted backend and does not need Metro or the desktop backend running.
- EAS manages the Android signing key. Reuse this project's signing credentials for later updates; replacing the signing key prevents normal updates to existing installations.

The `apk` profile contains only public mobile Firebase configuration and the backend URL. These client values are embedded in any installed app. OpenAI, Gemini, Tavily and Web Risk secrets stay on Cloud Run. No Firebase Admin JSON is included.

The root `.easignore` restricts the upload to mobile runtime source, assets, package files and build configuration. The archive was inspected: 57 mobile-only files, no `.env` or provider-secret values. The pre-install hook rejects an APK build with missing configuration or an emulator HTTP backend address.

## Build

```powershell
cd C:\Dev\uiabo-openai\mobile
npx.cmd eas-cli@27.6.0 build --platform android --profile apk
```

The remote Android version code increments on each build attempt. Gaps after cancelled attempts are normal. `apk` produces an installable APK; a default Play Store AAB would not be directly installable from the website.

## Validation on 10 November 2026

- Installed required native `expo-file-system` and `expo-font` dependencies explicitly.
- Applied the Expo SDK 57 patch versions selected by Expo CLI.
- Expo dependency compatibility check passed; Expo Doctor passed all 21 checks.
- Android JavaScript bundle compiled successfully.
- All 122 existing mobile tests passed.
- Live hosted smoke checks passed using a temporary Firebase account: profile/allowance, demo Premium upgrade, OCR, safe/malware-test URL checks, OpenAI text analysis, deepfake analysis, image-context analysis, saved-image downloads, result history and reporting. Test data and identity were removed.
- The image tests used a synthetic image; these are integration checks, not detection-accuracy evaluation. Email delivery, real-device UI behaviour and install/update behaviour still need release acceptance testing.
- The scheduled cleanup job completed successfully. A real deletion request progressing through the schedule was not part of the smoke test.
- Two compatible npm audit fixes were applied. Eight remaining audit findings concern transitive dependencies; npm proposes major downgrades for the remaining chains. No forced Expo/Firebase downgrade was applied. Expo Doctor passing does not certify absence of dependency vulnerabilities.

Hosted timings from this one run (not performance guarantees): OCR 0.99 seconds; safe link 2.29 seconds; malware test link 0.75 seconds; text 22.79 seconds; deepfake 6.23 seconds; image context 8.00 seconds. A cold server, network conditions and claim complexity can change these times.

## Account-loading update (10 November 2026)

Cloud Run logs showed two account requests taking 60.93 seconds during startup at around 15:02 Singapore time, while subsequent account reads took 0.27-0.36 seconds. The app previously stopped waiting after 20 seconds.

- Cloud Run service minimum instances is now 1, with maximum 2; request-based billing is retained. Idle instance charges apply. The deployment script preserves this setting.
- One account read can now make up to two attempts, with a 45-second HTTP deadline per attempt and a one-second retry delay. Only temporary transport/backend errors are retried; authentication, authorization and missing-profile errors are not.
- Retries stop if the account session changes, deletion is requested or a newer profile edit supersedes the request.
- Profile writes have a 45-second HTTP deadline but are not automatically repeated. Analyses and payments are not automatically repeated.
- Opening the account shows a connecting message. A manual allowance refresh shows loading text while the request and any retry run.
- All 130 mobile tests passed, and the Android bundle compiled. Version 1.0.1, Android version code 4, built successfully with the existing signing key. APK signature verification confirms the same certificate as version code 3.
- Keeping one instance ready reduces idle delays; restarts, simultaneous checks and network/provider failures can still cause delays. This does not make analysis instantaneous.

To return to scale-to-zero after the assessment period, run `gcloud run services update uiabo-backend --min=0 --region=asia-southeast1 --project=uiabo-69497` and update the deployment script to match.

## Current APK

- [Download version 1.0.1](https://uiabo-69497.web.app/downloads/uiabo-1.0.1-7.apk)
- [Expo build 5e139d6d-736f-4bf2-8fbe-4bbe0438c781](https://expo.dev/accounts/dmanistheproman/projects/uiabo/builds/5e139d6d-736f-4bf2-8fbe-4bbe0438c781)
- Local file: `C:\Dev\Releases\UIABO\uiabo-1.0.1-7.apk`.
- Version code 7; version name 1.0.1. Built on 12 November 2026 (Singapore).
- Size: 70,933,819 bytes.
- SHA-256: `2ce8d75fbc5f08ecc0f92704894e877fe25f795b9365ad53c716cf24f4f0b045`.
- Deepfake submission refreshes a missing or stale zero allowance rather than silently disabling a selected image. A confirmed exhausted allowance still prevents upload; the backend remains authoritative for entitlement and quota.
- Backend revision: `uiabo-backend-deepfake-v2-1112`. Transient visual-service failures get one bounded retry. Uncertain results retain the visual findings and explain disagreement; model weights and classification policy are unchanged. Earlier saved results retain their original explanation.
- Hosted checks passed for the supplied public generated image, saved disagreement explanation, saved image, same-key replay and one allowance charge. The image remains Uncertain because the two checks disagree. All temporary test data were removed.
- Android Hermes export passed. APK signature, package `sg.edu.uiabo`, version code 7, minimum API 24 and target API 36 verified. Certificate SHA-256 `cac81de6290600c76e8cbdd97db3116328ea3ccbeb5cf89ae174a4d541960289` matches the previous APK. Inspection of the signed bundle confirms the allowance-recovery code is included.
- Install over the previous version. Physical-device installation and the intermittent allowance scenario still need real-device acceptance testing.

## Previous APK — build 6

- [Download version 1.0.1](https://uiabo-69497.web.app/downloads/uiabo-1.0.1-6.apk)
- [Expo build ed39f1fc-3493-4672-9697-12f0b96c870e](https://expo.dev/accounts/dmanistheproman/projects/uiabo/builds/ed39f1fc-3493-4672-9697-12f0b96c870e)
- Local file: `C:\Dev\Releases\UIABO\uiabo-1.0.1-6.apk`
- Android version code: 6; version name: 1.0.1. Built on 12 November 2026 (Singapore).
- Size: 70,933,419 bytes.
- SHA-256: `2512cd184042555a8ad45bf7d79ead21323936248332e60f2a9ec2c1e80c7a0c`
- Image context, image-result history and portal reporting now use the text-checking factual verdict vocabulary. OCR continues to submit reviewed words through the text pipeline. Historical assessments are preserved and can be rechecked.
- Hosted backend revision: `uiabo-backend-context-v5-1112`. Staged live checks covered negative/positive image verdicts, OCR-to-text, saved results/images, reporting and uncharged clarification. Temporary high-demand provider 503 responses were also observed and remain service failures, not factual verdicts.
- Signature verified: certificate SHA-256 `cac81de6290600c76e8cbdd97db3116328ea3ccbeb5cf89ae174a4d541960289` matches the previous build. Manifest confirms package `sg.edu.uiabo`, version code 6, minimum API 24 and target API 36. Inspection of the signed APK's Android bundle confirms the new image-verdict helper is included.
- Install over the previous version; package ID and signing certificate are unchanged. Physical-device installation and an extended idle/resume check remain for the user.

## Original completed APK

[Build 7de24d15-28a0-4a80-90c8-3c887b76f716](https://expo.dev/accounts/dmanistheproman/projects/uiabo/builds/7de24d15-28a0-4a80-90c8-3c887b76f716) finished successfully on 10 November 2026. Android version code: 3.

- [Download the signed APK](https://expo.dev/artifacts/eas/BrldoQyex007Lp3iiZAYcjm76ANe2o2O_Qdx6G1WCUw.apk)
- Local copy: `C:\Dev\Releases\UIABO\uiabo-1.0.0-3.apk`
- Size: 70,929,679 bytes (approximately 70.9 MB).
- SHA-256: `e20078e8b18fa3ae3f36110c979890cc4c5636aef5e7c401f02f7112fbd3c806`
- Android SDK `apksigner` verified the APK signature successfully (v2 signing, one signer).
- APK manifest confirms `sg.edu.uiabo`, version `1.0.0`, version code `3`, minimum Android 7.0 (API 24), target API 36, ARM and x86 architectures.

The native build and artifact checks passed. No device was attached for installation testing; the real-phone checks below remain before publishing the website download.

## Before putting the APK on the website

1. Download and install the completed APK on an Android phone.
2. Stop local Uvicorn and Metro, and use mobile data to confirm independence from the development PC.
3. Check login, allowance, each checking feature, saved results/images, reporting and demo upgrade. Check account deletion using a disposable account.
4. Verify the saved image picker works after closing/reopening the app and that all text/icons render correctly.
5. Publish the tested APK on Firebase Hosting, then set the website's `content.json` `downloadUrl` to that HTTPS APK URL and rebuild/publish the website.

The public Firebase website at https://uiabo-69497.web.app links to the current APK. Rebuild the clean source submission after final release changes.

References: [Expo APK builds](https://docs.expo.dev/build-reference/apk/), [EAS configuration](https://docs.expo.dev/build/eas-json/), [build upload filtering](https://docs.expo.dev/build-reference/easignore/).
