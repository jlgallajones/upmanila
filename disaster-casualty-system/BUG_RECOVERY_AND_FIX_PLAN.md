# SCRIBER Bug Recovery And Fix Plan

## 1. Purpose

This document is the practical maintenance guide for recurring SCRIBER defects. It complements `BUGS_AND_SOLUTIONS.md`:

- `BUGS_AND_SOLUTIONS.md` records what was reported and what was implemented.
- This document explains what to check if the same behavior returns, which source files normally own the behavior, what kind of change is appropriate, and how to verify the repair.

The first responsibility is to identify whether the defect is in the mobile client, web client, API, database/migration, storage, or deployment configuration. Do not repair a display symptom by changing database records until the source of the incorrect value is known.

## 2. Standard Recovery Procedure

1. Record the role, account, device/browser, screen, incident, victim code, record ID, date/time, deployed frontend version, and API version.
2. Reproduce the smallest possible workflow and capture the exact error message or network response.
3. Compare the value at four points: user input, API request payload, database/API response, and rendered UI.
4. Check role scope and incident scope before changing shared serializers or queries.
5. Identify the source-of-truth file from the matrix in this document.
6. Apply the smallest fix that corrects the source of truth. Keep role-specific workflows separate.
7. Run the focused test, then run the full verification script.
8. Verify the affected role and every role that shares the changed endpoint, formatter, component, or policy.
9. Record the result, evidence, deployment requirement, and any remaining limitation in `BUGS_AND_SOLUTIONS.md`.

## 3. Defect Recovery Matrix

### A. Offline queue, duplicate victim code, and delayed synchronization

**Expected behavior:** An offline submission remains on the device until it synchronizes successfully. A duplicate code must not permanently block the queue or create a second record.

**Check first:** `mobile/src/offline/casualtyQueue.ts`, the queue item payload, `person.idNumber`, the `Victim code:` note, and the API response from `POST /api/casualties`.

**Primary files:**

- `mobile/src/offline/casualtyQueue.ts` - queue status, retry, duplicate-code recovery, attachments.
- `mobile/src/api/casualties.ts` - casualty requests and next-sequence lookup.
- `mobile/src/app/(tabs)/records.tsx` - `Sync now`, `Sync all queued`, and queue feedback.
- `mobile/src/app/(tabs)/add-casualty.tsx` - automatic Field Responder code generation.
- `api/src/controllers/casualty.controller.ts` - duplicate ID validation and sequence lookup.
- `api/src/routes/casualty.routes.ts` - casualty routes.

**Correct fix:** Preserve the Field Responder prefix and assign the next available numeric suffix, update both the payload ID and the stored victim-code note, then retry. Do not ask the user to edit a code that the workflow intentionally locks. Keep the item in the queue if connectivity or recovery lookup fails.

**Test:** Submit offline with a code that already exists, reconnect, run `Sync now`, restart the app to trigger background sync, and confirm one new record is created with the corrected code and no duplicate record.

**Deployment:** Backend and mobile/PWA must both be deployed when the sequence endpoint or queue logic changes.

### B. Offline drafts reopening old values

**Expected behavior:** Resuming or saving a draft must not leave the old draft in the New Victim form.

**Check first:** `mobile/src/offline/formDrafts.ts`, `mobile/src/app/(tabs)/add-casualty.tsx`, route parameters such as `editId`, `draftId`, and reset functions.

**Correct fix:** Clear the draft/edit parameters and rebuild a fresh create form after save, exit, or successful submission. Do not clear a draft before its save result is known.

**Test:** Resume a draft, save it, exit it, open Add Victim, and confirm every field is blank or set to the correct new-record default.

### C. Victim record cards show stale, missing, or `Unavailable` data

**Expected behavior:** If a user entered a value, the mobile and web record views show that value. `Unavailable` is used only when the source field is genuinely empty.

**Check first:** API response, latest related assessment/transport/treatment/facility row, then the mobile and web record mappers.

**Primary files:**

- `api/src/controllers/casualty.controller.ts` - record joins and latest related rows.
- `mobile/src/api/casualties.ts` - response types.
- `mobile/src/screens/casualties/CasualtyDetailScreen.tsx` - detailed record rendering.
- `mobile/src/app/(tabs)/records.tsx` - list-card rendering.
- `mobile/src/utils/triageDisplay.ts` - triage labels and badges.
- `website/app.js` - web record cards, detail windows, and field fallbacks.

**Correct fix:** Map the exact saved field and use deterministic latest-row selection. Do not infer a transport value from a triage value or replace a saved role-specific field with a generic fallback.

**Test:** Create one record per role, fill optional and required fields, edit it, reload mobile and web, and compare every card value against the API response.

### D. Triage badge or assessment result is wrong

**Expected behavior:** The record badge reflects the responder's recorded result. Analytics may separately display the correct calculated result and under/over-triage relationship.

**Check first:** `triage_system`, `triage_category`, `responder_category`, `calculated_category`, and `assessment_answers.finalTriage`.

**Primary files:**

- `mobile/src/utils/triageDisplay.ts` - display normalization.
- `mobile/src/app/(tabs)/add-casualty.tsx` - role defaults and assessment submission.
- `api/src/services/triage/` - calculation and mode rules.
- `api/src/services/analytics/incident-analytics.ts` - analytics normalization.
- `website/app.js` - web badge, chart labels, and chart colors.

**Correct fix:** Keep recorded and calculated values distinct. For HCFD, read the saved final result from the assessment answers when the generic category is `unknown`. Do not hard-code HCFD to ESI; support ESI, NATO, MASS, METTS, ED Triage, and Other.

**Test:** Submit green/minor, red/immediate, HCFD ESI, METTS, and another HCFD system. Confirm the list card, detail view, filters, and analytics all use the intended value.

### E. Edit succeeds but cards or navigation remain stale

**Expected behavior:** After saving, the detail view shows the saved values and Back returns to the correct list/detail screen without reopening the old pre-edit layer.

**Primary files:**

- `mobile/src/app/(tabs)/add-casualty.tsx` - edit save and route parameters.
- `mobile/src/screens/casualties/CasualtyDetailScreen.tsx` - reload-on-focus and back behavior.
- `mobile/src/app/(tabs)/records.tsx` - list refresh.
- `website/app.js` - web edit modal and record refresh.

