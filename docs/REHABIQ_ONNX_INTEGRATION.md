# RehabIQ — Experiment 3 ONNX Model Integration Guide

This document specifies the technical architecture, data pipeline, and runtime integration of **Experiment 3: Multi-task LSTM Autoencoder (Reconstruction Branch)** into the RehabIQ Patient Mobile Application.

---

## 1. Model Architecture Overview

* **Model Name:** `RehabIQ_Experiment3_Reconstruction.onnx` (~2.111 MB)
* **Configuration Specification:** `RehabIQ_Inference_Config.json`
* **Parity Report:** `ONNX_Parity_Report.json`
* **Training Dataset Source:** MobiPhysio temporal full-record dataset resampled to 144 frames (`MobiPhysio_temporal_fullrecord_144_v1`).
* **Source Location in Google Drive:**
  `RehabIQ_Dataset/MobiPhysio_temporal_fullrecord_144_v1/RehabIQ_LSTM_AE_MultiTask_V1/ONNX_Export_Final/`

### Structural Specifications
| Parameter | Value | Details |
|---|---|---|
| Input Sequence Length | `144` frames | Full-recording continuous temporal interpolation |
| Landmarks per Frame | `17` joints | Standardized RehabIQ Common 17-Joint representation |
| Features per Landmark | `4` features | `(x, y, confidence, fourth_feature)` |
| Total Input Features | `68` (`17 * 4`) | Flattened landmark feature vector per frame |
| Exercise Embedding Dim | `8` | Embeds categorical exercise identity |
| Encoder Architecture | 2-layer LSTM | Hidden dimension: `128` |
| Latent Representation | `64` | Compressed temporal pose embedding |
| Decoder Architecture | 2-layer LSTM | Hidden dimension: `128` |
| Output Tensor Shape | `[batch, 144, 68]` | Reconstructed 68-feature sequences |

### ONNX Model Signature
* **Input 1:** `pose_sequence` — `float32 [batch, 144, 68]`
* **Input 2:** `exercise_id` — `int64 [batch]`
* **Output:** `reconstruction` — `float32 [batch, 144, 68]`

---

## 2. Standardized 17-Joint Ordering

The sequence input strictly conforms to the 17-joint order (Section 5):

| Index | Joint Name | MediaPipe BlazePose Index | YOLO26n-Pose COCO Index |
|---|---|---|---|
| `0` | `nose` | 0 | 0 |
| `1` | `left_eye` | 2 | 1 |
| `2` | `right_eye` | 5 | 2 |
| `3` | `left_ear` | 7 | 3 |
| `4` | `right_ear` | 8 | 4 |
| `5` | `left_shoulder` | 11 | 5 |
| `6` | `right_shoulder` | 12 | 6 |
| `7` | `left_elbow` | 13 | 7 |
| `8` | `right_elbow` | 14 | 8 |
| `9` | `left_wrist` | 15 | 9 |
| `10` | `right_wrist` | 16 | 10 |
| `11` | `left_hip` | 23 | 11 |
| `12` | `right_hip` | 24 | 12 |
| `13` | `left_knee` | 25 | 13 |
| `14` | `right_knee` | 26 | 14 |
| `15` | `left_ankle` | 27 | 15 |
| `16` | `right_ankle` | 28 | 16 |

---

## 3. Exercise ID Mapping (Strictly Enforced)

Only five exercises from the RehabIQ 12-exercise library are routed to Experiment 3:

| ONNX Integer ID | Exercise Key | Application Exercise ID | Exercise Name |
|---|---|---|---|
| `0` | `Hip_Flexion` | `5` | Hip Flexion (Side view) |
| `1` | `Lumbar_Flexion` | `10` | Lumbar Flexion (Side view) |
| `2` | `Shoulder_Abduction` | `1` | Shoulder Abduction (Frontal view) |
| `3` | `Shoulder_Circumduction` | `3` | Shoulder Circumduction (Frontal view) |
| `4` | `Shoulder_External_Rotation` | `2` | Shoulder External Rotation (Frontal/Oblique) |

All other exercises (`Squat [7]`, `Leg Abduction [6]`, `Seated Knee [8]`, `Forward Lunge [9]`, `Trunk Lateral Bending [11]`, `Trunk Rotation [12]`) bypass the ONNX Autoencoder and run purely through the validated rule-based biomechanical engine.

---

## 4. Input Preprocessing & Temporal Resampling Pipeline

### A. Coordinate Normalization & Exact 4-Feature Semantics
From detailed empirical inspection of `Five_Exercise_Reconstructions.npz` and `RehabIQ_Inference_Config.json`:
* **Feature 0 (x):** Body-relative x coordinate centered at mid-hip, torso/hip-scale normalized.
* **Feature 1 (y):** Body-relative y coordinate centered at mid-hip, torso/hip-scale normalized.
* **Feature 2 (z):** 3D relative depth coordinate relative to mid-hip.
* **Feature 3 (Visibility / Confidence):** Continuous detection visibility score strictly bounded in $[0.0, 1.0]$. In all 5 real held-out test sequences, Feature 3 values range from `0.028` to `1.000` (it is not a binary 0/1 missing indicator).
* **Feature-Wise Normalization:** Explicitly disabled (`feature_wise_normalization: { applied: false, method: "none" }`). No additional z-score scaling is applied.
* **Non-Finite Handling:** All values are verified finite. Non-finite values (`NaN`, `Inf`) are detected and sanitized.

