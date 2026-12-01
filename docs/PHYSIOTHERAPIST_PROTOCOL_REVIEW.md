# RehabIQ MobiPhysio — Physiotherapist Clinical Protocol Review & Sign-Off Sheet

> **CLINICAL GOVERNANCE NOTICE:** This document is strictly for physiotherapist review and manual clinical sign-off. No clinical threshold, severity, or rule is automatically approved or activated by the software. All 15 rules across the 5 MobiPhysio protocols remain `approval_status: "pending"` and inactive until an authenticated physiotherapist supplies and signs off on the required values via `POST /api/v1/therapist/protocols/{exercise_id}/approve`.

---

## Governance & Approval Metadata (Required Per Protocol Version)

- **Approving Physiotherapist Name & License/ID:** `___________________________` (`therapist_id`)
- **Organization / Clinic:** `___________________________`
- **Target Protocol Version (e.g., `1.1.0`):** `___________________________`
- **Approval Date:** `___________________________`

---

## 1. Hip Flexion (`exercise_id: 5` | `onnx_exercise_id: 0` | `proto-mobiphysio-hip-flexion`)

| Field | Current Draft / Project Text | Physiotherapist Review & Required Input |
|---|---|---|
| **Clinical purpose (EN/UR)** | *Pending (`null`)* | Supply approved clinical indication/purpose in EN & UR. |
| **Starting position** | Stand sideways to the camera holding a stable surface for balance if needed. | Confirm or revise EN/UR wording. |
| **Acceptable range of motion** | `target_range_deg: null`, `min_valid_rep_range_deg: null`, `rest_angle_deg: null` | Specify approved target ROM (°), minimum valid rep ROM (°), rest baseline (°). |
| **Movement speed limits** | `max_safe_speed_deg_per_sec: null` | Specify max safe angular velocity (°/s) or mark N/A. |
| **Rule `HF_TRUNK_INCLINATION`** | Measurement: `trunk_inclination_deg > threshold` (`null`) | Supply max trunk inclination (°), severity (`info`/`mild`/`moderate`/`stop_session`), pause/review flags, approve wording: *"Keep your upper body tall. Avoid leaning backward as your knee rises."* / Urdu. |
| **Rule `HF_INSUFFICIENT_ROM`** | Measurement: `hip_flexion_angle_deg < threshold` (`null`) | Supply minimum hip flexion (°), severity, approve wording. |
| **Rule `HF_FAST_PACE`** | Measurement: `angular_velocity_deg_per_sec > threshold` (`null`) | Supply max speed (°/s), severity, approve wording. |
| **Stop conditions** | `STOP_PAIN_DISCOMFORT` (pending) | Confirm pain/discomfort stop threshold and escalation criteria. |
| **Breathing guidance** | *Pending (`null`)* | Supply approved EN/UR breathing cue or leave `null`. |
| **Easier variation / regression** | *Pending (`null`)* | Supply approved EN/UR regression (e.g. seated/supported) or leave `null`. |

---

## 2. Lumbar Flexion (`exercise_id: 10` | `onnx_exercise_id: 1` | `proto-mobiphysio-lumbar-flexion`)

| Field | Current Draft / Project Text | Physiotherapist Review & Required Input |
|---|---|---|
| **Clinical purpose (EN/UR)** | *Pending (`null`)* | Supply approved clinical purpose in EN & UR. |
| **Starting position** | Stand sideways to the camera with feet hip-width apart and knees soft. | Confirm or revise EN/UR wording. |
| **Acceptable range of motion** | `target_range_deg: null`, `min_valid_rep_range_deg: null`, `rest_angle_deg: null` | Specify safe target flexion (°), minimum rep flexion (°), upright baseline (°). |
| **Movement speed limits** | `max_safe_speed_deg_per_sec: null` | Specify max gentle spinal flexion speed (°/s). |
| **Rule `LF_EXCESSIVE_RANGE`** | Measurement: `lumbar_flexion_angle_deg > threshold` (`null`) | Supply max safe forward bend (°), severity, pause/review flags, approve wording. |
| **Rule `LF_KNEE_COMPENSATION`** | Measurement: `knee_flexion_angle_deg < threshold` (`null`) | Supply minimum permitted knee angle (°), severity, approve wording. |
| **Rule `LF_FAST_PACE`** | Measurement: `angular_velocity_deg_per_sec > threshold` (`null`) | Supply max speed (°/s), severity, approve wording. |
| **Stop conditions** | `STOP_SHARP_BACK_PAIN` (pending) | Confirm red-flag/radiating pain stop conditions. |
| **Breathing guidance** | *Pending (`null`)* | Supply approved EN/UR breathing cue or leave `null`. |
| **Easier variation / regression** | *Pending (`null`)* | Supply approved EN/UR regression or leave `null`. |

---

## 3. Shoulder Abduction (`exercise_id: 1` | `onnx_exercise_id: 2` | `proto-mobiphysio-shoulder-abduction`)