**Correct fix:** Use one navigation return path, reload the record on focus, and invalidate or reload the list after update. Do not push a second detail route on top of the existing detail route.

**Test:** Edit from the list and from the detail view, save, press Back once and twice, and confirm there is no stale record and no `GO_BACK` warning.

### F. Attachments cannot be viewed or expanded

**Expected behavior:** Users can add multiple photos, see existing photos from the record, and open an image in a larger preview.

**Primary files:**

- `mobile/src/screens/casualties/CasualtyDetailScreen.tsx` - thumbnails and preview modal.
- `mobile/src/app/(tabs)/add-casualty.tsx` - current attachment selection.
- `mobile/src/api/attachments.ts` - attachment retrieval/upload.
- `api/src/controllers/attachment.controller.ts` and attachment routes.
- `website/app.js` - web attachment rendering, if the issue is on web.

**Correct fix:** Separate current local attachments from previously saved attachments, load the saved attachment metadata, and make each thumbnail pressable. Preserve authorization and do not expose storage paths directly.

**Test:** Add two photos, submit, reopen the record, click each image, edit the record, add another photo, and confirm all prior and new photos are visible.

### G. Notifications do not open the related victim record

**Expected behavior:** Submitted, approved, and rejected victim notifications open the corresponding victim record.

**Primary files:** `mobile/src/app/(tabs)/notifications.tsx`, `mobile/src/api/notifications.ts`, `api/src/controllers/notification.controller.ts`, and notification routes.

**Correct fix:** Confirm `related_entity_type` is handled as `victim` or `casualty`, and navigate using the valid `related_entity_id`. Check access scope before navigation.

**Test:** Generate submitted, approved, and rejected notifications for each mobile role and open each one from the notification list.

### H. Incident Analytics is wrong, stale, or resets scroll position

**Expected behavior:** Analytics remains scoped to the selected incident, includes saved custom timeline events, and automatic refresh does not reset the user's scroll position.

**Primary files:**

- `api/src/services/analytics/incident-analytics.ts` and `api/src/services/analytics/mortality.ts`.
- `api/src/controllers/incident-operations.controller.ts`.
- `website/app.js` - selected incident, refresh, charts, timeline, and custom event UI.
- `website/styles.css` - chart and panel layout.

**Correct fix:** Preserve selected incident ID and the scroll container position across refresh. Merge custom timeline events into the incident timeline after a successful save. Filter empty chart series and use correct recorded-versus-calculated triage colors.

**Test:** Select a non-default incident, add a custom event, save, wait through refresh, scroll the timeline, and confirm the event remains visible and the scroll position is preserved.

### I. Incident Management modal or button layout defects

**Expected behavior:** Buttons remain in the requested order, each opens the intended window, cards do not contain stray blank controls, and the modal is usable at desktop and phone widths.

**Primary files:** `website/app.js` for incident-management markup and handlers, and `website/styles.css` for grid, modal, border, and responsive behavior.

**Correct fix:** Change the shared button configuration/order and shared CSS rather than patching individual screenshots. Keep action cards separate from summary cards.

**Test:** Check Edit Incident, Incident Control, Response Timeline, SitRep & Close Incident, all summary buttons, and both light/dark modes at desktop, tablet, and phone widths.

### J. Role scope leaks or missing scope data

**Expected behavior:** Admins see only their incidents, records, facilities, and users. Super Admin sees cross-admin data where permitted. Acting IC and Responsible Officer see only their restricted workspaces.

**Primary files:**

- `api/src/middleware/auth.ts` - role and scope context.
- `api/src/controllers/incident.controller.ts`.
- `api/src/controllers/casualty.controller.ts`.
- `api/src/controllers/healthcare-facility.controller.ts`.
- `api/src/controllers/incident-acting-ic.controller.ts`.
- `api/src/controllers/incident-operations.controller.ts`.
- `website/app.js` - filters and navigation only; never rely on client filtering for security.

**Correct fix:** Enforce scope in the API query and authorization guard first, then apply the same scope to client filters. Check ownership, assigned admin, incident ID, and active account status.

**Test:** Use two admins with separate incidents/facilities/users. Verify Admin A cannot see Admin B data, while Super Admin can see both where authorized.

### K. Backup, restore, and reset behavior

**Expected behavior:** Admin backup/reset is incident-scoped. Super Admin backup/reset is admin-scoped and may contain separate incident files. Accounts remain intact. Only closed incidents are eligible.

**Primary files:** `api/src/controllers/auth.controller.ts`, auth routes, backup/reset SQL migrations under `api/sql/`, and the account-profile/data-management section in `website/app.js`.

**Correct fix:** Keep backup selection and reset selection independent. Validate scope and closed status on the API, preserve accounts, name files using the documented convention, and require an empty matching operational scope before restore.

**Test:** Back up a closed incident, reset it, confirm the account remains, restore it, and confirm the incident, records, attachments, and analytics return. Repeat with a Super Admin admin-scope backup containing multiple closed incidents.

### L. Authentication, sessions, and password reset

**Expected behavior:** Wrong password, missing user, expired session, and invalid reset link show distinct messages. Reset links open the deployed frontend route.

**Primary files:**

- `api/src/controllers/auth.controller.ts` and `api/src/routes/auth.routes.ts`.
- `api/src/middleware/auth.ts`.
- `website/app.js`, `website/index.html`, and `website/config.js`.
- `mobile/src/auth/session.ts` and mobile login/reset routes.
- `netlify.toml` for SPA redirects and deployed reset routes.

**Correct fix:** Check that the reset email redirect points to the deployed site, the route exists, and Netlify serves the SPA route. Do not solve a reset-link problem by changing password validation.

**Test:** Request reset, open the email link in a new browser session, set a new password, and sign in. Test invalid user, wrong password, and expired token separately.

### M. UI theme, dark mode, mobile responsiveness, and sidebar

**Expected behavior:** Text, borders, icons, cards, headers, modals, navbars, and inputs remain readable and aligned in both themes and at phone/tablet/desktop widths.

**Primary files:**

- `website/styles.css` and `website/app.js` for web theme and sidebar behavior.
- `mobile/src/styles/` or shared mobile style definitions.
- `mobile/src/app/(tabs)/_layout.tsx` for the shared mobile navbar.
- `mobile/src/components/` for shared controls.
- `website/assets/` and `mobile/src/assets/` for branding.

