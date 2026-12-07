# Teammate setup

On Windows, install Git and Node.js 24. For Android development, install Android Studio or use an Android device with a compatible Expo development environment. The mobile package and lockfile specify Expo SDK 57.

## Try the hosted app

Install the APK from the [UIABO download page](https://uiabo-69497.web.app/download.html), then sign in with a verified app account. Premium access enables the image features. Staff use the separate [operations portal](https://uiabo-portal-69497.web.app/) with a role provisioned by an administrator.

## Clone and develop

```powershell
git clone https://github.com/dmanistheproman/uiabo.git
cd uiabo
```

For mobile development, follow the [Android README](../../mobile/README.md). For web development, follow the [staff portal README](../../portal/README.md). Each client needs Firebase's public web configuration for the same project as its backend.

Run the [backend locally](../../backend/README.md) if you are changing server code. Request approved project access and obtain provider keys through the project owner's secure handover channel. Use a development Firebase project for test data where available.

## Before handing off a change

Run the affected component's tests. Verify the changed flow from the app or portal, including expected errors and permissions. In the pull request, record the test commands, the result and any setup changes teammates need.

## Setup guides

- [Docker backend](DOCKER_SETUP.md)
- [Android APK builds](APK_BUILD.md)
- [Google Cloud Vision OCR](GOOGLE_VISION_OCR_SETUP.md)
- [Google Web Risk](WEB_RISK_SETUP.md)
- [Saved image storage](IMAGE_STORAGE_SETUP.md)
- [Demo Premium checkout](DEMO_PREMIUM_SETUP.md)
- [Hosted deployment](../../deploy/README.md)

The older [Windows setup](archive/2026-09-17-setup.md), [desktop OCR](archive/OCR_SETUP.md), [Gemini PDF reader](archive/GEMINI_PDF_SETUP.md) and [OpenAI assessment experiment](archive/OPENAI_ASSESSMENT_SETUP.md) guides are kept for reference.
