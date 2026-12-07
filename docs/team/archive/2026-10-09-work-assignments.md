# UIABO work assignments

**Deadline for all three jobs: 9 October 2026.**

Each person or pair can organise their own work and divide tasks as they prefer. The objective is to deliver a working feature connected to the app, with testing and enough setup instructions for another teammate to use it.

## Donovan — Input/output optimisation and OCR

### Job description

Improve how users submit content and understand the results. Make the text-checking process clearer, more reliable and easier for elderly users to follow.

Complete the OCR workflow so a user can select an image, extract its text, correct any mistakes and send the reviewed text for fact-checking. Text checking and a local OCR implementation already exist; this work builds on them.

### Completion checklist

- [ ] **Clear input:** Users can enter and edit text, understand input errors and see which claim was checked. Important details such as names, dates and amounts retain their meaning.
- [ ] **Understandable results:** Show the verdict, risk score, short explanation and sources clearly. Distinguish an unresolved claim from a false claim, an opinion and a technical failure.
- [ ] **Reliable checking:** Handle loading, slow responses, failed requests and retries without losing the user's input or charging twice. Measure any performance improvements.
- [ ] **Complete OCR journey:** Users can select an image, extract its words, review/edit them and submit the corrected text for fact-checking.
- [ ] **Correct access and saving:** OCR is restricted to Premium users. Extraction does not use an allowance; a completed fact-check uses one check and appears in the user's history.
- [ ] **Tested and usable by teammates:** Check different text inputs and image qualities, including failures. Provide the OCR code and setup instructions needed to run the feature on the agreed environment.

### What achieving the objective looks like

A Premium user can upload a screenshot, correct the extracted words, check the message and reopen a clear result with its score and evidence. They understand that the result checks the words, not whether the image itself is authentic.

## Yi Da and Nathan — Account management and backend portal

### Job description

Complete the app's account-management functions and build the web portal used by **System Administrators and Data Engineers** to manage and monitor UIABO. This includes the portal screens and the APIs/Firebase connections needed to make their actions work.

Registration, login, email verification, password reset, profile updates, saved results and allowances already have implementations. The administrator and data engineer pages in `C:\Dev\app` are visual prototypes that still need working functionality and real data. Divide the account and portal work between yourselves.

### Completion checklist

- [ ] **Working account journey:** Registration, email verification, login, logout, password reset and profile updates work through the app, with clear error messages.
- [ ] **Account deletion:** Users can delete their account with confirmation, and their associated data is handled consistently. Deleted accounts cannot continue submitting checks.
- [ ] **Portal access:** System Administrators and Data Engineers can log in, manage their profile, reset their password and log out. Each role sees only the pages and actions it is authorised to use.
- [ ] **Administrator portal:** Administrators can search for users, view account details, suspend or restore access, and review submitted user feedback.
- [ ] **Data engineer portal:** Data Engineers can view reported incorrect results, inspect the associated assessment and evidence, and record the review status or outcome.
- [ ] **Pipeline monitoring:** Show real analysis activity, processing times and failures so Data Engineers can identify problems. Clearly distinguish analysis requests from data-ingestion runs if both are monitored.
- [ ] **Correct account permissions and allowances:** Keep user results private, Premium access protected and remaining checks accurate. Ordinary users cannot promote themselves or access operational functions.
- [ ] **Connected portal:** Portal actions read and update the actual backend/Firebase records. Coordinate report and feedback submission with the app work so the portal can receive real submissions.
- [ ] **Tested and reproducible:** Test both operational roles, account changes and denied access. Another teammate can run the portal and demonstrate its workflows using the supplied setup instructions.

### What achieving the objective looks like

A user can manage their account and use the features their plan allows. An administrator can log into the portal, find a user, suspend or restore their access, and review feedback. A Data Engineer can open a reported result, inspect its evidence, update its review status and identify pipeline failures. These actions work with real records and enforce the correct permissions.

**Premium scope to confirm:** Manually granting Premium access does not implement subscriptions. If upgrade, renewal, cancellation and expiry are included in this assignment, they also need a working, tested subscription flow. Otherwise, record them as remaining work.

## Matthew and Sean — Deepfake detection

### Job description

Build the Premium image-detection feature by selecting and integrating a suitable model or service. Users should be able to submit a still image and receive a clear assessment of the AI-generation or manipulation indicators the detector actually supports.

The app currently has a placeholder for this feature. This assignment includes making the detector work through the app and backend, not only running it separately. Audio is excluded.

### Completion checklist

- [ ] **Suitable detector:** Select a model or service that runs on the agreed setup. Document whether it detects AI-generated images, face manipulation or other supported editing.
- [ ] **Complete image journey:** A Premium user can select and preview an image, submit it and receive a real detector result in the app.
- [ ] **Clear result:** Show an appropriately labelled detector score, explanation and limitations. Keep this separate from the text misinformation risk score; do not present an uncalibrated score as a guaranteed probability.
- [ ] **Honest handling of difficult inputs:** Unsupported images, poor-quality inputs and service failures produce clear outcomes rather than invented scores or automatic claims that an image is authentic.
- [ ] **App and backend integration:** Connect the detector to the app's permissions, allowances, saved results and history. Coordinate account access with Yi Da/Nathan and result presentation with Donovan.
- [ ] **Meaningful testing:** Test genuine and supported generated/manipulated images, including compressed or resized examples. Record false detections, missed detections, failures and processing time.
- [ ] **Reproducible setup:** Provide the code, model/service configuration instructions, test results and known limitations so another teammate can run the feature.

### What achieving the objective looks like

A Premium user can submit an image, understand what the detector found and reopen the result from history. The explanation stays within the detector's capabilities and makes uncertainty clear. A successful model call alone is not the completed feature.

**Coordinate image processing:** Reuse the image-selection interface where useful, but check the detector's preprocessing requirements before reusing OCR's image conversion. Changes to an image can affect detection results.

## Shared definition of complete

- [ ] The work is integrated into the shared app and backend.
- [ ] Another teammate has successfully tried the feature.
- [ ] Normal use, access restrictions and relevant failure cases have been tested.
- [ ] Code and setup instructions are available to the team, with credentials kept out of Git.
- [ ] Any unfinished items or limitations are clearly recorded.

## Following week

Image and caption analysis is planned for **12–16 October**. Confirm whether that includes checking the image's claimed date, location or event, as describing an image and verifying its context are different tasks.

Before declaring project coding complete, check any remaining requirements—such as subscriptions, the app's report/feedback submission forms and webpage content checking—and assign anything still unfinished. The administrator and data engineer portals are included in Yi Da and Nathan's assignment above.