**Correct fix:** Change shared tokens and shared components, not one screenshot-specific element. Preserve rounded corners, focus outlines, touch targets, and readable contrast. Validate dark-mode surfaces separately from light-mode surfaces.

**Test:** Test login, dashboard, records, add victim, profile, notifications, incident management, and modals in both themes at 375px, tablet, and desktop widths.

### N. Data persistence and duplicate imports

**Expected behavior:** Re-uploading the same healthcare-facility CSV or manually encoding an identical facility gives a clear duplicate result without creating another row.

**Primary files:** `api/src/controllers/healthcare-facility.controller.ts`, facility routes, `api/sql/` uniqueness migrations, and `website/app.js` upload/manual-entry handlers.

**Correct fix:** Preserve the database unique constraint, validate rows before import, show created/skipped/failed results, and scope facilities to the assigned admin.

**Test:** Import the same file twice under one admin and once under another admin. Verify the expected uniqueness and scope behavior.

## 4. Step-by-Step Repair Runbook

Use the procedure below for the matching bug family. The individual entries later in this document are an index into these procedures; they are not intended to replace the actual repair steps.

### Procedure A - Offline queue, duplicate victim code, or slow synchronization

1. Reproduce the issue with one test account and record the role, incident, victim code, device, and API version.
2. Turn on network logging and inspect the queue item in `mobile/src/offline/casualtyQueue.ts`.
3. Confirm whether the item is `queued`, `syncing`, `failed`, or `synced`; do not delete a failed item before preserving the error response.
4. Compare the queued victim code with the payload sent by `mobile/src/api/casualties.ts` and the duplicate response from `api/src/controllers/casualty.controller.ts`.
5. Correct the source logic: preserve the role prefix, request the next available numeric suffix, update the payload and display note, and retry without creating a second record.
6. Test one duplicate-code case, one normal offline case, app restart, `Sync now`, and `Sync all queued`.
7. Run mobile typecheck and API typecheck/build. Deploy the backend and mobile/PWA when both sides changed.
8. Verify the record appears once in mobile and web records and append the result to `BUGS_AND_SOLUTIONS.md`.

### Procedure B - Draft or edit values remain in Add Victim

1. Resume the smallest affected draft or edit record and capture its route parameters.
2. Inspect `draftId`, `editId`, form state, and reset functions in `mobile/src/app/(tabs)/add-casualty.tsx` and `mobile/src/offline/formDrafts.ts`.
3. Save or exit the draft and check whether the navigation path still carries the old identifier.
4. Clear edit/draft state only after the save result is successful; rebuild a fresh create-form state with role defaults.
5. Test resume, save, exit, cancel, successful submission, and app restart.
6. Confirm the next Add Victim screen has no values from the previous record and that the saved draft still exists where expected.
7. Run mobile typecheck and deploy the mobile/PWA build.

### Procedure C - Mobile or web record cards show missing, stale, or `Unavailable` values

1. Create or edit one test record and list every field entered by the user.
2. Inspect the API response first, including the latest related triage, transport, treatment, facility, attachment, and verification rows.
3. If the API value is missing, fix the controller query, serializer, join, or latest-row selection in the API before touching the UI.
4. If the API value is correct, fix the record mapper in `mobile/src/app/(tabs)/records.tsx`, `mobile/src/screens/casualties/CasualtyDetailScreen.tsx`, or `website/app.js`.
5. Use `Unavailable` only when the source field is actually null or empty. Do not replace a saved role-specific value with a generic fallback.
6. Test the same record in the mobile list, mobile detail, web list, web detail, after edit, and after refresh.
7. Run API tests, mobile typecheck, and web syntax checks. Deploy the component that changed.

### Procedure D - Triage result, badge, chart, or color is incorrect

1. Record the triage system, stage, entered answers, responder result, calculated result, and expected display result.
2. Inspect `responder_category`, `calculated_category`, `triage_category`, and `assessment_answers.finalTriage` in the API response.
3. Keep the user-recorded result separate from the calculated correct result. The records badge should use the recorded result; accuracy analytics may use both.
4. For HCFD, read the saved final answer for ESI, NATO, MASS, METTS, ED Triage, and Other instead of hard-coding ESI or displaying `Unknown`.
5. Update the shared normalization or calculator in `api/src/services/triage/`, `mobile/src/utils/triageDisplay.ts`, or `website/app.js`.
6. Test Field Responder, AMP, MID, and HCFD with at least one green/minor, red/immediate, and HCFD-specific result.
7. Run `npm.cmd run test:triage`, `npm.cmd run test:analytics`, mobile typecheck, and web syntax checks.

### Procedure E - Edit saves but cards or Back navigation are stale

1. Edit a record from the list and record the route stack before saving.
2. Verify the update API response contains the new values.
3. Reload the saved record from its ID instead of reusing the pre-edit object.
4. Replace the edit route or use one back-navigation path; do not push a second copy of the detail screen.
5. Invalidate or reload the records list after a successful save.
6. Test save from list, save from detail, Back once, Back twice, and reopening the record from a notification.
7. Confirm there is no stale pre-edit record and no `GO_BACK` warning. Deploy mobile/PWA and web if both clients share the behavior.

### Procedure F - Photos cannot be viewed, expanded, or retained

1. Add two test photos and note whether each is local, queued, uploaded, or saved.
2. Inspect attachment metadata and authorization in the API response; do not expose raw storage paths.
3. Separate current local attachments from previously saved attachments in the Add Victim form.
4. Load saved attachment metadata in the record detail screen and make every thumbnail pressable.
5. Open the selected image in a larger preview and provide a clear close/back action.
6. Test before submission, after online submission, after offline synchronization, after editing, and after adding a third photo.
7. Run mobile typecheck and attachment/API checks, then deploy the mobile/PWA build.

### Procedure G - Notification does not open the victim record

1. Generate one submitted, approved, and rejected notification using a test record.
2. Inspect the notification payload for `related_entity_type` and `related_entity_id`.
3. Confirm the mobile notification handler maps both `victim` and `casualty` types to a valid record route.
4. Check role and incident scope before navigating to the record.
5. Open all three notifications and confirm the correct victim record appears.
6. Test an inaccessible or deleted record and confirm a clear error instead of a broken route.
7. Deploy the backend if notification payloads changed and mobile/PWA if navigation changed.

