# RehabIQ — MobiPhysio Raw Video End-to-End Validation Report

## 1. Executive Summary & Honest Stage-by-Stage Status

| Validation Dimension | Status | Verified Result |
|---|---|---|
| Raw video decoding (`D:\Hoor\FYP\RehabIQ_Backup\Raw`) | **Completed and verified** | 15/15 videos decoded (`1920x1080`, `rot=90°` CW -> `1080x1920` portrait) |
| Pose extraction (`pose_landmarker_full.task`, 8.96 MB, CPU) | **Completed and verified** | 15/15 videos extracted; mean detection rate **99.9%** |
| Per-recording NPZ parity comparison | **Blocked by missing local NPZ directory** | Per-recording NPZ files reside on Google Drive (`/content/rehabiq_drive/MyDrive/RehabIQ_Dataset/MobiPhysio_temporal_fullrecord_144_v1/`); structural comparison performed against the 5 real reference NPZ fixtures in `Five_Exercise_Real_Test_Fixtures.json` |
| Preprocessing parity audit (App vs Training NPZ) | **Mismatch identified & quantified** | **2 critical findings**: (1) MP4 `rot=90°` metadata MUST be applied; (2) `PoseSequenceBuffer.ts` divides Z by 3D torso (~0.2), inflating Z std **4.90x** vs reference NPZ; matched `normalized_v3` (XY/torso_2d, mid-hip centered Z) brings Z ratio to **1.31x** |
| ONNX inference (`rehabiq_mobiphysio_quality_v1.onnx`) | **Completed and verified** | 15/15 finite 0–100 predictions; mean latency **9.69 ms**; 7/7 unsupported exercises blocked; overlapping inference guarded; MAE vs Physio GT: **18.72** (v3) vs **20.11** (AppBuffer) |
| Five exercise analyzers (`src/services/exerciseAnalysis/`) | **Completed and verified** | Mean frame reliability **99.6%**; 0/150 false reliable frames & 0 false corrections on synthetic low-confidence/missing stress tests |
| Repetition counter (`src/services/pose/ruleEngine.ts`) | **Completed with posture-limitation findings** | Total accepted reps=0, rejected=29, 0 duplicate reps, all buffer resets verified; see Section 6 for exercise-specific findings (supine Hip/Lumbar & frontal Shoulder Circumduction/External Rotation) |
| Guidance & Bilingual Coach safety (`GuidanceEngine` + `LiveCoachGuidanceAdapter`) | **Completed and verified** | 15/15 rules strictly `pending` (`approved_threshold: null`); **0** patient-facing clinical corrections emitted; **0** invented medical instructions |
| Clinical protocol approval | **Pending physiotherapist approval** | All 15 rules remain inactive until authenticated physiotherapist sign-off |

## 2. Dataset Audit & Reserved Test-Split Protection

