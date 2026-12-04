"""
RehabIQ FastAPI Backend — MobiPhysio v2 Biomechanical Assessment Service
=========================================================================
Pure-NumPy (zero sklearn dependency) inference service loading the deployed
MobiPhysio v2 JSON artifacts from `model/mobiphysio_v2/` for all 5 exercises:
  - E01: Shoulder_Abduction (App ID 1)
  - E03: Shoulder_External_Rotation (App ID 2)
  - E05: Shoulder_Circumduction (App ID 3)
  - E07: Hip_Flexion (App ID 5, supine)
  - E08: Lumbar_Flexion (App ID 10, supine both-leg flexion)

Returns standardized Correct / Incorrect classification (matching REHAB24-6),
companion 0-100 EAAQ score, 7-item EAAQ (PF1-PF4, CF1-CF3) breakdown, and full
original MobiPhysio paper & physiotherapist annotations.
"""

import json
import os
from typing import Any, Dict, List, Optional

import numpy as np

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_MOBIPHYSIO_V2_DIR = os.path.join(PROJECT_ROOT, "model", "mobiphysio_v2")

MOBIPHYSIO_PAPER_CITATION = (
    "Iqbal, M. T. B., Mostafa, M., et al. (2026). MobiPhysio: A 2D Video Dataset "
    "of Physiotherapy Exercises for AI-Driven Assessment and Monitoring. "
    "Data in Brief (Elsevier). doi:10.7910/DVN/XSI0QN"
)

MOBIPHYSIO_V2_PAPER_ANNOTATIONS: Dict[str, Dict[str, Any]] = {
    "Shoulder_Abduction": {
        "app_exercise_id": 1,
        "paper_exercise_code": "E01",
        "paper_exercise_name": "Shoulder Abduction",
        "posture_position": "standing",
        "camera_view": "Frontal; full upper body visible from head to hips with both arms unobstructed.",
        "citation": MOBIPHYSIO_PAPER_CITATION,
        "target_angles_deg": {"shoulder_abduction": 90, "elbow_extension": 170, "trunk_lean_max": 12},
        "eaaq_primary_factors": [
            "PF1: Smooth, unhurried lateral raise and lowering tempo.",
            "PF2: Complete full repetitions returning cleanly to the neutral starting position.",
            "PF3: Achieve prescribed shoulder abduction range of motion (~90°–120°).",
            "PF4: Keep the arm moving strictly in the frontal/coronal plane with elbow straight.",
        ],
        "eaaq_control_factors": [
            "CF1: Maintain an upright spine with zero lateral trunk lean.",
            "CF2: Keep the shoulder depressed — avoid shrugging/hiking toward the ear.",
            "CF3: Controlled concentric and eccentric deceleration with no jerky drop.",
        ],
    },
    "Shoulder_External_Rotation": {
        "app_exercise_id": 2,
        "paper_exercise_code": "E03",
        "paper_exercise_name": "Shoulder External Rotation",
        "posture_position": "standing",
        "camera_view": "Frontal or slight oblique; keep shoulders, elbows tucked at ribs, and forearms visible.",
        "citation": MOBIPHYSIO_PAPER_CITATION,
        "target_angles_deg": {"external_rotation": 60, "elbow_flexion": 90, "trunk_lean_max": 10},
        "eaaq_primary_factors": [
            "PF1: Deliberate, controlled outward rotation and return.",
            "PF2: Complete each rotation cycle back to neutral abdominal alignment.",
            "PF3: Reach target outward forearm rotation (~45°–65°) without forcing.",
            "PF4: Rotate strictly around the upper-arm axis while maintaining ~90° elbow flexion.",
        ],
        "eaaq_control_factors": [
            "CF1: Keep the elbow pinned against the ribcage — do not abduct the upper arm.",
            "CF2: Avoid twisting or leaning the torso to simulate extra rotation.",
            "CF3: Keep the wrist neutral and shoulders relaxed down away from ears.",
        ],
    },
    "Shoulder_Circumduction": {
        "app_exercise_id": 3,
        "paper_exercise_code": "E05",
        "paper_exercise_name": "Shoulder Circumduction",
        "posture_position": "standing",
        "camera_view": "Frontal; full arm swing arc visible from head to hips.",
        "citation": MOBIPHYSIO_PAPER_CITATION,
        "target_angles_deg": {"shoulder_arc": 110, "elbow_extension": 165, "trunk_lean_max": 12},
        "eaaq_primary_factors": [
            "PF1: Consistent circular rhythm across every loop.",
            "PF2: Complete full 360° circumduction arcs cleanly.",
            "PF3: Maintain wide, even circular radius (~90°–135°).",
            "PF4: Trace a continuous smooth circle rather than square or jerky segments.",
        ],
        "eaaq_control_factors": [
            "CF1: Stabilize trunk and hips — avoid body sway or rotation.",
            "CF2: Keep shoulder blades depressed and avoid neck shrugging.",
            "CF3: Maintain soft-straight elbow (~155°–180°) throughout the arc.",
        ],
    },
    "Hip_Flexion": {
        "app_exercise_id": 5,
        "paper_exercise_code": "E07",
        "paper_exercise_name": "Supine Hip Flexion",
        "posture_position": "supine",
        "camera_view": "Side profile on mat; shoulders, hips, knees, and ankles fully visible.",
        "citation": MOBIPHYSIO_PAPER_CITATION,
        "target_angles_deg": {"hip_flexion": 85, "knee_extension": 165, "torso_mat_tilt_max": 18},
        "eaaq_primary_factors": [
            "PF1: Slow, controlled straight-leg lift and lowering onto the mat.",
            "PF2: Complete each lift and lower fully before starting the next rep.",
            "PF3: Achieve prescribed hip flexion range (~70°–95°).",
            "PF4: Lift in a straight sagittal line with knee extended.",
        ],
        "eaaq_control_factors": [
            "CF1: Keep lower back, shoulders, and pelvis grounded on the mat.",
            "CF2: Keep the resting opposite leg relaxed and steady.",
            "CF3: Prevent uncontrolled heel drop during eccentric return.",
        ],
    },
    "Lumbar_Flexion": {
        "app_exercise_id": 10,
        "paper_exercise_code": "E08",
        "paper_exercise_name": "Both Leg Flexion (Supine Knee-to-Chest)",
        "posture_position": "supine",
        "camera_view": "Side profile on mat; full supine body from shoulders to ankles visible.",
        "citation": MOBIPHYSIO_PAPER_CITATION,
        "target_angles_deg": {"lumbar_hip_flexion": 90, "knee_tuck": 95, "bilateral_asymmetry_max": 20},
        "eaaq_primary_factors": [
            "PF1: Gentle, unhurried pull of both knees toward the chest.",
            "PF2: Complete full bilateral tuck and controlled return to mat.",
            "PF3: Reach comfortable lumbar flexion ROM (~75°–110°).",
            "PF4: Move both knees together symmetrically.",
        ],
        "eaaq_control_factors": [
            "CF1: Keep head, neck, and upper shoulders relaxed flat on the mat.",
            "CF2: Avoid bouncing or jerking the pelvis at the top of the tuck.",
            "CF3: Exhale gently as knees tuck in; never hold breath.",
        ],
    },
}