### Procedure H - Analytics, custom timeline, refresh, or chart display is wrong

1. Select a known incident and record its ID before opening analytics.
2. Compare the API analytics payload with the displayed cards, charts, and timeline.
3. For a custom event, save it, reload the analytics data in the same window, and confirm it appears without closing the modal.
4. Preserve the selected incident and the scroll container position when refreshing; do not scroll the page to the top automatically.
5. Remove empty chart series before rendering and use distinct shades when multiple under/over-triage slices share the same base color.
6. Test incident switching, refresh, custom event add/edit/remove, line charts, pie charts, and report generation.
7. Run analytics tests, deploy the backend for formula/query changes, and deploy the web build for rendering/state changes.

### Procedure I - Incident Management modal or button layout is wrong

1. Identify the affected button and confirm the intended order and label.
2. Find the shared incident-management button configuration in `website/app.js`.
3. Find the shared card, modal, border, and responsive rules in `website/styles.css`.
4. Change the shared configuration or class once; do not patch a single screenshot or incident card inline.
5. Confirm the button opens the correct window and that blank footer controls are removed or hidden.
6. Test light mode, dark mode, desktop, tablet, and phone widths.
7. Run web syntax checks and deploy the web frontend.

### Procedure J - Role scope, incident scope, or assigned data is wrong

1. Reproduce with two administrators and two separate data sets.
2. Inspect the bearer token profile, role, assigned admin, incident ownership, and active status.
3. Fix authorization and scope in the API middleware/controller query first; client-side hiding is not security.
4. Apply the same scope to facilities, incidents, records, accounts, backups, analytics, and notifications.
5. Test Admin A, Admin B, Super Admin, Acting IC, Responsible Officer, and each mobile role where relevant.
6. Confirm unauthorized API calls fail and authorized UI filters show only the permitted data.
7. Run API typecheck/build and endpoint tests, apply migrations if required, then deploy the backend before frontend testing.

### Procedure K - Backup, restore, or reset is incorrect

1. Confirm whether the operation is Admin incident scope or Super Admin admin scope.
2. Verify that the backup and reset selectors are separate and contain closed incidents or eligible admins only.
3. Download the backup and preserve the file before resetting anything.
4. Reset only the selected operational scope; accounts and login access must remain.
5. Restore the matching backup into an empty matching operational scope and inspect the API response.
6. Confirm incidents, victim records, attachments, analytics, and reports return, while accounts remain unchanged.
7. Test one incident, multiple incidents, and Super Admin multi-incident admin scope. Deploy backend changes and any web UI changes separately.

### Procedure L - Authentication, session, or password reset fails

1. Identify whether the failure is missing user, wrong password, expired session, invalid token, or broken deployed reset route.
2. Inspect the API response and the browser address bar; do not treat all authentication failures as wrong password.
3. Confirm `website/config.js`, the deployed frontend URL, API URL, Netlify SPA redirect, and reset-password route agree.
4. Fix the owning source: auth controller/middleware for API behavior, `website/app.js` for messages, or `netlify.toml` for route delivery.
5. Test missing user, wrong password, valid login, session timeout, reset email, expired token, and new password login separately.
6. Deploy backend for auth API changes and web/mobile for client or route changes. Test in a fresh browser session.

### Procedure M - Theme, typography, responsive layout, sidebar, or navbar defect

1. Capture the affected screen in light mode, dark mode, phone width, tablet width, and desktop width.
2. Identify whether the defect is a shared token, shared component, breakpoint, icon wrapper, or one screen-specific rule.
3. Update shared styles in `website/styles.css` or the relevant mobile shared component/style file.
4. Preserve focus outlines, touch targets, rounded corners, text contrast, and safe-area spacing.
5. Test login, dashboard, records, Add Victim, profile, notifications, Incident Management, and modal windows.
6. Confirm long names wrap or truncate without overlapping controls and that minimized sidebars keep profile, theme, and logout aligned.
7. Run web syntax checks or mobile typecheck/export, then deploy the affected client.

### Procedure N - Data persistence, imports, or duplicate reference records

1. Preserve the import file and the exact row number that failed.
2. Compare the incoming row with the database uniqueness rule and the current admin scope.
3. Validate rows before writing and return created, skipped, and failed counts with a reason for every failed row.
4. Keep the database unique constraint; do not remove it to hide duplicate data.
5. Test the same file twice under one admin and once under another admin, plus manual duplicate entry.
6. Confirm the UI shows the correction/download option and that a duplicate does not create a second facility or account.
7. Run API typecheck/build and the relevant import tests, apply migrations before deployment, and record the import evidence.

## 5. File Ownership Guide

| Area | Main source files | Deploy after change |
|---|---|---|
| API authorization, validation, joins | `api/src/middleware/`, `api/src/controllers/`, `api/src/routes/` | Backend |
| Triage calculations | `api/src/services/triage/`, `mobile/src/app/(tabs)/add-casualty.tsx` | Backend and mobile if both changed |
| Incident analytics | `api/src/services/analytics/`, `website/app.js` | Backend and web |
| Mobile offline queue | `mobile/src/offline/casualtyQueue.ts`, `mobile/src/app/(tabs)/records.tsx` | Mobile/PWA |
| Mobile record detail | `mobile/src/screens/casualties/CasualtyDetailScreen.tsx` | Mobile/PWA |
| Web dashboard and modals | `website/app.js`, `website/styles.css` | Web |
| Database structure | `api/sql/*.sql` | Database migration, then backend if code depends on it |
| Authentication/reset | `api/src/controllers/auth.controller.ts`, `website/config.js`, `netlify.toml` | Backend and/or web |
| Branding/assets | `website/assets/`, `mobile/src/assets/` | Web and/or mobile |

Do not edit `dist/`, exported web bundles, or `mobile/dist.zip` as the primary fix. Update source files, run the build/export, and deploy the generated output.

## 6. Required Verification Commands

Run from `disaster-casualty-system`:

```powershell
cd api
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:analytics
npm.cmd run test:triage

cd ..\mobile
npx.cmd tsc --noEmit
npm.cmd run build:web

cd ..\website
node --check app.js
node --check config.js
```

