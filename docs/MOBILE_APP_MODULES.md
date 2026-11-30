# Mobile Application Modules — RehabIQ

## 1. Repository Folder Structure

```text
src/
  components/
    common/
      BilingualHeader.tsx          # Bilingual (English + Urdu) header bar
    camera/
      GhostPoseGuideOverlay.tsx    # Figure A1 pre-exercise AR ghost-pose guide & framing brackets
      LiveSkeletonOverlay.tsx      # Figure A2 real-time 17-joint glowing cyan skeleton overlay
    exercise/
      ExerciseLibraryCard.tsx      # Exercise card with Table 7.1 metadata & locked/unlocked state
    session/
      FormByRepetitionChart.tsx    # Figure A4 12-repetition bar chart component

  screens/
    authentication/
      LoginScreen.tsx              # OAuth2/JWT patient sign-in & bilingual switcher
    dashboard/
      PatientDashboardScreen.tsx   # Patient landing screen (assigned exercises, library, history, coach)
    exercises/
      ExerciseLibraryScreen.tsx    # Fixed 12-exercise library with therapist-controlled lock enforcement
    camera-setup/
      CameraSetupScreen.tsx        # Figure A1: Camera setup, body visibility, and multi-person lock
    live-tracking/
      LiveExerciseTrackingScreen.tsx # Figure A2: Live pose tracking, rep counter, form badge, voice cues
    session-summary/
      SessionSummaryScreen.tsx     # Figure A4: Session completion summary & Option 1 / Option 2 sharing
    coach/
      RehabIQCoachScreen.tsx       # Figure A3: Bilingual RehabIQ Coach RAG chat with citations
    profile/
      PatientProfileScreen.tsx     # Patient profile, English/Urdu RTL switch, Azure Speech & model settings

  navigation/
    AppNavigator.tsx               # Connected patient workflow & bottom tab navigation
    types.ts                       # Navigation route parameter definitions

  services/
    api/
      apiClient.ts                 # HTTP REST client with JWT Bearer token management
    authentication/
      authService.ts               # Patient login, profile fetch, and language preference sync
    pose/
      poseNormalizer.ts            # MediaPipe & YOLO26n-Pose -> Common 17-joint mapping & short-gap interpolation
      qualityGate.ts               # Capture-quality gate (framing, lighting, required joints, multi-person lock)
      ruleEngine.ts                # Separate joint-angle repetition counter & movement-rule error detector
    inference/
      temporalModelService.ts      # ONNX Runtime wrapper for Vanilla RNN, LSTM, GRU, BiLSTM, BiGRU, TCN
    speech/
      azureSpeechService.ts        # Azure AI Speech (ur-PK / en-US) continuous voice cues & fallback
    sessions/
      sessionService.ts            # Assignment resolution, lock assertions, and session persistence
    sharing/
      sharingService.ts            # Consent-controlled Option 1 (Video) vs. Option 2 (Report-Only) builder
    rag/
      ragCoachService.ts           # Curated physiotherapy knowledge base RAG client & clinical guardrails

  hooks/
    usePoseTracking.ts             # Real-time frame ingestion hook connecting perception, rule engine, and speech

  context/
    AppContext.tsx                 # Global state provider for patient session, language, and assignments

  types/
    index.ts                       # TypeScript interfaces for 17-joint schema, ERD entities, and UI state

  constants/
    exercises.ts                   # Exact 12 exercises from Section 7.1 (Table 7.1)
    pose.ts                        # Common 17-joint definitions, keypoint maps, and 6 temporal model names

  utils/
    geometry.ts                    # Joint angle, horizontal tilt, trunk lean, and tap-to-select bounding box math

  theme/
    index.ts                       # Medical teal/turquoise & clean white/light-grey visual design tokens

  localization/
    index.ts                       # Language resolver & RTL helper
    en/strings.ts                  # English LTR strings
    ur/strings.ts                  # Urdu RTL strings
```
