# Application Architecture — RehabIQ Patient Mobile App

## 1. Architectural Separation of Concerns (Section 10 & 10.1)

Following Figure 1 (page 10) and Section 10.1 of the RehabIQ FYP Proposal, the mobile application architecture strictly separates four distinct pipeline stages:

1. **Perception Stage (`src/services/pose/poseNormalizer.ts` & `qualityGate.ts`)**:
   - Extracts pose landmarks from **MediaPipe Pose Landmarker** (primary, 33 BlazePose keypoints) or **Ultralytics YOLO26n-Pose** (comparison/fallback, 17 COCO keypoints).
   - Maps both into the standardized **Common 17-joint representation** while preserving per-joint confidence/visibility values and explicit missing-landmark indicators (`missingMask`, `isMissing`, `isInterpolated`).
   - Enforces the **Capture-Quality Gate** (Section 10.2) checking frame brightness/sharpness, person distance/framing, multi-person tap-to-select lock, and exercise-specific required-joint visibility per Table 7.1.
   - Interpolates only brief missing intervals ($\le 4$ frames) and marks prolonged gaps as unusable.

2. **Learned Temporal Sequence Modeling Stage (`src/services/inference/temporalModelService.ts`)**:
   - Prepares windowed pose sequences ($[1, 30, 68]$) for on-device inference via `onnxruntime-react-native`.
   - Supports the **six candidate temporal models** defined in OBJ-02 and FR-02:
     - `Vanilla RNN`
     - `LSTM`
     - `GRU`
     - `BiLSTM`
     - `BiGRU`
     - `TCN`
   - Outputs per-repetition movement correctness classification (`correct` / `incorrect`) when trained `.onnx` weights are loaded, and explicitly reports `unavailable` without fabricating predictions when `.onnx` weights are not bundled on the device.

3. **Rule-Based Movement Analysis Stage (`src/services/pose/ruleEngine.ts`)**:
   - Kept strictly separate from the temporal model classifier (Section 4.D & Section 10.1).
   - Uses interpretable 2D/3D joint angles (`calculateJointAngleDeg`, `calculateTrunkLeanDeg`, `calculateHorizontalTiltDeg`) and a 4-phase state machine (`REST -> CONCENTRIC -> PEAK -> ECCENTRIC`) to count repetitions, compare against the physiotherapist-prescribed target angle, and detect predefined movement-rule violations (`Knee bent inward`, `Trunk leaned left`, `Incomplete range of motion`, `Shoulder elevation asymmetry`).
   - Automatically pauses scoring and corrective feedback whenever the Capture-Quality Gate indicates unreliable landmarks.

4. **Delivery & Backend Synchronization Stage (`src/services/speech/`, `sessions/`, `sharing/`, `rag/`)**:
   - Delivers continuous bilingual (Urdu `ur-PK` / English `en-US`) voice guidance via Azure AI Speech (`azureSpeechService.ts`).
   - Persists session summaries and enforces patient-controlled sharing (**Option 1: Share Original Video** vs. **Option 2: Share Detailed Report Only**) via the FastAPI + SQLAlchemy backend.
   - Serves citation-grounded bilingual answers in RehabIQ Coach (`ragCoachService.ts`).