For the complete repository check:

```powershell
cd ..
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tools\run-verification.ps1
```

Keep the generated verification log and JSON summary as evidence. If a check is intentionally unavailable in the current environment, record that limitation rather than marking it passed.

## 7. Release Checklist

- Confirm the API and frontend use compatible revisions.
- Apply any required SQL migration before starting the backend.
- Confirm production API URL and frontend environment variables.
- Deploy backend changes before testing API-dependent mobile behavior.
- Deploy the web frontend for web-only changes.
- Build and deploy the mobile/PWA frontend for mobile source changes.
- Open a fresh session and clear stale cached assets only when testing deployment, not as the permanent user fix.
- Test one representative workflow for every affected role.
- Add the final defect, solution, test evidence, and deployment note to `BUGS_AND_SOLUTIONS.md`.

## 8. Current Offline Duplicate-Code Case

The current Field Responder failure is specifically handled as follows:

1. The queued record remains local; it is not deleted.
2. The sync detects that the generated code already exists.
3. The API sequence lookup finds the next available code for the same user prefix.
4. The queue updates the code and its `Victim code:` note.
5. The queue retries the submission.
6. On success, the failed queue card disappears and the record appears in normal Records and web views.

If it still fails after deployment, capture the queue item status, the exact API response, the current API version, and whether the deployed mobile build contains the updated queue file. Do not manually delete the queue item or create a second victim record before that evidence is captured.

## 9. Complete Coverage Of `BUGS_AND_SOLUTIONS.md`

The following index covers every numbered entry currently recorded in `BUGS_AND_SOLUTIONS.md`: entries 1 through 164 plus the lettered subentries, 168 sections in total. For each issue, use the matching section in that file as the canonical observed problem, implemented solution, and acceptance guidance. The file group below each range identifies the first source area to inspect and change if the defect returns.

| Bug entries | First files to inspect or change |
|---|---|
| 1-8B | `website/app.js`; `api/src/services/analytics/`; `api/src/controllers/casualty.controller.ts`; `mobile/src/app/(tabs)/add-casualty.tsx` |
| 9-20 | `website/app.js`; `website/styles.css`; `mobile/src/app/`; `mobile/src/offline/`; `api/src/controllers/auth.controller.ts` |
| 21-45 | `mobile/src/app/(tabs)/records.tsx`; `mobile/src/screens/casualties/CasualtyDetailScreen.tsx`; `api/src/controllers/casualty.controller.ts`; `website/app.js` |
| 46-77 | `website/app.js`; `website/styles.css`; `api/src/controllers/`; `docs/`; root documentation files |
| 78-98 | `mobile/src/app/(tabs)/add-casualty.tsx`; `mobile/src/utils/triageDisplay.ts`; `api/src/services/triage/`; `api/src/services/analytics/`; `website/app.js` |
| 99-115 | `website/styles.css`; `mobile/src/app/`; `mobile/src/offline/`; `api/src/controllers/incident-acting-ic.controller.ts`; triage services |
| 116-128 | `website/app.js`; `website/styles.css`; `api/src/controllers/incident-operations.controller.ts`; `api/src/services/analytics/` |
| 129-139 | `website/app.js`; `api/src/controllers/auth.controller.ts`; `api/src/controllers/incident-acting-ic.controller.ts`; `api/sql/` |
| 140-164 | `mobile/src/app/(tabs)/add-casualty.tsx`; `mobile/src/app/(tabs)/records.tsx`; `mobile/src/screens/casualties/CasualtyDetailScreen.tsx`; `api/src/controllers/casualty.controller.ts`; `website/app.js` |

### Entries 1-20

1. **SitRep Download And Filtering** - inspect SitRep generation, selected-incident state, export payloads, and filename handling in `website/app.js` and the report API.
2. **Rejected Casualty Record Resubmission** - inspect rejected-record edit permissions, update payloads, verification history, and mobile return-to-review behavior.
3. **Rejection Notifications** - inspect notification creation in `api/src/controllers/notification.controller.ts` and mobile navigation in `mobile/src/app/(tabs)/notifications.tsx`.
4. **Responder Add Casualty Form Improvements** - inspect role-specific form state and triage answer validation in `mobile/src/app/(tabs)/add-casualty.tsx`.
5. **HCFD Facility Selection Flow** - inspect facility scope and selection handlers in `api/src/controllers/healthcare-facility.controller.ts` and the mobile HCFD workflow.
6. **Victim Code And Transport Record Edits** - inspect `mobile/src/app/(tabs)/add-casualty.tsx`, casualty transport payloads, and record detail serializers.
7. **Mobile Console Errors** - inspect the failing route, auth state, null handling, and `mobile/src/screens/casualties/CasualtyDetailScreen.tsx`.
8. **Incident Analytics** - inspect `api/src/services/analytics/incident-analytics.ts` and `website/app.js` incident selection and chart mapping.
8A. **HCFD ED-Care Pie Chart Showing No Data** - inspect HCFD `assessment_answers.finalTriage` normalization in analytics.
8B. **METTS Final Triage Not Calculating** - inspect METTS calculators in `api/src/services/triage/` and mobile assessment answer mapping.
9. **Sidebar And Web Dashboard Responsiveness** - inspect `website/styles.css` responsive sidebar, modal, grid, and overflow rules.
10. **Realtime Dashboard Updates** - inspect subscriptions, refresh handlers, selected incident state, and Supabase publication behavior.
10A. **Logout Had No Confirmation** - inspect the shared logout handler and confirmation UI in `website/app.js`.
10B. **Mobile Forgot Password Was Not Connected** - inspect mobile auth routes, reset-link parsing, and `api/src/controllers/auth.controller.ts`.
11. **Search, Sorting, And Date Filters** - inspect controlled input state, filter query construction, and sort functions in the affected screen.
12. **Mobile Records Visibility By Role** - inspect API role guards and `mobile/src/app/(tabs)/records.tsx` filters.
13. **SAR Photo Capture And Attachments** - inspect attachment selection, queue serialization, upload authorization, and detail thumbnails.
14. **Profile, Password, Delete, And Reset Controls** - inspect profile handlers, auth updates, reset scope, and destructive-action confirmation.
15. **Bulk Upload** - inspect CSV parsing, row validation, import controller responses, and client result rendering.
16. **Audit Logs** - inspect action-log creation, actor metadata, event names, and role-scoped log queries.
17. **UI Message Standardization** - inspect shared user-facing labels and do not alter API/database identifiers.
18. **Data Export And Backup** - inspect export endpoints, backup serialization, file naming, and restore validation.
19. **Mobile Offline And Retry Behavior** - inspect `mobile/src/offline/casualtyQueue.ts`, retry status transitions, and attachment retry handling.
20. **Responders/Documenters Export Bug** - inspect role filters in report/export queries and the selected incident scope.

