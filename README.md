# UIABO

**AI-assisted misinformation checking for short-form content**

UIABO is a final-year project that helps users check messages, links and images before sharing them. Its Android interface uses plain-language results and expandable explanations, with older Singaporean users in mind.

[Android download](https://uiabo-69497.web.app/download.html) · [Project website](https://uiabo-69497.web.app/) · [Staff portal](https://uiabo-portal-69497.web.app/)

## What you can check

| Feature | What it returns |
| --- | --- |
| Check text | An evidence-based verdict, explanation and cited sources for an English claim. |
| Check link safety | A warning when a URL matches a known threat list, or a no-known-threats result. |
| Read image text | Editable text extracted from a screenshot or photo. The reviewed text can be fact-checked. |
| Check image context | An evidence-based assessment of the message in an image or a description supplied by the user. |
| Deepfake / AI image check | A Real, AI-generated or Uncertain classification from a detector and a visual review. |

Text and image-context fact-checks use qualitative evidence labels, including **Not enough evidence** when the evidence cannot settle the claim. Users can reopen saved results and report incorrect assessments for staff review.

## Repository guide

| Folder | Purpose |
| --- | --- |
| [mobile](mobile/README.md) | Expo and React Native Android app |
| [backend](backend/README.md) | FastAPI, evidence workflows, accounts and Firebase access |
| [portal](portal/README.md) | React and Vite staff portal |
| [deploy](deploy/README.md) | Cloud Run and deployment operations |
| [docs/setup](docs/setup/README.md) | Installation, provider configuration and build guides |
| [docs/team](docs/team/README.md) | Team responsibilities and handover checks |
| [evaluation](evaluation/README.md) | Evaluation materials and historical comparisons |
| [submission](submission/README.md) | Project documentation and submission materials |

Start with the [teammate setup guide](docs/setup/README.md). The Android app and staff portal call the shared FastAPI service. Firebase Authentication handles app sign-in, Firestore stores records, and Cloud Storage holds saved images where enabled. The live text workflow uses OpenAI web research. Image context uses Gemini and Tavily, OCR uses Cloud Vision, and URL screening uses Google Web Risk.

Earlier prototype documentation is available in the [archive](docs/archive/prototype-overview.md).