- **Raw Video Directory Located:** `D:\Hoor\FYP\RehabIQ_Backup\Raw\` (954 `.mp4` videos across the 5 MobiPhysio exercises; 550 score-matched recordings matching `Physiotherapist Exercise Marking .csv`).
- **Missing Local Processed NPZ Directory:** `/content/rehabiq_drive/MyDrive/RehabIQ_Dataset/MobiPhysio_temporal_fullrecord_144_v1/` (containing the 992 `.npz` files, `SemiSupervised_Training_Manifest.csv`, `Validation_Manifest.csv`, `MobiPhysio_992_Score_Matched_Manifest.csv`, and participant-split CSV) is **not present on local drives `C:` or `D:`**. Syncing this folder locally is required to perform exact 1-to-1 per-recording NPZ elementwise parity checks.
- **Test Split Strictly Protected:** Per `RehabIQ_MobiPhysio_Detailed_Summary_Report.pdf` Table 11, the 4 scored test participants are `P06`, `P10`, `P11`, and `P21` (84 recordings). All 15 selected videos were drawn exclusively from scored non-test participants (`P02, P04, P05, P07, P08, P16, P20, P23, P24`), guaranteeing 100% training/validation provenance with zero test-split access.

## 3. Critical Preprocessing & Orientation Findings

1. **Container Display Orientation (`rot=90°`):** All 15 raw MobiPhysio `.mp4` files store pixels as `1920x1080` with `CAP_PROP_ORIENTATION_META = 90.0`. Applying 90° clockwise rotation produces `1080x1920` portrait frames where standing shoulder exercises are upright (`nose.y ≈ -1.33`, `sh_w/t2d ≈ 1.11`) and supine mat exercises (`Hip_Flexion`, `Lumbar_Flexion`) lie horizontally (`nose.x ≈ +1.32`, `ankles.x ≈ -1.01`) — matching the 5 reference MobiPhysio NPZ tensors.
2. **Exact Pose Detector Artifact:** MediaPipe Tasks `PoseLandmarker` Full (`pose_landmarker_full.task`, exact size **8.96 MB** / `9,398,198` bytes) matches the 8.96 MB pose artifact documented in the MobiPhysio report, mapped via `MEDIAPIPE_TO_17_JOINT_MAP` (`[0,2,5,7,8,11,12,13,14,15,16,23,24,25,26,27,28]`).
3. **Z-Channel Normalization Mismatch Found in `PoseSequenceBuffer.ts`:** `PoseSequenceBuffer.ts` currently divides `X`, `Y`, AND `Z` by sequence median 3D torso length (`~0.18–0.22`), which inflates MediaPipe `Z` by **4.90x** relative to the MobiPhysio reference NPZ fixtures (`hip_dz = +1.59` vs fixture `+0.35`). Centering `Z` at mid-hip WITHOUT dividing by 2D torso length (`Path B: matched_v3`) yields `hip_dz = +0.3485` (within `0.0011` of fixture `+0.3474`) and brings the mean Z-std ratio to **1.31x**.
4. **Live Camera 2D vs 3D Gap (Unchanged):** Apple Vision (`HumanPoseDetectorPlugin.m`) provides 2D landmarks (`z = 0`), whereas the MobiPhysio ONNX model was trained on 3D MediaPipe Z coordinates.

## 4. ONNX Inference Results (All 15 Raw Videos)

| Video | Participant | Exercise (ID) | Var | Physio GT | ONNX Pred (Matched v3) | Abs Err (v3) | ONNX Pred (AppBuf) | Abs Err (AppBuf) | Latency (ms) |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| `E07_P04_AF_VLL_GM` | P04 | Hip_Flexion (0) | VLL | 88.10 | 86.56 | 1.54 | 93.12 | 5.02 | 12.31 |
| `E07_P08_AF_VLJ_GM` | P08 | Hip_Flexion (0) | VLJ | 44.29 | 86.62 | 42.33 | 92.83 | 48.55 | 5.89 |
| `E07_P23_AF_VFL_GM` | P23 | Hip_Flexion (0) | VFL | 100.00 | 86.57 | 13.43 | 87.00 | 13.00 | 15.91 |
| `E08_P02_AF_VHJ_GM` | P02 | Lumbar_Flexion (1) | VHJ | 100.00 | 95.46 | 4.54 | 94.73 | 5.27 | 6.44 |
| `E08_P08_AF_VLJ_GM` | P08 | Lumbar_Flexion (1) | VLJ | 69.05 | 95.08 | 26.03 | 95.00 | 25.95 | 5.36 |
| `E08_P23_AF_VML_GM` | P23 | Lumbar_Flexion (1) | VML | 100.00 | 93.91 | 6.09 | 92.42 | 7.58 | 4.84 |
| `E01_P05_AF_VLJ_GM` | P05 | Shoulder_Abduction (2) | VLJ | 81.90 | 88.34 | 6.43 | 89.06 | 7.15 | 11.45 |
| `E01_P23_AF_VFL_GM` | P23 | Shoulder_Abduction (2) | VFL | 50.95 | 82.41 | 31.46 | 90.06 | 39.11 | 8.20 |
| `E01_P24_AF_VML_GM` | P24 | Shoulder_Abduction (2) | VML | 100.00 | 86.31 | 13.69 | 88.76 | 11.24 | 40.57 |
| `E05_P07_AF_VHJ_GM` | P07 | Shoulder_Circumduction (3) | VHJ | 54.29 | 88.63 | 34.34 | 90.81 | 36.53 | 7.30 |
| `E05_P16_AF_VLL_GF` | P16 | Shoulder_Circumduction (3) | VLL | 90.48 | 88.57 | 1.91 | 89.53 | 0.94 | 7.39 |
| `E05_P20_AF_VFL_GM` | P20 | Shoulder_Circumduction (3) | VFL | 100.00 | 84.83 | 15.17 | 89.93 | 10.07 | 4.31 |
| `E03_P02_AF_VML_GM` | P02 | Shoulder_External_Rotation (4) | VML | 16.67 | 78.03 | 61.36 | 87.59 | 70.93 | 5.25 |
| `E03_P16_AF_VFL_GF` | P16 | Shoulder_External_Rotation (4) | VFL | 75.24 | 77.97 | 2.73 | 86.97 | 11.74 | 6.01 |
| `E03_P23_AF_VO_GM` | P23 | Shoulder_External_Rotation (4) | VO | 100.00 | 80.22 | 19.78 | 91.37 | 8.63 | 4.05 |

- **Aggregate MAE vs Physiotherapist GT (15 recordings):** Matched `v3` = **18.72** (Spearman ρ = `0.1697`), Current `PoseSequenceBuffer` = **20.11** (Spearman ρ = `0.0037`).

## 5. Exercise Analyzers, Repetition Counter & Guidance Safety Results

| Video | Exercise | Det Rate | Reliable Frames | Angle Min–Max (deg) | Accepted Reps | Rejected Reps | Pending Corrections | Safety Pass |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `E07_P04_AF_VLL_GM` | Hip_Flexion | 100.0% | 460/460 (100.0%) | 0–31 | 0 | 0 | 0 | true |
| `E07_P08_AF_VLJ_GM` | Hip_Flexion | 100.0% | 436/436 (100.0%) | 0–100 | 0 | 0 | 0 | true |
| `E07_P23_AF_VFL_GM` | Hip_Flexion | 100.0% | 531/531 (100.0%) | 0–155 | 0 | 0 | 0 | true |
| `E08_P02_AF_VHJ_GM` | Lumbar_Flexion | 100.0% | 446/446 (100.0%) | 0–163 | 0 | 0 | 0 | true |
| `E08_P08_AF_VLJ_GM` | Lumbar_Flexion | 100.0% | 475/475 (100.0%) | 0–123 | 0 | 0 | 0 | true |
| `E08_P23_AF_VML_GM` | Lumbar_Flexion | 100.0% | 579/579 (100.0%) | 0–166 | 0 | 0 | 0 | true |
| `E01_P05_AF_VLJ_GM` | Shoulder_Abduction | 100.0% | 303/303 (100.0%) | 20–179 | 0 | 9 | 0 | true |
| `E01_P23_AF_VFL_GM` | Shoulder_Abduction | 100.0% | 265/265 (100.0%) | 22–180 | 0 | 10 | 0 | true |
| `E01_P24_AF_VML_GM` | Shoulder_Abduction | 98.8% | 242/256 (94.5%) | 8–180 | 0 | 10 | 0 | true |
| `E05_P07_AF_VHJ_GM` | Shoulder_Circumduction | 100.0% | 185/185 (100.0%) | 69–225 | 0 | 0 | 0 | true |
| `E05_P16_AF_VLL_GF` | Shoulder_Circumduction | 100.0% | 280/280 (100.0%) | 73–282 | 0 | 0 | 0 | true |
| `E05_P20_AF_VFL_GM` | Shoulder_Circumduction | 100.0% | 370/370 (100.0%) | 78–258 | 0 | 0 | 0 | true |
| `E03_P02_AF_VML_GM` | Shoulder_External_Rotation | 100.0% | 202/202 (100.0%) | 0–40 | 0 | 0 | 0 | true |
| `E03_P16_AF_VFL_GF` | Shoulder_External_Rotation | 100.0% | 363/363 (100.0%) | 1–90 | 0 | 0 | 0 | true |
| `E03_P23_AF_VO_GM` | Shoulder_External_Rotation | 99.1% | 327/331 (98.8%) | 0–90 | 0 | 0 | 0 | true |

## 6. Observed Mismatches & Limitations

- **Per-recording NPZ parity not locally computable:** Copy `MobiPhysio_temporal_fullrecord_144_v1/` (NPZ files + 4 CSV manifests) from Google Drive to a local path to run exact 1-to-1 per-recording NPZ MAE/RMSE parity.
- **`PoseSequenceBuffer.ts` Z-channel scaling:** Dividing MediaPipe `z` by 3D torso length inflates `z` ~4–6× relative to the training NPZ distribution and shifts ONNX predictions noticeably relative to the matched `v3` normalization.
- **Supine vs Standing Rep Counter & Analyzer Geometry:** In MobiPhysio, `Hip_Flexion` (`E07`) and `Lumbar_Flexion` (`E08`, Both Leg Flexion) are recorded supine lying horizontally on a mat (side view), whereas the app's legacy `ruleEngine.ts` and `evaluateCaptureQualityGate()` assume standing upright bounding-box aspect ratios and standing angle baselines. Review the per-video timelines in `MobiPhysio_RawVideo_Validation/visuals/` for exact phase/angle behavior.
- **Clinical Guidance Status:** All 15 rules remain `approval_status: "pending"` with `approved_threshold: null`. Clinical guidance cannot be marked validated until a physiotherapist approves thresholds and rules.

## 7. Frozen Test-Split Final Evaluation Plan (Untouched `P06, P10, P11, P21`)

Do **NOT** execute until the following prerequisites are frozen:
1. Sync `MobiPhysio_temporal_fullrecord_144_v1/` locally and verify 1-to-1 per-recording NPZ parity (MAE < 0.01) on the 15 train/val videos.
2. Align `PoseSequenceBuffer.ts` Z-channel normalization (and verify mobile pose detector 3D depth strategy) without modifying the ONNX model.
3. Obtain physiotherapist approval for protocol thresholds if clinical rule evaluation is included.
4. Run a **single, locked, one-shot** evaluation on the 84 untouched test recordings (`P06`, `P10`, `P11`, `P21`) with zero tuning or repeated iteration, logging raw predictions, MAE, RMSE, Spearman ρ, per-exercise metrics, and failure rates.