### Entries 21-45

21. **Offline Add Casualty Incident Selection** - inspect cached incident assignment and the queue item `incidentId`.
22. **Incident Analytics Table Layout And Timeline Sorting** - inspect analytics table ordering, timestamp normalization, and responsive layout.
23. **Role-Specific Casualty Detail Parity** - inspect role-specific sections in the API serializer and `CasualtyDetailScreen.tsx`.
24. **Scoped Duplicate Victim Code Validation** - inspect duplicate validation in `api/src/controllers/casualty.controller.ts` and the role-specific client validator.
25. **Add Casualty Back And Previous Navigation** - inspect router parameters, draft state, and navigation stack handling.
26. **Victim Code Sticky Header Context** - inspect the mobile detail header and scroll container styles.
27. **Backend Role Privacy Enforcement Risk** - inspect `api/src/middleware/auth.ts` and every affected controller query; client filtering is not sufficient.
28. **SAR Receiving Facility Reference List** - inspect facility query scope and receiving-facility select mapping.
29. **HCFD And Clinical Record Filters** - inspect HCFD clinical field filters and assessment answer normalization.
30. **Treatment History 404** - inspect treatment-history route registration, controller ID usage, and the mobile request path.
31. **Missing Latest Triage And Transport Summaries** - inspect latest-row joins and deterministic ordering in `casualty.controller.ts`.
32. **Assessment Answers Not Displaying** - inspect JSON payload mapping and the detail-screen field formatter.
33. **HTTP 304 Misread As Fetch Failure** - inspect the web request wrapper and response-status handling in `website/app.js`.
34. **Successful Submission Notification Click-Through** - inspect notification entity IDs and mobile route handling.
35. **First-Time Offline Add Casualty Blocked By Missing Incident List** - inspect cached incident fallback and queue incident assignment.
36. **Offline Sync Reported False Duplicate Record** - inspect idempotency checks, `client_record_id`, and queue removal after successful creation.
37. **Healthcare Facilities Could Not Be Edited** - inspect facility update route, permission guard, and web form state.
38. **Evacuation Center Section Removed From Dashboard** - inspect dashboard role configuration and the affected navigation section.
39. **Admin Incident History Did Not Launch Closed Incident Review** - inspect closed-incident route state and admin scope query.
40. **Responder Role Needed Separation Into FR And SAR** - inspect role constants, account creation, and role guards in API and mobile.
41. **New FR/SAR Account Creation Hit Old Backend Validation** - inspect account validation schemas and role normalization.
42. **Match Casing Needed Photo Clues Across All Roles** - inspect attachment retrieval and match-case UI data.
43. **Separated Role Records Needed Admin Match Casing** - inspect matching permissions and admin-scoped record query.
44. **Matched Case Link Was Not Visible From Record Details** - inspect case-link API response and detail-screen rendering.
45. **Matched Role Records Did Not Fill Their Role Sections** - inspect role-specific record joins and latest related data mapping.

### Entries 46-77

46. **Match Casing Selection Needed Clearer Role Guardrails** - inspect required-role validation and matching UI messaging.
47. **Matched Cases Needed To Be Locked After Submission** - inspect case-link update/delete guards and completed-case UI.
48. **Match Casing Navigation Buttons Needed Better Placement** - inspect the web matching layout in `website/app.js` and `website/styles.css`.
49. **Progress Submission Documentation Needed** - inspect progress indicators, verification scripts, and documentation files.
50. **Action Logs Needed Broader Cross-Device Coverage** - inspect audit event insertion for web and mobile changes.
51. **Add Forms Needed Save Draft Support** - inspect draft payload serialization and resume/reset behavior.
52. **Admin Unit Scope Button Opened Wrong Menu** - inspect sidebar navigation configuration and route mapping.
53. **Incident Analytics Missing KPI And HCFD Tertiary Charts** - inspect analytics service calculations and web chart sections.
54. **Casualty Records Needed Explicit Admin Filters** - inspect API scope plus web/mobile filter controls.
55. **Incident Management And DMMP Call Down Needed Clearer Workflow** - inspect incident management card ordering and call-down summary composition.
56. **Responder Safety Needed To Become A Read-Only Summary** - inspect the shared incident-management modal and edit permissions.
57. **SitRep PDF Export Was Hard To Read** - inspect report HTML/CSS page breaks, typography, and chart dimensions.
58. **Admin Sidebar Became Too Long** - inspect navigation grouping, collapsible sections, and mobile/desktop overflow.
59. **SitRep Was Role-Scoped Instead Of Incident-Wide** - inspect report query scope and selected incident ID.
60. **SitRep Location Text And Analytics Snapshot Needed Fixes** - inspect report layout, location wrapping, and page-break rules.
61. **Bulk Upload Needed A Clear Success Popup** - inspect import result state and confirmation dialog.
62. **Bulk Upload Showed Generic Error Even When Rows Were Created** - inspect partial-success response handling.
63. **Bulk Account Import Returned 500 After Creating The Account** - inspect transaction/error handling and duplicate response behavior.
64. **Incomplete Bulk Unit Account Rows Were Still Created** - inspect row-level validation before insert.
65. **Incident History Needed Status Filtering** - inspect status query parameters and filter UI.
66. **Client Source Exposed Hardcoded Runtime Keys** - inspect `website/config.js`, environment loading, and secret boundaries.
67. **Deployed Mobile Login Called An API URL With An Encoded Quote** - inspect Expo environment variables and generated runtime config.
68. **Mobile Save Draft Had No Visible Confirmation** - inspect draft save feedback state.
69. **SAR Info Fields Appeared Before Patient Identification Choice** - inspect conditional rendering in Add Victim.
70. **Mobile Summary Cards Looked Equally Clickable** - inspect action affordance styles and card press handlers.
71. **Mobile Add Casualty And Records Needed Workflow Cleanup** - inspect shared tab layout, reset state, and Records navigation.
72. **Mobile UAT Refinements For Action Logs, Victim Codes, And Detail Labels** - inspect the affected display formatters and action-log payload.
73. **Mobile Refresh Data Needed Visible Sync Feedback** - inspect refresh state and queue sync feedback.
74. **Field Responder Triage Stage Needed A Simple Option Button** - inspect triage-stage control and default state.
75. **Records Triage Filters Needed Category Colors** - inspect `mobile/src/utils/triageDisplay.ts` and filter chip styles.
76. **Project Flowchart And DFD Documentation Needed For Submission** - inspect root documentation and Mermaid source files.
77. **System Architecture And Database Schema Mermaid Documentation Needed** - inspect Mermaid diagrams, page size, and rendered SVG/PDF output.

