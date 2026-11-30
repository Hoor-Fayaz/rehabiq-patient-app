# Pose Estimation & Model Inference Integration — RehabIQ

## 1. Common 17-Joint Pose Normalization (`src/services/pose/poseNormalizer.ts`)

Both **MediaPipe Pose Landmarker** (primary, 33 keypoints) and **Ultralytics YOLO26n-Pose** (comparison/fallback, 17 keypoints) are mapped into the standardized 17-joint ordering (`COMMON_17_JOINTS` in `src/constants/pose.ts`):

| 17-Joint Index | Joint Name | MediaPipe BlazePose Index | YOLO26n-Pose COCO Index |
|---|---|---|---|
| 0 | `nose` | 0 | 0 |
| 1 | `left_eye` | 2 | 1 |
| 2 | `right_eye` | 5 | 2 |
| 3 | `left_ear` | 7 | 3 |
| 4 | `right_ear` | 8 | 4 |
| 5 | `left_shoulder` | 11 | 5 |
| 6 | `right_shoulder` | 12 | 6 |
| 7 | `left_elbow` | 13 | 7 |
| 8 | `right_elbow` | 14 | 8 |
| 9 | `left_wrist` | 15 | 9 |
| 10 | `right_wrist` | 16 | 10 |
| 11 | `left_hip` | 23 | 11 |
| 12 | `right_hip` | 24 | 12 |
| 13 | `left_knee` | 25 | 13 |
| 14 | `right_knee` | 26 | 14 |
| 15 | `left_ankle` | 27 | 15 |
| 16 | `right_ankle` | 28 | 16 |

### Bounded Short-Gap Interpolation vs. Prolonged Loss (Section 10.1 & 10.2)
- Every `Joint17Point` retains `confidence`, `isMissing`, and `isInterpolated`.
- `interpolateShortPoseGaps()` linearly interpolates missing intervals only when the gap length is $\le 4$ frames (`MAX_SHORT_GAP_FRAMES = 4`), marking interpolated joints with `isInterpolated: true`.
- Gaps exceeding 4 frames remain marked `isMissing: true` (`missingMask[i] = true`) and trigger the Capture-Quality Gate to pause movement scoring and voice feedback.

---

## 2. Six Candidate Temporal Sequence Models (`src/services/inference/temporalModelService.ts`)

In accordance with **OBJ-02** and **FR-02**, the mobile inference service supports all six temporal sequence architectures via `onnxruntime-react-native`:

1. `Vanilla RNN` (`rehabiq_vanilla_rnn_17j.onnx`)
2. `LSTM` (`rehabiq_lstm_17j.onnx`)
3. `GRU` (`rehabiq_gru_17j.onnx`)
4. `BiLSTM` (`rehabiq_bilstm_17j.onnx`)
5. `BiGRU` (`rehabiq_bigru_17j.onnx`)
6. `TCN` (`rehabiq_tcn_17j.onnx`)

- **Input Tensor Shape**: `[1, 30, 68]` (`float32`), representing 30 sequence frames × 17 joints × 4 features (`x`, `y`, `confidence`, `missingIndicator`).
- **Strict Separation & Honesty**:
  - The temporal model classification output (`correct` / `incorrect`) is never combined into the separate rule-based movement detector (`src/services/pose/ruleEngine.ts`).
  - When exported `.onnx` model weights are not yet bundled on device, `classifyRepetitionSequence()` returns `isModelLoaded: false` and `predictionAvailable: false` rather than fabricating predictions.
