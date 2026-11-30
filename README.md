# RehabIQ — Patient Mobile Application

**RehabIQ: An Agentic AI-Powered, Bilingual Tele-Rehabilitation Coach Using Vision-Based Sequential Pose Analysis**
*COMSATS University Islamabad, Abbottabad Campus — Final Year Project (Fall 2026, Document Version 1.1)*

- **Group Members**:
  - Junaid Ali (`CIIT/FA23-BSE-051/ATD`) — Group Leader
  - Hoor Fayaz (`CIIT/FA23-BSE-045/ATD`)
- **Supervisor**: Dr. Ahmed Saeed Khattak

---

## 1. Overview

This repository contains the **patient-facing React Native 0.86 mobile application** (TypeScript) and its companion **FastAPI + SQLAlchemy + JWT/OAuth2 backend service** (`backend/`), implemented strictly in accordance with the RehabIQ FYP Scope Document (Version 1.1) and the patient mobile mockups in Appendix A (Figures A1–A4, pages 23–24).

### Core Patient Mobile Capabilities
1. **Patient Home / Dashboard (`src/screens/dashboard/PatientDashboardScreen.tsx`)**:
   - Displays therapist-assigned (unlocked) exercises, quick access to the 12-exercise library, recent session history with form scores and sharing status, therapist-approved recommendations, and language switching.
2. **Fixed 12-Exercise Library (`src/screens/exercises/ExerciseLibraryScreen.tsx`)**:
   - Implements the exact 12 low-risk rehabilitation exercises from Section 7.1 (Table 7.1) across Shoulder & Upper Body (4), Hip & Lower Limb (5), and Back & Trunk (3).
   - Enforces therapist-controlled access: only exercises explicitly assigned by the patient's physiotherapist are unlocked; unassigned exercises remain locked and cannot be started by the patient.
3. **Camera Setup & Body Visibility Screen — Figure A1 (`src/screens/camera-setup/CameraSetupScreen.tsx`)**:
   - Displays bilingual header (`Camera setup / کیمرہ سیٹ اپ`), `Full body visible` readiness pill, AR ghost-pose setup guide with framing brackets, exercise-specific Table 7.1 camera view checks, required-joint visibility validation, and multi-person tap-to-select patient focus lock.
4. **Live Exercise Tracking Screen — Figure A2 (`src/screens/live-tracking/LiveExerciseTrackingScreen.tsx`)**:
   - Real-time 17-joint glowing cyan skeleton overlay, `LIVE` badge, `REP 08/12` counter, circular `FORM` badge, continuous bilingual coaching cue card (`Great control — keep your knee straight. / بہت خوب۔ گھٹنا سیدھا رکھیں۔`), pause/resume control, and automatic assessment pause when required landmarks are occluded or lost.
5. **Session Completion & Summary Screen — Figure A4 (`src/screens/session-summary/SessionSummaryScreen.tsx`)**:
   - Displays `Session complete / سیشن مکمل`, `Total reps` & `Avg. form` cards, `Form by repetition` 12-bar chart, `2 moments to review` AI-detected form flags (`Needs focus` / `Mild`), `How is your pain now?` 0–10 scale, and mandatory consent-based sharing options:
     - **Option 1: Share Original Video** (uploads original video only with explicit patient consent).
     - **Option 2: Share Detailed Report Only** (shares scores, repetitions, errors, timestamps, and 17-joint pose evidence without uploading the original video).
6. **RehabIQ Coach — Bilingual AI Chat — Figure A3 (`src/screens/coach/RehabIQCoachScreen.tsx`)**:
   - Bilingual (Urdu RTL + English LTR) chat assistant grounded in the curated physiotherapy knowledge base with explicit source citations (`Exercise plan • Week 3`, `Knee safety guide §2.1`, `Your care plan`) and strict clinical guardrails preventing autonomous exercise prescription or medical diagnosis.

---

## 2. Documentation Index (`docs/`)

- [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) — Project purpose, objectives (`OBJ-01` to `OBJ-04`), and 12-exercise shortlist.
- [docs/APPLICATION_ARCHITECTURE.md](docs/APPLICATION_ARCHITECTURE.md) — System architecture, separation of perception, temporal modeling, rule engine, and delivery.
- [docs/MOBILE_APP_MODULES.md](docs/MOBILE_APP_MODULES.md) — Folder structure and responsibility breakdown of every mobile module.
- [docs/SCREEN_NAVIGATION.md](docs/SCREEN_NAVIGATION.md) — End-to-end screen navigation workflow.
- [docs/API_INTEGRATION.md](docs/API_INTEGRATION.md) — FastAPI REST endpoints, JWT/OAuth2 authentication, and Figure 3 ERD database schema.
- [docs/POSE_AND_INFERENCE_INTEGRATION.md](docs/POSE_AND_INFERENCE_INTEGRATION.md) — MediaPipe & YOLO26n-Pose 17-joint normalization, capture-quality gate, rule engine, and 6-model ONNX Runtime integration.
- [docs/SETUP_AND_EXECUTION.md](docs/SETUP_AND_EXECUTION.md) — Instructions to configure, test, and run the mobile app and FastAPI backend.
- [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) — Transparent report of implemented components and external hardware/model weight dependencies.