### Entries 78-98

78. **Edited Legacy Responder Still Asked For Responder Function** - inspect legacy-role normalization and edit form conditions.
79. **Profile Page Still Showed Responder Function Selection** - inspect profile form visibility by role.
80. **HCFD Dashboard Active Incidents Card Did Not Look Clickable** - inspect card action handler and visual affordance.
81. **HCFD Add Casualty Flow Needed Simpler Patient And Disposition Handling** - inspect HCFD form steps and allowed fields.
82. **Assisted Tertiary Triage Results Did Not Match Reference Flow** - inspect assisted assessment answers and calculator rules.
83. **HCFD Record Detail Did Not Allow Management And Disposition Editing** - inspect edit permissions and locked-step validation.
84. **HCFD Records ESI Filters Did Not Match Saved Triage Values** - inspect normalized display values and filter predicates.
85. **Mobile Record Detail Verification Badge Needed Admin Decision Wording** - inspect verification status formatter.
86. **Web Incident Timeline Needed First Facility Disaster Response Activation** - inspect timeline extraction and event ordering.
87. **Web Incident Management Summary Card Labels Had No Spacing** - inspect summary card markup and CSS gap rules.
88. **DMMP Staff Call-down Needed Responder Safety Status Integration** - inspect call-down and safety summary aggregation.
89. **Field Responder Triage Badge Showed Minimal Instead of Minor** - inspect category normalization in mobile and web.
90. **Field Responder Primary Triage Systems Were Hidden And Some Assisted Results Were Wrong** - inspect role system options and primary calculator.
91. **Secondary Triage Needed More Systems And Manual Fallbacks** - inspect secondary system registry and fallback assessment handling.
92. **Closed Incidents Still Allowed Incident Management Edits** - inspect close-status guards in API and web action controls.
93. **Match Casing Required HCFD Even When Only FR And AMP Should Be Mandatory** - inspect matching role requirements.
94. **FR Victim Codes Did Not Advance Per Incident And Offline Sync Needed Safe Correction** - inspect `add-casualty.tsx`, `casualtyQueue.ts`, and the API sequence endpoint.
95. **SitRep Needed Triage Comparison And Operational Charts** - inspect report metrics and chart builders.
96. **Empty Incident Analytics Charts Were Misleading** - inspect empty-series filtering and no-data labels.
97. **SitRep File Names And Download Actions Needed Standardization** - inspect report filename generation and final/draft action handlers.
98. **Admitted-To-Unit Choices Were Not Consistent Across Casualty Workflows** - inspect shared disposition choices and role-specific form mapping.

### Entries 99-119

99. **Theme Mode Needed Professional Colors And Device Synchronization** - inspect theme tokens, media-query initialization, and persisted mode state.
100. **Dark-Mode Login Fields Had Autofill, Icon, And Corner-Overlap Defects** - inspect login input wrappers, autofill CSS, icons, and border radius.
101. **Dashboard And Analytics Visual Hierarchy Needed Stronger Separation** - inspect shared cards, headings, borders, and chart containers.
102. **Minor Incident Documenter Needed A Dedicated Account Flow** - inspect role account creation, mobile navigation, and allowed fields.
103. **Triage Mode Needed To Be Configured Per Official Incident** - inspect incident schema, create/edit API, and mobile incident workflow selection.
104. **Scooter And Play And Run Were Duplicate Treatment Choices** - inspect treatment enum/options and migration compatibility.
105. **Field Responder Treatment Label Needed Load-And-Go Wording** - inspect treatment labels without changing stored compatibility values.
106. **Incident Ownership Needed A Temporary Acting IC Workflow** - inspect `incident-acting-ic.controller.ts`, delegation tables, and permissions.
107. **Acting IC Needed A Restricted Web Workspace And Mobile Notification** - inspect role guard, navigation permissions, and notification creation.
108. **Acting IC Workspace Needed Incident Analytics** - inspect restricted workspace routes and analytics authorization.
109. **Existing Casualty Attachments Needed To Be Viewable During Editing** - inspect attachment metadata loading and edit-screen thumbnails.
110. **Victim Submission Could Stop Without Visible Failure Feedback** - inspect submission state, timeout/error handling, and retry messaging.
111. **Offline Records Were Not Account-Scoped And Could Block Records Scrolling** - inspect queue owner association and Records list virtualization/scroll container.
112. **Victim Submission And Offline Synchronization Were Too Slow** - inspect request retries, queue batching, upload ordering, and loading states.
113. **STIEVE Special-Population Walking Result Was Green** - inspect special-population rule precedence in triage services.
114. **Offline Responder Safety Entries Could Be Repeated Or Overwritten** - inspect offline event merge and first-entry locking logic.
115. **SIEVE Rules Needed Correction In Field Responder Triage** - inspect SIEVE algorithm implementation and focused triage tests.
116. **Scene Clearance Needed The Legacy Summary And A New Ambulance Editor** - inspect scene-clearance modal composition and legacy summary preservation.
117. **Scene Clearance Ambulances Did Not Persist As Separate Saved Records** - inspect ambulance save endpoint, list refresh, and database rows.
118. **SitRep Used A Legacy Template And Did Not Include Current Ambulance Analytics** - inspect report template selection and ambulance analytics payload.
119. **SitRep Charts And Page Layout Needed Better Report Structure** - inspect report page breaks, pie/line chart rendering, and summary spacing.