| Field | Current Draft / Project Text | Physiotherapist Review & Required Input |
|---|---|---|
| **Clinical purpose (EN/UR)** | *Pending (`null`)* | Supply approved clinical purpose in EN & UR. |
| **Starting position** | Stand upright facing the camera with your arms resting comfortably at your sides. | Confirm or revise EN/UR wording. |
| **Acceptable range of motion** | `target_range_deg: null`, `min_valid_rep_range_deg: null`, `rest_angle_deg: null` | Specify approved target abduction (°), minimum rep abduction (°), rest angle (°). |
| **Movement speed limits** | `max_safe_speed_deg_per_sec: null` | Specify max safe lifting/lowering speed (°/s) or N/A. |
| **Rule `SA_TRUNK_LEAN`** | Measurement: `trunk_inclination_deg > threshold` (`null`) | Supply max lateral trunk lean (°), severity, pause/review flags, approve wording. |
| **Rule `SA_SHOULDER_HIKING`** | Measurement: `shoulder_hiking_tilt_deg > threshold` (`null`) | Supply max shoulder tilt (°), severity, pause/review flags, approve wording. |
| **Rule `SA_ELBOW_BENT`** | Measurement: `elbow_extension_angle_deg < threshold` (`null`) | Supply min elbow extension (°), severity, approve wording. |
| **Stop conditions** | `STOP_SHOULDER_IMPINGEMENT_PAIN` (pending) | Confirm impingement/pinching stop conditions. |
| **Breathing guidance** | *Pending (`null`)* | Supply approved EN/UR breathing cue or leave `null`. |
| **Easier variation / regression** | *Pending (`null`)* | Supply approved EN/UR regression or leave `null`. |

---

## 4. Shoulder Circumduction (`exercise_id: 3` | `onnx_exercise_id: 3` | `proto-mobiphysio-shoulder-circumduction`)

| Field | Current Draft / Project Text | Physiotherapist Review & Required Input |
|---|---|---|
| **Clinical purpose (EN/UR)** | *Pending (`null`)* | Supply approved clinical purpose in EN & UR. |
| **Starting position** | Stand tall with feet shoulder-width apart, arms hanging freely. | Confirm or revise EN/UR wording. |
| **Acceptable range of motion** | `target_range_deg: null`, `min_valid_rep_range_deg: null`, `rest_angle_deg: null` | Specify approved circle excursion / radius bounds. |
| **Movement speed limits** | `max_safe_speed_deg_per_sec: null` | Specify max safe angular sweep speed (°/s). |
| **Rule `SC_TRUNK_SWAY`** | Measurement: `trunk_inclination_deg > threshold` (`null`) | Supply max trunk sway (°), severity, pause/review flags, approve wording. |
| **Rule `SC_SHOULDER_HIKING`** | Measurement: `shoulder_hiking_tilt_deg > threshold` (`null`) | Supply max shoulder tilt (°), severity, approve wording. |
| **Rule `SC_FAST_PACE`** | Measurement: `angular_velocity_deg_per_sec > threshold` (`null`) | Supply max circular speed (°/s), severity, approve wording. |
| **Stop conditions** | `STOP_JOINT_PINCHING` (pending) | Confirm joint pinching/sharp pain stop conditions. |
| **Breathing guidance** | *Pending (`null`)* | Supply approved EN/UR breathing cue or leave `null`. |
| **Easier variation / regression** | *Pending (`null`)* | Supply approved EN/UR regression or leave `null`. |

---

## 5. Shoulder External Rotation (`exercise_id: 2` | `onnx_exercise_id: 4` | `proto-mobiphysio-shoulder-external-rotation`)

| Field | Current Draft / Project Text | Physiotherapist Review & Required Input |
|---|---|---|
| **Clinical purpose (EN/UR)** | *Pending (`null`)* | Supply approved clinical purpose in EN & UR. |
| **Starting position** | Stand or sit upright facing the camera with your elbow bent at 90 degrees against your ribs. | Confirm or revise EN/UR wording. |
| **Acceptable range of motion** | `target_range_deg: null`, `min_valid_rep_range_deg: null`, `rest_angle_deg: null` | Specify approved external rotation target (°), min rep range (°), rest angle (°). |
| **Movement speed limits** | `max_safe_speed_deg_per_sec: null` | Specify max safe rotation/return speed (°/s). |
| **Rule `SER_ELBOW_DRIFT`** | Measurement: `elbow_trunk_drift_norm > threshold` (`null`) | Supply max elbow-to-trunk drift ratio, severity, pause/review flags, approve wording. |
| **Rule `SER_TRUNK_LEAN`** | Measurement: `trunk_inclination_deg > threshold` (`null`) | Supply max trunk inclination (°), severity, approve wording. |
| **Rule `SER_FAST_RETURN`** | Measurement: `angular_velocity_deg_per_sec > threshold` (`null`) | Supply max angular return speed (°/s), severity, approve wording. |
| **Stop conditions** | `STOP_ROTATOR_CUFF_PAIN` (pending) | Confirm rotator cuff/anterior shoulder pain stop conditions. |
| **Breathing guidance** | *Pending (`null`)* | Supply approved EN/UR breathing cue or leave `null`. |
| **Easier variation / regression** | *Pending (`null`)* | Supply approved EN/UR regression or leave `null`. |
