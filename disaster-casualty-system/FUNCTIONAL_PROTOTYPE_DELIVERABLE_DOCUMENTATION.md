# SCRIBER Functional Prototype Deliverable Documentation

## 1. Deliverable Overview

SCRIBER is a functional prototype for standardized victim reporting, incident coordination, triage documentation, offline data capture, review, analytics, and situation-report generation.

The prototype consists of two connected client experiences:

- **Mobile application / installed PWA:** used by Field Responders, Advanced Medical Post Responders, Minor Incident Documenters, and Healthcare Facility Documenters to record and review operational data.
- **Web command dashboard:** used by administrators and super administrators to manage incidents, accounts, healthcare facilities, review records, inspect analytics, and generate reports.

The prototype is considered functional when the user can enter data, interact with controls, save or submit records, continue working without connectivity where supported, synchronize queued work, view calculated summaries, and generate an incident report.

## 2. Expected Output Coverage

| Expected output | Prototype capability | Evidence to provide | Acceptance criteria |
|---|---|---|---|
| Functional input modules | Role-specific Add Victim workflows, incident forms, facility forms, responder-safety forms, transport and facility-care forms, account and administration forms | Screenshots or a short screen recording of each primary workflow | A user can open the module, enter valid data, submit or save it, and see a confirmation or validation message |
| Functional buttons and controls | Navigation, dropdowns, date/time controls, save/submit actions, edit actions, filters, search, modal windows, photo attachments, offline queue actions, and report actions | Screen recording showing the control being used and the resulting state change | Each control produces the expected navigation, saved value, validation result, or displayed output |
| Interactive charts | Incident analytics charts for triage distribution, patient distribution, time-to-action/cumulative progress, transport and ambulance activity, and other configured incident metrics | Screenshot of the chart plus a recording of changing the selected incident or refreshing its data | The chart is populated from the selected incident and updates when the underlying data changes |
| Trauma/burn chart requirement | The approved trauma/burn chart or chart flow must be demonstrated separately from the triage analytics charts | Screenshot or recording of the trauma/burn chart in the deployed build | The chart accepts the required inputs, displays the approved calculation or classification, and is clearly labelled as trauma/burn data |
| Initial dashboards | Mobile home dashboard and web command dashboard with incident counts, review counts, recent activity, navigation, and role-scoped content | Screenshots in light and dark mode, with the signed-in role identified | Dashboard content is visible, readable, and limited to the signed-in user's permitted scope |
| Offline entry | Mobile local draft and submitted-offline queue for casualty records, including queued status, retry, and synchronization feedback | Recording: disable connectivity, submit a record, open the offline queue, restore connectivity, and synchronize | The record remains visible while queued, is not lost during restart, and changes to synced only after successful server submission |
| Analytics dashboard | Incident-specific analytics and timeline views using submitted casualty, triage, transport, healthcare-facility, ambulance, responder-safety, and custom timeline data where available | Screenshot of the selected incident analytics page and its charts/timeline | Analytics are scoped to the selected incident and use the saved API data rather than placeholder values |
| Report generation | SitRep generation and draft/final download actions for a selected incident | Downloaded report, screenshot of the report, and the generation result | The report contains the selected incident's scope, summary, operational metrics, and configured charts/tables |

## 3. Functional Prototype Modules

### 3.1 Mobile input modules

The mobile workflow is divided into role-aware steps. The visible fields and triage systems are controlled by the signed-in role and the incident configuration.

Primary modules include:

1. **Incident selection** - selects an active official incident available to the account's scope.
2. **General information** - records the receiving facility, arrival time, disposition, or other role-specific general data.
3. **Patient information** - records identification status, victim code, ID number, name fields, age, sex, contact details, and other permitted information.
4. **Address and location** - records the relevant address, location, and related incident details when available to the role.
5. **Triage assessment** - presents the triage stage and supported triage system for the role. The result is recorded separately from the system-calculated result where applicable.
6. **Management, treatment, or intervention** - records role-specific care, treatment, stabilization, or intervention information. Automatic treatment assignments are displayed read-only when the assignment is derived from the selected triage system.
7. **Transport and disposition** - records patient destination, transport use, receiving facility, departure, arrival, release, and related notes where applicable.
8. **Attachments** - allows multiple photos to be added and provides access to previously attached photos after the record is saved.
9. **Review and submission** - validates the step, saves a draft, submits online, or places the record in the offline queue.

### 3.2 Web command dashboard modules

The web dashboard provides role-scoped operational management:

- Homepage and dashboard summaries.
- Official incident creation and incident assignment.
- Incident management with response timeline, incident control, responder safety, scene clearance, triage summaries, resource summaries, morbidity and mortality, and SitRep actions.
- Incident analytics with incident-specific charts, timeline events, cumulative progress, triage distribution, transport and facility metrics, and custom events.
- Victim records, verification review, case matching, and matched-case management.
- Healthcare facility administration.
- Account administration and role-scoped account management.
- Call-down list and responder safety administration.
- Action logs and audit-related review.
- SitRep draft generation and final report generation after the required incident state is reached.