APP_ID_TO_EXERCISE_KEY: Dict[int, str] = {
    1: "Shoulder_Abduction",
    2: "Shoulder_External_Rotation",
    3: "Shoulder_Circumduction",
    5: "Hip_Flexion",
    10: "Lumbar_Flexion",
}


def _angle_3pts_2d(a: np.ndarray, b: np.ndarray, c: np.ndarray, eps: float = 1e-6) -> np.ndarray:
    v1 = a - b
    v2 = c - b
    n1 = np.linalg.norm(v1, axis=-1) + eps
    n2 = np.linalg.norm(v2, axis=-1) + eps
    cos_val = np.clip(np.sum(v1 * v2, axis=-1) / (n1 * n2), -1.0, 1.0)
    return (np.arccos(cos_val) / np.pi).astype(np.float32)


def _angle_with_vertical_2d(v: np.ndarray, eps: float = 1e-6) -> np.ndarray:
    nv = np.linalg.norm(v, axis=-1) + eps
    return (np.arccos(np.clip(v[..., 1] / nv, -1.0, 1.0)) / np.pi).astype(np.float32)


def _smooth_1d(sig: np.ndarray, win: int = 5) -> np.ndarray:
    if len(sig) < win or win < 3:
        return sig.astype(np.float32)
    kernel = np.ones(win, dtype=np.float32) / float(win)
    pad = win // 2
    padded = np.pad(sig.astype(np.float32), (pad, pad), mode="edge")
    return np.convolve(padded, kernel, mode="valid")


