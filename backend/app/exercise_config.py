"""
Authoritative exercise-specific target joint angle configuration for RehabIQ.

Strictly scoped to the 8 supported exercises:
  1  - Shoulder Abduction
  2  - Shoulder External Rotation
  3  - Shoulder Circumduction
  5  - Hip Flexion
  6  - Leg Abduction (Standing Hip Abduction)
  7  - Squat
  9  - Forward Lunge
  10 - Lumbar Flexion

The 4 removed exercises (4: Arm Raising, 8: Seated Knee Flexion/Extension,
11: Trunk Lateral Bending, 12: Trunk Rotation) are explicitly excluded.
"""

import math
from typing import Any, Dict, Optional, Tuple

SUPPORTED_EXERCISE_IDS: Tuple[int, ...] = (1, 2, 3, 5, 6, 7, 9, 10)
SUPPORTED_EXERCISE_ID_SET = frozenset(SUPPORTED_EXERCISE_IDS)
REMOVED_EXERCISE_IDS: Tuple[int, ...] = (4, 8, 11, 12)

EXERCISE_TARGET_ANGLE_CONFIG: Dict[int, Dict[str, Any]] = {
    1: {
        "exercise_id": 1,
        "name": "Shoulder Abduction",
        "default_target_angle": 90.0,
        "min_target_angle": 30.0,
        "max_target_angle": 150.0,
        "anatomical_definition": (
            "Frontal-plane glenohumeral abduction angle between the trunk axis "
            "and raised upper arm (0° arm at side, 90° horizontal)."
        ),
        "supports_side_selection": False,
    },
    2: {
        "exercise_id": 2,
        "name": "Shoulder External Rotation",
        "default_target_angle": 60.0,
        "min_target_angle": 20.0,
        "max_target_angle": 90.0,
        "anatomical_definition": (
            "Outward forearm external rotation angle from neutral midline with "
            "the elbow flexed ~90° close to the torso."
        ),
        "supports_side_selection": True,
    },
    3: {
        "exercise_id": 3,
        "name": "Shoulder Circumduction",
        "default_target_angle": 110.0,
        "min_target_angle": 45.0,
        "max_target_angle": 160.0,
        "anatomical_definition": (
            "Peak shoulder elevation angle reached through the controlled "
            "circular circumduction arc (0° arm down, 180° overhead)."
        ),
        "supports_side_selection": True,
    },
    5: {
        "exercise_id": 5,
        "name": "Hip Flexion",
        "default_target_angle": 85.0,
        "min_target_angle": 25.0,
        "max_target_angle": 120.0,
        "anatomical_definition": (
            "Sagittal-plane hip flexion excursion angle of the thigh relative "
            "to the trunk axis (0° neutral, 90° thigh perpendicular to trunk)."
        ),
        "supports_side_selection": True,
    },
    6: {
        "exercise_id": 6,
        "name": "Leg Abduction",
        "default_target_angle": 50.0,
        "min_target_angle": 15.0,
        "max_target_angle": 65.0,
        "anatomical_definition": (
            "Frontal-plane standing hip abduction angle of the lifted leg away "
            "from the vertical plumb line (0° standing neutral)."
        ),
        "supports_side_selection": True,
    },
    7: {
        "exercise_id": 7,
        "name": "Squat",
        "default_target_angle": 90.0,
        "min_target_angle": 30.0,
        "max_target_angle": 120.0,
        "anatomical_definition": (
            "Bilateral knee flexion excursion angle from full standing "
            "extension (0° straight legs, 90° thighs parallel)."
        ),
        "supports_side_selection": False,
    },
    9: {
        "exercise_id": 9,
        "name": "Forward Lunge",
        "default_target_angle": 95.0,
        "min_target_angle": 30.0,
        "max_target_angle": 115.0,
        "anatomical_definition": (
            "Front-leg knee flexion excursion angle from standing neutral "
            "(0° straight, 90°–95° standard lunge depth)."
        ),
        "supports_side_selection": True,
    },
    10: {
        "exercise_id": 10,
        "name": "Lumbar Flexion",
        "default_target_angle": 60.0,
        "min_target_angle": 20.0,
        "max_target_angle": 90.0,
        "anatomical_definition": (
            "Sagittal-plane trunk/lumbar flexion excursion angle from neutral "
            "(upright forward bend or supine knee-to-chest flexion)."
        ),
        "supports_side_selection": False,
    },
}