### Entries 120-139

120. **Survivor Distribution Exposed Vague EMS And Facility Metrics** - inspect Utstein metric formulas and descriptive labels.
121. **ED Resources Exposed Vague Care And Admission Metrics** - inspect denominators, labels, and zero-data handling.
122. **Hospital Resource Facility Cards Had Poor Dark-Mode Contrast** - inspect modal theme variables and facility card surface/text colors.
123. **Morbidity And Mortality Summary Needed Utstein Labels And Mortality Output** - inspect mortality service formulas and HCFD outcome timestamps.
124. **Incident Management Search Input Reversed Typed Characters** - inspect controlled input event handling and filter state updates.
125. **Login Landing Used The Older UP Logo Asset** - inspect `website/assets/`, `mobile/src/assets/`, and logo references.
126. **User-Facing Casualty Terminology Needed To Be Replaced** - inspect visible UI strings only; preserve API/database identifiers.
127. **Action Logs Needed Incident And Mobile Record Edit Events** - inspect audit event creation in incident and casualty update controllers.
128. **Matched Cases Needed Editable Identified-Victim Names** - inspect case-name endpoint, authorization, and UI save handler.
129. **Incident Management Needed A Dedicated Incident Control Card** - inspect card configuration and acting-IC modal wiring.
130. **Incident Control Backup Selector Needed A More Intentional Layout** - inspect selector panel, labels, and save action styling.
131. **Incident Control User Dropdown Was Difficult To Scan** - inspect searchable picker rendering and selected-value state.
132. **Incident Control Modal Clipped The User Picker** - inspect modal height, overflow, portal layering, and responsive picker height.
133. **Incident Control Needed Responsible Officer Accounts** - inspect account creation/update/suspend endpoints and restricted navigation.
134. **Operational Backup And Reset Needed Incident-Level Scope** - inspect backup/reset payload scope and account preservation.
135. **Backup And Reset Needed Closed-Incident Protection** - inspect server-side status validation before backup/reset.
136. **Backup File Naming And Individual Restore** - inspect export naming, one-file-per-incident behavior, and restore matching.
137. **Backup And Reset Selections Needed To Be Independent** - inspect separate state variables and separate API request payloads.
138. **Backup And Reset Selectors Displayed Active Incidents** - inspect closed-only query and selector refresh after closing an incident.
139. **Mobile Users Could See Records From Closed Incidents** - inspect mobile visibility policy and reopen behavior; keep admin/super-admin access.

### Entries 140-164

140. **Incident Triage Mode Can Support Assisted And Unassisted Workflows** - inspect Assisted, Unassisted, Both mode persistence and lock rules.
141. **Deactivation And Continuity Must Respect Admin Hospital Scope** - inspect facility ownership filter in incident operations.
142. **Treatment Must Be Assigned From Field Responder Triage** - inspect automatic treatment mapping and read-only treatment display.
143. **Minor Incident Documenter Incident List Must Be Admin-Scoped** - inspect incident list query and creator-admin scope.
144. **AMP Records Need Conditional Editing For Pending Departure** - inspect per-record transport edit availability.
145. **Transport Status Must Match Between Records List And Detail View** - inspect transport state derivation in list and detail serializers.
146. **Edited Victim Records Must Refresh In Mobile And Web Cards** - inspect update response, cache invalidation, and list reload.
147. **Saving A Record Must Not Duplicate Its Detail Screen** - inspect edit return route and navigation stack.
148. **Completed Transport Must Not Retain The Pending Edit Action** - inspect Patient For status and conditional edit button.
149. **Field Responder Status Must Show Automatic Interventions** - inspect intervention label and triage-system treatment mapping.
150. **Opening Add Victim After Editing Must Start A New Record** - inspect form reset after edit save and route parameter clearing.
151. **HCFD Records Cards Showed Unknown Instead Of The Triage Category** - inspect `triageDisplay.ts`, HCFD final answer mapping, and list-card formatter.
152. **Witness Selection Needed Multi-Selection Guidance** - inspect witness selector helper text and selected-value rendering.
153. **Mobile Web Dashboard Needed A Usable Responsive Navigation Layout** - inspect web mobile sidebar/hamburger layout and responsive overflow.
154. **Transport Status Badge Must Respect Role Sections** - inspect role-specific transport visibility and record-card badge rules.
155. **Mortality Categories Could Double-Count Deaths Without Medical Contact** - inspect mortality classification precedence and denominator rules.
156. **HCFD Deaths Were Not Counted As In-Hospital Deaths** - inspect facility death outcome and hospital-arrival logic.
157. **HCFD Hospital Transfers Were Missing From Survivor Distribution** - inspect transfer fields, EMS-use values, and Survivor Distribution formulas.
158. **Active Add Victim Progress Label Was Invisible In Light Mode** - inspect progress-tab contrast and active-state color.
159. **Date Picker Actions Used A Gray Selection Color** - inspect shared date-picker action and selected-day styles.
160. **Submission Confirmation Button Needed A Clearer Label And Action Color** - inspect success modal button text and shared action color.
161. **HCFD Record Badge Displayed Unknown Despite A Saved Triage Result** - inspect `assessment_answers.finalTriage` fallback before generic `unknown`.
162. **HCFD Edits Blocked By Incomplete Locked Triage Assessment** - inspect edit-mode validation exemption for locked triage steps.
163. **Victim Notifications Did Not Open The Related Record** - inspect `related_entity_type`, `related_entity_id`, and notification navigation.
164. **Returning From An Edited Victim Reopened A Stale Detail Layer** - inspect `returnToDetail`, focus reload, and stack replacement.

## 10. How To Use This Index

When a reported issue matches an entry above:

1. Open the corresponding numbered section in `BUGS_AND_SOLUTIONS.md`.
2. Follow its **If the issue happens again** guidance.
3. Start with the source files listed in the matching range and then trace the request through the API response to the UI.
4. Make the fix in source code, not generated output.
5. Run the role-specific acceptance test and the verification commands in Section 5.
6. Add any new evidence or changed behavior back to the original numbered entry in `BUGS_AND_SOLUTIONS.md`.