## 4. Offline Entry and Synchronization Behavior

Offline entry is part of the functional prototype, not a visual-only state.

When connectivity is unavailable:

1. The mobile client uses cached incident options and locally available workflow data.
2. A draft or submitted record is stored in device-local persistence with its owner, incident, payload, attachments, attempt count, and synchronization status.
3. The record remains visible in the offline queue until the server confirms successful submission.
4. The user can retry an individual record or synchronize all queued records.
5. Failed items remain visible with an actionable error message. A duplicate victim-code failure must explain the conflict and use the supported recovery flow.
6. After successful synchronization, the record appears in the normal records list and becomes available to authorized web reviewers.

### Offline acceptance test

1. Sign in as a permitted mobile role.
2. Open an active incident and complete a valid Add Victim workflow.
3. Disable network connectivity before submission.
4. Submit the record and confirm that it appears in the queued/offline area.
5. Close and reopen the app, then confirm the queued record remains visible.
6. Restore connectivity and select **Sync now** or **Sync all queued**.
7. Confirm the status changes only after the API accepts the record.
8. Confirm the record is visible in the mobile records page and, for an authorized role, in the web records/review view.

## 5. Analytics and Report Generation

Analytics are incident-scoped. The operator should select the intended incident before reviewing or exporting data. The selected incident must remain selected after refresh and navigation.

The analytics workflow can include:

- Primary, secondary, and tertiary triage distributions.
- Undertriage and overtriage summaries using the recorded and calculated triage values.
- Time-to-action and cumulative progress at configured intervals.
- Incident response timeline, including saved custom timeline events.
- Ambulance and transport activity by type and time interval.
- Healthcare facility arrival, care, admission, discharge, ICU, and resource summaries where source data exists.
- Responder safety and DMMP staff call-down summaries.
- Survivor distribution and EMS-use breakdowns.
- Morbidity and mortality indicators.

Charts and summary cards must distinguish **not recorded** from zero. A zero means the calculation found no matching records; **not recorded** means the source field or event was not supplied.

### Report-generation acceptance test

1. Select a known incident with test records.
2. Open Incident Analytics and confirm the incident code and name.
3. Verify that the timeline and charts reflect the selected incident.
4. Add or update a permitted custom timeline event and save it.
5. Confirm the saved event appears in the incident timeline without closing and reopening the window.
6. Open SitRep and generate a draft.
7. Confirm the downloaded filename follows the configured SCRIBER naming convention and the report contains the selected incident's data.
8. After the incident reaches the required final state, generate the final SitRep and confirm it is not mixed with another incident's data.

## 6. Evidence Package for Submission

The following evidence should be captured and attached to the deliverable:

| Evidence ID | Evidence | Recommended capture |
|---|---|---|
| E-01 | Mobile Add Victim input module | One screenshot per role or a short role-by-role recording |
| E-02 | Interactive triage or trauma/burn chart | Chart populated with test values and visible labels |
| E-03 | Mobile dashboard | Home screen showing incident and record summaries |
| E-04 | Web command dashboard | Homepage or Incident Management view with permitted role |
| E-05 | Offline entry | Offline queue showing a queued record before synchronization |
| E-06 | Successful synchronization | Same record after synchronization with a synced status |
| E-07 | Incident analytics | Selected incident with charts and response timeline |
| E-08 | Report generation | Downloaded SitRep or a screenshot of the generated report |
| E-09 | Automated verification | Terminal output showing the verification summary |

Each screenshot should show the screen title, the active role when relevant, and enough of the result to demonstrate the behavior. Avoid using real patient information in evidence; use test records or redact sensitive values.

## 7. Verification Commands

From the repository root, run the project verification script:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tools\run-verification.ps1
```

The script checks API type safety and build output, incident analytics tests, triage tests, mobile type safety and web export, web syntax, PWA service-worker syntax, and repository whitespace. It produces a timestamped log and JSON summary in `output\verification`.

For a shorter focused check, run:

```powershell
Set-Location .\api
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:analytics
npm.cmd run test:triage

Set-Location ..\mobile
npm.cmd exec tsc -- --noEmit
```

Automated verification confirms the checked code paths and build contracts. It does not replace the user-flow evidence above; screenshots or recordings are still required for interaction, offline recovery, chart rendering, and report output.

## 8. Submission Statement

SCRIBER satisfies the functional-prototype deliverable when the evidence package demonstrates that the input modules, interactive controls, approved charts, initial dashboards, offline entry and synchronization, incident analytics, and report-generation workflow operate against the connected API and database. Any requirement-specific chart or report that is not visible in the deployed build should be listed as pending verification rather than represented by an unrelated screen.