### B. Full-Recording Temporal Interpolation
* The model expects complete exercise repetitions or sequences resampled to **144 frames**.
* Continuous linear temporal interpolation is applied:
  $$\alpha = t \cdot \frac{L_{src} - 1}{143} - \lfloor t \cdot \frac{L_{src} - 1}{143} \rfloor$$
  $$\mathbf{p}_{t} = (1 - \alpha)\mathbf{p}_{i_0} + \alpha\mathbf{p}_{i_1}$$
* Arbitrary rolling 30-frame camera windows are **not** mixed with full-recording 144-frame representations.

---

## 5. Non-Clinical Interpretation of Reconstruction Output

As strictly mandated by project governance and FYP objectives:
1. **Reconstruction Error Is Not a Medical Score:** The difference between the input sequence and the reconstructed output ($\text{MSE}$) is labeled strictly as **Experimental Reconstruction Error**.
2. **Independent Repetition Counting:** The real-time repetition counter (`ruleEngine.ts`) operates independently using validated joint angles. It is never replaced or altered by the reconstruction error.
3. **No Unvalidated Clinical Diagnosis:** The reconstruction output is recorded for biomechanical analysis and telemetry, but never presented to the patient as a diagnostic verdict.

---

## 6. Project Integration Architecture

```
src/services/pose/
├── rehabIQModelConfig.ts       # Architecture constants, joint order, exercise mappings
├── rehabIQInferenceTypes.ts    # Types for inputs, outputs, and metrics
├── rehabIQPreprocessing.ts     # Resampling, tensor formatting, MSE computation
└── rehabIQOnnxService.ts       # Singleton ONNX session manager (CPU provider)
```

---

## 7. Packaging & Native Platform Configuration

### Model File Deliverable & SHA-256 Verification
* **Source:** `model/RehabIQ_Experiment3_Reconstruction.onnx`
* **Size:** `2,111,112` bytes (~2.111 MB)
* **SHA-256:** `95ec4ad540e4240c290495f56fa1a461b44fd756b6edd3d4c448df2dc607d1cc`
* **Target Package Locations:**
  1. `src/assets/models/RehabIQ_Experiment3_Reconstruction.onnx` (SHA-256 verified)
  2. `ios/RehabIQ/Models/RehabIQ_Experiment3_Reconstruction.onnx` (SHA-256 verified)
  3. `android/app/src/main/assets/models/RehabIQ_Experiment3_Reconstruction.onnx` (SHA-256 verified)
  4. Built `RehabIQ.app` bundle: packaged in `RehabIQ.app/` root (SHA-256 verified)

### iOS
* Uses CocoaPods dependency `onnxruntime-react-native` (linked to `onnxruntime-c 1.30.0`).
* Configured in `ios/RehabIQ.xcodeproj/project.pbxproj` under `PBXResourcesBuildPhase` and bundled directly into `RehabIQ.app`.

### Android
* Retains ONNX Runtime classes via `android/app/proguard-rules.pro`:
  `-keep class ai.onnxruntime.** { *; }`
* Model assets stored in `android/app/src/main/assets/models/`.

---

## 8. Verification, Numerical Parity & Test Results

### A. Automated Test Suite
Automated test suite: `__tests__/rehabIQOnnxService.test.ts`
* **ONNX Service Suite:** 29/29 tests passing.
* **Overall Project Suite:** 103/103 tests passing across all 6 test suites.
* **TypeScript Compilation:** 0 errors (`npx tsc --noEmit`).

### B. Reference Numerical Parity Benchmark
Tested using the real held-out data in `Real_Data_Inference_Test/Five_Exercise_Reconstructions.npz`:
| Exercise Name | ONNX ID | Reference MSE | Calculated MSE | Max Difference | Parity Status |
|---|---|---|---|---|---|
| Hip Flexion | `0` | `0.014291` | `0.014291` | `< 4.8e-07` | **PASSED** |
| Lumbar Flexion | `1` | `0.023123` | `0.023123` | `< 4.8e-07` | **PASSED** |
| Shoulder Abduction | `2` | `0.008421` | `0.008421` | `< 4.8e-07` | **PASSED** |
| Shoulder Circumduction | `3` | `0.016025` | `0.016025` | `< 4.2e-07` | **PASSED** |
| Shoulder External Rotation | `4` | `0.003431` | `0.003431` | `< 4.8e-07` | **PASSED** |

### C. Physical iPhone 15 Pro Max Verification
* **Device:** iPhone 15 Pro Max (`iPhone16,2`), iOS 18.x
* **CoreDevice ID:** `D73002BD-85FC-5461-BA68-82A6E7B7EDDE`
* **Installation:** App installed successfully via `xcrun devicectl device install app`.
* **Execution:** App launched and runs actively as PID 3964.
* **Backend & Auth:** Reconnected to FastAPI on `192.168.1.108:8000`, restored persistent patient session with 200 OK responses.
* **Integrity:** Zero disruption to live camera feed, Apple Vision pose tracking, calibration, or white/red AR skeleton overlays.