def is_supported_exercise(exercise_id: int) -> bool:
    return exercise_id in SUPPORTED_EXERCISE_ID_SET


def get_exercise_target_config(exercise_id: int) -> Optional[Dict[str, Any]]:
    return EXERCISE_TARGET_ANGLE_CONFIG.get(exercise_id)


def validate_exercise_target_angle(exercise_id: int, target_angle: Any) -> float:
    """
    Validates that `exercise_id` is one of the 8 supported exercises and that
    `target_angle` is a finite numeric value within the exercise's clinically
    configurable limits. Raises ValueError on any violation.
    """
    cfg = EXERCISE_TARGET_ANGLE_CONFIG.get(exercise_id)
    if cfg is None:
        raise ValueError(
            f"Exercise ID {exercise_id} is not one of the 8 supported exercises "
            f"{list(SUPPORTED_EXERCISE_IDS)}."
        )

    if target_angle is None or isinstance(target_angle, bool):
        raise ValueError(
            f"Target angle for {cfg['name']} must be a numeric value between "
            f"{int(cfg['min_target_angle'])}° and {int(cfg['max_target_angle'])}°."
        )

    try:
        numeric = float(target_angle)
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"Target angle for {cfg['name']} must be a numeric value."
        ) from exc

    if not math.isfinite(numeric):
        raise ValueError(
            f"Target angle for {cfg['name']} must be a finite number."
        )

    min_deg = float(cfg["min_target_angle"])
    max_deg = float(cfg["max_target_angle"])
    if numeric < min_deg or numeric > max_deg:
        raise ValueError(
            f"Target angle for {cfg['name']} must be between "
            f"{int(min_deg)}° and {int(max_deg)}° (received {numeric:g}°)."
        )

    return round(numeric, 1)


def resolve_effective_target_angle(
    exercise_id: int,
    stored_target_range: Optional[float],
    custom_target_angle: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Resolves the effective target angle and metadata for an exercise assignment.
    Safely handles legacy assignments where `custom_target_angle` is None or
    `stored_target_range` is missing/non-positive by falling back to the
    exercise-specific default target angle.
    """
    cfg = EXERCISE_TARGET_ANGLE_CONFIG.get(exercise_id)
    if cfg is None:
        fallback = float(stored_target_range) if stored_target_range and stored_target_range > 0 else 90.0
        return {
            "effective_target_angle": round(fallback, 1),
            "default_target_angle": round(fallback, 1),
            "min_target_angle": 15.0,
            "max_target_angle": 180.0,
            "is_target_customized": False,
        }

    default_deg = float(cfg["default_target_angle"])
    min_deg = float(cfg["min_target_angle"])
    max_deg = float(cfg["max_target_angle"])

    if (
        custom_target_angle is not None
        and isinstance(custom_target_angle, (int, float))
        and not isinstance(custom_target_angle, bool)
        and math.isfinite(float(custom_target_angle))
        and min_deg <= float(custom_target_angle) <= max_deg
    ):
        effective = round(float(custom_target_angle), 1)
    elif (
        stored_target_range is not None
        and isinstance(stored_target_range, (int, float))
        and not isinstance(stored_target_range, bool)
        and math.isfinite(float(stored_target_range))
        and float(stored_target_range) > 0
    ):
        effective = round(float(stored_target_range), 1)
    else:
        effective = default_deg

    is_customized = abs(effective - default_deg) > 1e-6
    return {
        "effective_target_angle": effective,
        "default_target_angle": default_deg,
        "min_target_angle": min_deg,
        "max_target_angle": max_deg,
        "is_target_customized": is_customized,
    }
