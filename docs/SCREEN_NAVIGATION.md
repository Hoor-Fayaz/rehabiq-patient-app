# Screen Navigation Workflow — RehabIQ Patient Mobile App

## 1. End-to-End Patient Workflow (Section 7 & Figure 4)

The mobile application connects all required screens into a unified, stateful workflow managed by `src/navigation/AppNavigator.tsx`:

```mermaid
flowchart TD
  Login["1. Patient Login (LoginScreen)"] --> Dashboard["2. Patient Home / Dashboard (PatientDashboardScreen)"]
  Dashboard --> Library["3. 12-Exercise Library (ExerciseLibraryScreen)"]
  Dashboard --> Setup["4. Camera Setup & Body Visibility — Fig A1 (CameraSetupScreen)"]
  Library -->|Select Unlocked Assigned Exercise| Setup
  Library -->|Unassigned Exercise| Locked["Remains Locked (Cannot Start)"]
  Setup -->|Capture-Quality Gate Passed| Live["5. Live Exercise Tracking — Fig A2 (LiveExerciseTrackingScreen)"]
  Live -->|Complete Session| Summary["6. Session Completion Summary — Fig A4 (SessionSummaryScreen)"]
  Summary -->|Option 1: Share Original Video OR Option 2: Share Detailed Report Only| Dashboard
  Dashboard --> Coach["7. RehabIQ Coach Bilingual Chat — Fig A3 (RehabIQCoachScreen)"]
  Dashboard --> Profile["8. Patient Profile & Language Settings (PatientProfileScreen)"]
```

---

## 2. Screen Transitions & Access Controls

1. **`LoginScreen` → `PatientDashboardScreen`**:
   - Authenticates patient credentials via `POST /api/v1/auth/login` (OAuth2/JWT), verifies the `patient` role, and loads therapist-assigned exercises and session history.
2. **`PatientDashboardScreen` / `ExerciseLibraryScreen` → `CameraSetupScreen` (Figure A1)**:
   - Calls `assertExerciseUnlockedForPatient(exercise)` before navigation. Any unassigned exercise (`status === 'locked'`) is blocked from starting.
3. **`CameraSetupScreen` → `LiveExerciseTrackingScreen` (Figure A2)**:
   - The `Start exercise` button is enabled only when `qualityStatus.isReady === true` (required joints from Table 7.1 visible, 2m distance/framing valid, good lighting, and single-patient focus locked).
4. **`LiveExerciseTrackingScreen` → `SessionSummaryScreen` (Figure A4)**:
   - On session completion, aggregates per-repetition metrics and rule-detected form flags, persists the session record, and navigates to the summary screen.
5. **`SessionSummaryScreen` → `PatientDashboardScreen`**:
   - Requires explicit patient consent (`consentGiven === true`) and records the patient's choice between **Option 1: Share Original Video** (`mode: 'video'`) and **Option 2: Share Detailed Report Only** (`mode: 'report-only'`).