def _detect_rep_metrics(sig: np.ndarray, times_sec: np.ndarray, invert: bool = False) -> np.ndarray:
    s = _smooth_1d(-sig if invert else sig, win=5)
    T = len(s)
    dur = float(max(times_sec[-1] - times_sec[0], 1e-3))
    s_min = float(np.percentile(s, 5))
    s_max = float(np.percentile(s, 95))
    amp = max(s_max - s_min, 1e-4)

    thresh_high = s_min + 0.55 * amp
    thresh_low = s_min + 0.30 * amp
    min_sep_frames = max(3, int(round(0.7 * T / max(dur, 1.0))))

    peaks: List[int] = []
    in_peak = False
    cur_best_idx = -1
    cur_best_val = -1e9
    for t in range(1, T - 1):
        val = float(s[t])
        if not in_peak:
            if val >= thresh_high:
                in_peak = True
                cur_best_idx = t
                cur_best_val = val
        else:
            if val > cur_best_val:
                cur_best_idx = t
                cur_best_val = val
            if val <= thresh_low:
                if not peaks or (cur_best_idx - peaks[-1]) >= min_sep_frames:
                    peaks.append(cur_best_idx)
                in_peak = False
                cur_best_idx = -1
                cur_best_val = -1e9
    if in_peak and cur_best_idx >= 0:
        if not peaks or (cur_best_idx - peaks[-1]) >= min_sep_frames:
            peaks.append(cur_best_idx)

    n_reps = float(len(peaks))
    reps_per_min = n_reps / (dur / 60.0) if dur > 0.5 else 0.0

    if len(peaks) >= 2:
        peak_times = times_sec[peaks]
        intervals = np.diff(peak_times)
        mean_rep_dur = float(np.mean(intervals))
        std_rep_dur = float(np.std(intervals))
        cv_rep_dur = std_rep_dur / (mean_rep_dur + 1e-4)
    elif len(peaks) == 1:
        mean_rep_dur = dur
        std_rep_dur = 0.0
        cv_rep_dur = 0.0
    else:
        mean_rep_dur = dur
        std_rep_dur = 0.0
        cv_rep_dur = 1.0

    if len(peaks) >= 1:
        peak_vals = s[peaks]
        mean_peak = float(np.mean(peak_vals))
        min_peak = float(np.min(peak_vals))
        std_peak = float(np.std(peak_vals))
        mid_k = max(1, len(peak_vals) // 2)
        fatigue_drop = float(np.mean(peak_vals[mid_k:]) - np.mean(peak_vals[:mid_k]))
    else:
        mean_peak = s_max
        min_peak = s_min
        std_peak = 0.0
        fatigue_drop = 0.0

    hold_frac = float(np.mean(s >= (s_min + 0.75 * amp)))
    active_frac = float(np.mean(s >= (s_min + 0.25 * amp)))

    centered = s - float(np.mean(s))
    fft_mag = np.abs(np.fft.rfft(centered))
    if len(fft_mag) > 2:
        ac_energy = float(np.sum(fft_mag[1:] ** 2)) + 1e-8
        peak_power_ratio = float(np.max(fft_mag[1:] ** 2) / ac_energy)
    else:
        peak_power_ratio = 0.0

    return np.array(
        [
            n_reps,
            reps_per_min,
            mean_rep_dur,
            std_rep_dur,
            cv_rep_dur,
            mean_peak,
            min_peak,
            std_peak,
            fatigue_drop,
            hold_frac,
            active_frac,
            peak_power_ratio,
        ],
        dtype=np.float32,
    )


def extract_frame_kinematics(pose_tx17x4: np.ndarray, timestamps_ms: np.ndarray) -> np.ndarray:
    P = np.asarray(pose_tx17x4, dtype=np.float32)
    T = P.shape[0]
    xy = P[:, :, :2]
    conf = P[:, :, 3]

    nose = xy[:, 0]
    l_ear, r_ear = xy[:, 3], xy[:, 4]
    l_sh, r_sh = xy[:, 5], xy[:, 6]
    l_el, r_el = xy[:, 7], xy[:, 8]
    l_wr, r_wr = xy[:, 9], xy[:, 10]
    l_hip, r_hip = xy[:, 11], xy[:, 12]
    l_kn, r_kn = xy[:, 13], xy[:, 14]
    l_an, r_an = xy[:, 15], xy[:, 16]

    mid_sh = 0.5 * (l_sh + r_sh)
    mid_hip = 0.5 * (l_hip + r_hip)
    mid_ear = 0.5 * (l_ear + r_ear)

    torso_vec = mid_sh - mid_hip
    torso_len = np.linalg.norm(torso_vec, axis=-1, keepdims=True) + 1e-6
    torso_u = torso_vec / torso_len
    perp_u = np.stack([-torso_u[:, 1], torso_u[:, 0]], axis=-1)
    if float(np.median(perp_u[:, 1])) > 0:
        perp_u = -perp_u

    l_sh_abd = _angle_3pts_2d(l_hip, l_sh, l_el)
    r_sh_abd = _angle_3pts_2d(r_hip, r_sh, r_el)
    l_arm_elev = _angle_3pts_2d(l_hip, l_sh, l_wr)
    r_arm_elev = _angle_3pts_2d(r_hip, r_sh, r_wr)
    l_elbow = _angle_3pts_2d(l_sh, l_el, l_wr)
    r_elbow = _angle_3pts_2d(r_sh, r_el, r_wr)

    l_wr_rel = (l_wr - l_sh) / torso_len
    r_wr_rel = (r_wr - r_sh) / torso_len
    l_wr_rad = np.linalg.norm(l_wr_rel, axis=-1)
    r_wr_rad = np.linalg.norm(r_wr_rel, axis=-1)

    l_forearm_dx = np.abs(l_wr[:, 0] - l_el[:, 0]) / (torso_len[:, 0])
    r_forearm_dx = np.abs(r_wr[:, 0] - r_el[:, 0]) / (torso_len[:, 0])
    l_forearm_dy = (l_el[:, 1] - l_wr[:, 1]) / (torso_len[:, 0])
    r_forearm_dy = (r_el[:, 1] - r_wr[:, 1]) / (torso_len[:, 0])
    l_el_tuck = np.abs(l_el[:, 0] - l_sh[:, 0]) / (torso_len[:, 0])
    r_el_tuck = np.abs(r_el[:, 0] - r_sh[:, 0]) / (torso_len[:, 0])

    max_sh_abd = np.maximum(l_sh_abd, r_sh_abd)
    min_sh_abd = np.minimum(l_sh_abd, r_sh_abd)
    max_arm_elev = np.maximum(l_arm_elev, r_arm_elev)
    arm_abd_asym = np.abs(l_sh_abd - r_sh_abd)
    elbow_asym = np.abs(l_elbow - r_elbow)
    max_forearm_dx = np.maximum(l_forearm_dx, r_forearm_dx)
    max_wr_y_above_sh = np.maximum(-l_wr_rel[:, 1], -r_wr_rel[:, 1])
    max_wr_rad = np.maximum(l_wr_rad, r_wr_rad)

    l_hip_ang = _angle_3pts_2d(l_sh, l_hip, l_kn)
    r_hip_ang = _angle_3pts_2d(r_sh, r_hip, r_kn)
    l_leg_ang = _angle_3pts_2d(l_sh, l_hip, l_an)
    r_leg_ang = _angle_3pts_2d(r_sh, r_hip, r_an)
    l_knee_ang = _angle_3pts_2d(l_hip, l_kn, l_an)
    r_knee_ang = _angle_3pts_2d(r_hip, r_kn, r_an)

    min_hip_ang = np.minimum(l_hip_ang, r_hip_ang)
    max_hip_ang = np.maximum(l_hip_ang, r_hip_ang)
    min_knee_ang = np.minimum(l_knee_ang, r_knee_ang)
    max_knee_ang = np.maximum(l_knee_ang, r_knee_ang)
    hip_asym = np.abs(l_hip_ang - r_hip_ang)
    knee_asym = np.abs(l_knee_ang - r_knee_ang)

    l_kn_lift = np.sum((l_kn - mid_hip) * perp_u, axis=-1) / (torso_len[:, 0])
    r_kn_lift = np.sum((r_kn - mid_hip) * perp_u, axis=-1) / (torso_len[:, 0])
    l_an_lift = np.sum((l_an - mid_hip) * perp_u, axis=-1) / (torso_len[:, 0])
    r_an_lift = np.sum((r_an - mid_hip) * perp_u, axis=-1) / (torso_len[:, 0])
    max_kn_lift = np.maximum(l_kn_lift, r_kn_lift)
    min_kn_lift = np.minimum(l_kn_lift, r_kn_lift)
    max_an_lift = np.maximum(l_an_lift, r_an_lift)
    min_an_lift = np.minimum(l_an_lift, r_an_lift)

    trunk_vert = _angle_with_vertical_2d(mid_hip - mid_sh)
    trunk_lat_lean = np.abs(torso_u[:, 0])
    shoulder_tilt = np.abs(l_sh[:, 1] - r_sh[:, 1]) / (torso_len[:, 0])
    hip_tilt = np.abs(l_hip[:, 1] - r_hip[:, 1]) / (torso_len[:, 0])
    neck_compress = np.linalg.norm(mid_ear - mid_sh, axis=-1) / (torso_len[:, 0])
    head_offset_x = np.abs(nose[:, 0] - mid_sh[:, 0]) / (torso_len[:, 0])
    mean_conf = np.mean(conf, axis=-1)

    static_42 = np.stack(
        [
            l_sh_abd, r_sh_abd, l_arm_elev, r_arm_elev, l_elbow, r_elbow,
            l_wr_rad, r_wr_rad, l_forearm_dx, r_forearm_dx, l_forearm_dy, r_forearm_dy,
            l_el_tuck, r_el_tuck, max_sh_abd, min_sh_abd, max_arm_elev, arm_abd_asym,
            elbow_asym, max_forearm_dx, max_wr_y_above_sh, max_wr_rad,
            l_hip_ang, r_hip_ang, l_leg_ang, r_leg_ang, l_knee_ang, r_knee_ang,
            min_hip_ang, max_hip_ang, min_knee_ang, max_knee_ang, hip_asym, knee_asym,
            max_kn_lift, min_kn_lift, max_an_lift, min_an_lift,
            trunk_vert, trunk_lat_lean, shoulder_tilt, hip_tilt,
        ],
        axis=-1,
    ).astype(np.float32)

    posture_4 = np.stack(
        [neck_compress, head_offset_x, mean_conf, np.abs(l_wr_rel[:, 0] - r_wr_rel[:, 0])],
        axis=-1,
    ).astype(np.float32)
    static_46 = np.concatenate([static_42, posture_4], axis=-1)

    times_sec = np.asarray(timestamps_ms, dtype=np.float64) / 1000.0
    dt = np.diff(times_sec)
    med_dt = float(np.median(dt[dt > 1e-4])) if np.any(dt > 1e-4) else (1.0 / 30.0)
    dt_safe = np.where(dt > 1e-4, dt, med_dt).astype(np.float32)[:, None]

    vel_idx = [14, 16, 4, 5, 19, 20, 28, 30, 34, 38]
    vel = np.zeros((T, len(vel_idx)), dtype=np.float32)
    vel[1:, :] = (static_46[1:, vel_idx] - static_46[:-1, vel_idx]) / dt_safe
    vel = np.clip(vel, -20.0, 20.0)

    return np.concatenate([static_46, vel], axis=-1).astype(np.float32)


def _circumduction_trajectory_features(pose_tx17x4: np.ndarray) -> np.ndarray:
    xy = pose_tx17x4[:, :, :2].astype(np.float32)
    mid_sh = 0.5 * (xy[:, 5] + xy[:, 6])
    mid_hip = 0.5 * (xy[:, 11] + xy[:, 12])
    tlen = float(np.median(np.linalg.norm(mid_sh - mid_hip, axis=-1))) + 1e-6

    feats = []
    for sh_i, wr_i in [(5, 9), (6, 10)]:
        rel = (xy[:, wr_i] - xy[:, sh_i]) / tlen
        dx = rel[:, 0] - np.mean(rel[:, 0])
        dy = rel[:, 1] - np.mean(rel[:, 1])
        r = np.sqrt(dx * dx + dy * dy)
        r_mean = float(np.mean(r))
        r_cv = float(np.std(r) / (r_mean + 1e-4))
        step_d = np.sqrt(np.diff(rel[:, 0]) ** 2 + np.diff(rel[:, 1]) ** 2)
        path_len = float(np.sum(step_d))
        ang = np.unwrap(np.arctan2(dy, dx))
        swept_turns = float(abs(ang[-1] - ang[0]) / (2.0 * np.pi))
        feats.append((r_mean, r_cv, path_len, swept_turns))

    if feats[0][2] >= feats[1][2]:
        active, passive = feats[0], feats[1]
    else:
        active, passive = feats[1], feats[0]
    return np.array(list(active) + list(passive), dtype=np.float32)


def extract_eaaq_tabular_features(
    pose_tx17x4: np.ndarray,
    timestamps_ms: np.ndarray,
    exercise: str,
    valid_ratio: float = 1.0,
) -> np.ndarray:
    P = np.asarray(pose_tx17x4, dtype=np.float32)
    T = P.shape[0]
    times_sec = np.asarray(timestamps_ms, dtype=np.float64) / 1000.0
    if len(times_sec) != T:
        times_sec = np.linspace(0.0, float(times_sec[-1] if len(times_sec) else T / 30.0), T)
    dur = float(max(times_sec[-1] - times_sec[0], 1e-3))

    seq = extract_frame_kinematics(P, timestamps_ms)

    q10, q50, q90 = np.percentile(seq, [10, 50, 90], axis=0)
    vmin = np.min(seq, axis=0)
    vmax = np.max(seq, axis=0)
    vmean = np.mean(seq, axis=0)
    vstd = np.std(seq, axis=0)
    dist_feats = np.concatenate([vmin, q10, q50, vmean, q90, vmax, vstd]).astype(np.float32)

    core16 = [14, 15, 16, 4, 5, 12, 13, 19, 20, 28, 29, 30, 34, 36, 38, 40]
    base_pose = np.mean(seq[: min(5, T), core16], axis=0, keepdims=True)
    delta = seq[:, core16] - base_pose
    delta_feats = np.concatenate(
        [
            np.percentile(delta, 95, axis=0) - np.percentile(delta, 5, axis=0),
            np.mean(np.abs(delta), axis=0),
            np.std(delta, axis=0),
        ]
    ).astype(np.float32)

    if exercise == "Shoulder_Abduction":
        rep_primary = _detect_rep_metrics(seq[:, 14], times_sec, invert=False)
        rep_secondary = _detect_rep_metrics(seq[:, 20], times_sec, invert=False)
    elif exercise == "Shoulder_External_Rotation":
        rep_primary = _detect_rep_metrics(seq[:, 19], times_sec, invert=False)
        rep_secondary = _detect_rep_metrics(seq[:, 14], times_sec, invert=False)
    elif exercise == "Shoulder_Circumduction":
        rep_primary = _detect_rep_metrics(seq[:, 20], times_sec, invert=False)
        rep_secondary = _detect_rep_metrics(seq[:, 14], times_sec, invert=False)
    elif exercise == "Hip_Flexion":
        rep_primary = _detect_rep_metrics(seq[:, 36], times_sec, invert=False)
        rep_secondary = _detect_rep_metrics(seq[:, 28], times_sec, invert=True)
    else:
        rep_primary = _detect_rep_metrics(seq[:, 34], times_sec, invert=False)
        rep_secondary = _detect_rep_metrics(seq[:, 30], times_sec, invert=True)

    vel_block = seq[:, 46:56]
    speed_mag = np.linalg.norm(vel_block, axis=-1)
    dt = np.diff(times_sec)
    med_dt = float(np.median(dt[dt > 1e-4])) if np.any(dt > 1e-4) else (1.0 / 30.0)
    dt_safe = np.where(dt > 1e-4, dt, med_dt).astype(np.float32)
    acc = np.diff(speed_mag) / dt_safe
    jerk = np.diff(acc) / dt_safe[1:] if len(acc) > 1 else np.zeros(1, dtype=np.float32)
    smooth_feats = np.array(
        [
            float(np.mean(speed_mag)),
            float(np.percentile(speed_mag, 90)),
            float(np.std(speed_mag)),
            float(np.mean(np.abs(acc))),
            float(np.percentile(np.abs(acc), 90)),
            float(np.mean(np.abs(jerk))),
            float(np.log1p(np.mean(jerk ** 2))),
            float(np.mean(speed_mag > 0.25)),
        ],
        dtype=np.float32,
    )

    circ_feats = _circumduction_trajectory_features(P)

    conf = P[:, :, 3]
    ctx_feats = np.array(
        [
            dur,
            float(np.log1p(dur)),
            float(valid_ratio),
            float(np.mean(conf)),
            float(np.min(conf)),
            float(np.std(conf)),
        ],
        dtype=np.float32,
    )

    out = np.concatenate(
        [dist_feats, delta_feats, rep_primary, rep_secondary, smooth_feats, circ_feats, ctx_feats]
    ).astype(np.float32)
    return np.nan_to_num(out, nan=0.0, posinf=0.0, neginf=0.0)


def _apply_expert_manifold_np(X_dom: np.ndarray, manifold: Optional[Dict[str, Any]]) -> np.ndarray:
    """Pure-NumPy (JS-identical) computation of the 4 Phase-2 expert-manifold distance features."""
    if manifold is None:
        return X_dom.astype(np.float32)
    n_post = int(manifold["n_posture_dims"])
    center = np.asarray(manifold["robust_center"], dtype=np.float64)
    scale = np.asarray(manifold["robust_scale"], dtype=np.float64)
    pca_mean = np.asarray(manifold["pca_mean"], dtype=np.float64)
    pca_comp = np.asarray(manifold["pca_components"], dtype=np.float64)
    centroid = np.asarray(manifold["expert_centroid"], dtype=np.float64)
    Pe = np.asarray(manifold["expert_pca_points"], dtype=np.float64)

    Z = np.clip((X_dom[:, :n_post].astype(np.float64) - center) / scale, -10.0, 10.0)
    P = (Z - pca_mean) @ pca_comp.T
    Z_rec = P @ pca_comp + pca_mean
    re = np.mean((Z - Z_rec) ** 2, axis=1)
    dc = np.linalg.norm(P - centroid[None, :], axis=1)
    ds = np.sort(np.linalg.norm(P[:, None, :] - Pe[None, :, :], axis=-1), axis=1)
    knn5 = ds[:, : min(5, ds.shape[1])].mean(axis=1)
    knn15 = ds[:, : min(15, ds.shape[1])].mean(axis=1)
    extra = np.stack([re, dc, knn5, knn15], axis=1).astype(np.float32)
    return np.concatenate([X_dom.astype(np.float32), extra], axis=1)


def _predict_json_classifier(X_raw: np.ndarray, artifact: Dict[str, Any]) -> np.ndarray:
    dom_idx = np.asarray(artifact["domain_feature_indices"], dtype=int)
    X_in = _apply_expert_manifold_np(X_raw[:, dom_idx], artifact.get("expert_manifold"))
    mu = np.asarray(artifact["scaler_mean"], dtype=np.float64)
    sc = np.asarray(artifact["scaler_scale"], dtype=np.float64)
    Xs = (X_in.astype(np.float64) - mu) / sc

    if artifact["model_type"] == "StandardScaler+LogisticRegression":
        w = np.asarray(artifact["weights"], dtype=np.float64)
        b = float(artifact["bias"])
        logits = Xs @ w + b
        return (1.0 / (1.0 + np.exp(-np.clip(logits, -60.0, 60.0)))).astype(np.float64)

    sv = np.asarray(artifact["support_vectors"], dtype=np.float64)
    dc = np.asarray(artifact["dual_coef"], dtype=np.float64)
    gamma = float(artifact["gamma"])
    intercept = float(artifact["intercept"])
    diff = Xs[:, None, :] - sv[None, :, :]
    sq_dists = np.sum(diff * diff, axis=-1)
    K = np.exp(-gamma * sq_dists)
    dec = K @ dc + intercept
    platt_a = float(artifact["platt_a"])
    platt_b = float(artifact["platt_b"])
    logits = platt_a * dec + platt_b
    return (1.0 / (1.0 + np.exp(-np.clip(logits, -60.0, 60.0)))).astype(np.float64)


def _predict_json_regressor(X_raw: np.ndarray, artifact: Dict[str, Any]) -> np.ndarray:
    dom_idx = np.asarray(artifact["domain_feature_indices"], dtype=int)
    X_in = _apply_expert_manifold_np(X_raw[:, dom_idx], artifact.get("expert_manifold"))
    mu = np.asarray(artifact["scaler_mean"], dtype=np.float64)
    sc = np.asarray(artifact["scaler_scale"], dtype=np.float64)
    Xs = (X_in.astype(np.float64) - mu) / sc

    sel = artifact.get("selected_feature_indices")
    if sel is not None:
        Xs = Xs[:, np.asarray(sel, dtype=int)]

    if artifact["model_type"] == "StandardScaler+Ridge":
        w = np.asarray(artifact["weights"], dtype=np.float64)
        b = float(artifact["bias"])
        return (Xs @ w + b).astype(np.float64)

    sv = np.asarray(artifact["support_vectors"], dtype=np.float64)
    dc = np.asarray(artifact["dual_coef"], dtype=np.float64)
    gamma = float(artifact["gamma"])
    intercept = float(artifact["intercept"])
    diff = Xs[:, None, :] - sv[None, :, :]
    sq_dists = np.sum(diff * diff, axis=-1)
    K = np.exp(-gamma * sq_dists)
    return (K @ dc + intercept).astype(np.float64)


class MobiPhysioV2BackendService:
    def __init__(self, models_dir: str = DEFAULT_MOBIPHYSIO_V2_DIR):
        self.models_dir = models_dir
        self._manifest: Optional[Dict[str, Any]] = None
        self._bundles: Dict[str, Dict[str, Dict[str, Any]]] = {}

    def _ensure_manifest(self) -> Dict[str, Any]:
        if self._manifest is None:
            manifest_path = os.path.join(self.models_dir, "deployment_manifest.json")
            with open(manifest_path, "r", encoding="utf-8") as f:
                self._manifest = json.load(f)
        return self._manifest

    def get_manifest_with_annotations(self) -> Dict[str, Any]:
        manifest = self._ensure_manifest()
        return {
            **manifest,
            "paper_annotations": MOBIPHYSIO_V2_PAPER_ANNOTATIONS,
        }

    def resolve_exercise_key(self, exercise: Any) -> str:
        if isinstance(exercise, int):
            if exercise in APP_ID_TO_EXERCISE_KEY:
                return APP_ID_TO_EXERCISE_KEY[exercise]
            raise ValueError(f"Unsupported MobiPhysio app_exercise_id: {exercise}")
        if isinstance(exercise, str):
            ex_clean = exercise.strip()
            if ex_clean in MOBIPHYSIO_V2_PAPER_ANNOTATIONS:
                return ex_clean
            for k, ann in MOBIPHYSIO_V2_PAPER_ANNOTATIONS.items():
                if ann["paper_exercise_code"].lower() == ex_clean.lower():
                    return k
        raise ValueError(f"Unsupported MobiPhysio v2 exercise: {exercise}")

    def _get_bundle(self, exercise_key: str) -> Dict[str, Dict[str, Any]]:
        if exercise_key not in self._bundles:
            manifest = self._ensure_manifest()
            info = manifest["exercises"][exercise_key]
            with open(os.path.join(self.models_dir, info["mobile_classifier_json"]), "r", encoding="utf-8") as f:
                clf = json.load(f)
            with open(os.path.join(self.models_dir, info["mobile_regressor_json"]), "r", encoding="utf-8") as f:
                reg = json.load(f)
            with open(os.path.join(self.models_dir, info["eaaq_7item_subscores_json"]), "r", encoding="utf-8") as f:
                eaaq7 = json.load(f)
            self._bundles[exercise_key] = {"classifier": clf, "regressor": reg, "eaaq7": eaaq7}
        return self._bundles[exercise_key]

    def predict(
        self,
        exercise: Any,
        pose_sequence: List[Any],
        timestamps_ms: Optional[List[float]] = None,
        valid_ratio: float = 1.0,
    ) -> Dict[str, Any]:
        exercise_key = self.resolve_exercise_key(exercise)
        bundle = self._get_bundle(exercise_key)
        clf = bundle["classifier"]
        reg = bundle["regressor"]
        eaaq7 = bundle["eaaq7"]

        pose = np.asarray(pose_sequence, dtype=np.float32)
        if pose.ndim == 2 and pose.shape[1] == 68:
            pose = pose.reshape(pose.shape[0], 17, 4)
        if pose.ndim != 3 or pose.shape[1:] != (17, 4):
            raise ValueError(f"pose_sequence must have shape (T, 17, 4) or (T, 68), got {pose.shape}")
        if pose.shape[0] < 6:
            raise ValueError(f"pose_sequence requires at least 6 frames, got {pose.shape[0]}")

        T = pose.shape[0]
        if timestamps_ms is None or len(timestamps_ms) != T:
            ts = np.arange(T, dtype=np.float64) * (1000.0 / 30.0)
        else:
            ts = np.asarray(timestamps_ms, dtype=np.float64)

        feat = extract_eaaq_tabular_features(pose, ts, exercise_key, valid_ratio=float(valid_ratio))[None, :]
        prob = float(_predict_json_classifier(feat, clf)[0])
        threshold = float(clf["threshold"])
        is_correct = prob >= threshold
        eaaq_score = float(np.clip(_predict_json_regressor(feat, reg)[0], 0.0, 100.0))

        # 7-item EAAQ breakdown
        dom_idx = np.asarray(eaaq7["domain_feature_indices"], dtype=int)
        X_in = _apply_expert_manifold_np(feat[:, dom_idx], eaaq7.get("expert_manifold"))
        mu = np.asarray(eaaq7["scaler_mean"], dtype=np.float64)
        sc = np.asarray(eaaq7["scaler_scale"], dtype=np.float64)
        Xs = (X_in.astype(np.float64) - mu) / sc

        subscores: Dict[str, float] = {}
        for qname, head in eaaq7["item_heads"].items():
            if head["constant"] is not None:
                val = float(head["constant"])
            else:
                val = float(Xs[0] @ np.asarray(head["weights"], dtype=np.float64) + float(head["bias"]))
            subscores[qname] = round(float(np.clip(val, 0.0, 1.0)), 3)

        pf_avg = round(float(np.mean([subscores["PF1"], subscores["PF2"], subscores["PF3"], subscores["PF4"]])) * 100.0, 1)
        cf_avg = round(float(np.mean([subscores["CF1"], subscores["CF2"], subscores["CF3"]])) * 100.0, 1)

        ann = MOBIPHYSIO_V2_PAPER_ANNOTATIONS[exercise_key]
        return {
            "exercise": exercise_key,
            "app_exercise_id": ann["app_exercise_id"],
            "paper_exercise_code": ann["paper_exercise_code"],
            "paper_exercise_name": ann["paper_exercise_name"],
            "prediction": "correct" if is_correct else "incorrect",
            "predicted_label": "Correct" if is_correct else "Incorrect",
            "correctness_probability": round(prob, 6),
            "correctness_percent": round(prob * 100.0, 1),
            "threshold": threshold,
            "classification_cutoff_eaaq": clf["classification_cutoff_eaaq"],
            "predicted_eaaq_score_0_100": round(eaaq_score, 2),
            "eaaq_subscores": subscores,
            "primary_factors_avg_pct": pf_avg,
            "control_factors_avg_pct": cf_avg,
            "valid_frames": int(T),
            "model_version": clf.get("version", "mobiphysio_biomech_v2"),
            "is_clinically_validated": False,
        }


mobiphysio_v2_backend_service = MobiPhysioV2BackendService()
