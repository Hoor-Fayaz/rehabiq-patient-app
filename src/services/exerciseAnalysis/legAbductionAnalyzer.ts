import { Joint17Name, NormalizedPoseFrame } from '../../types';
import {
  buildUnreliableAnalysisResult,
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
  computeAngularVelocityDegPerSec,
  computeMovementSmoothness,
  evaluateLandmarkReliability,
} from './analysisMath';
import {
  AnalysisMovementPhase,
  MovementAnalysisContext,
  MovementAnalysisResult,
} from './types';

export const LEG_ABDUCTION_DEFAULT_TARGET_DEG = 50;
export const LEG_ABDUCTION_MIN_ACCEPTABLE_DEG = 42;
export const LEG_ABDUCTION_MAX_ACCEPTABLE_DEG = 65;

/**
 * Computes outward coronal-plane abduction angle (degrees from vertical downward reference)
 * using anatomical `{side}_hip` and distal landmark (`{side}_ankle` or `{side}_knee`),
 * referencing the contralateral hip to enforce outward abduction direction (inward adduction
 * across the pelvic midline clamps to 0°).
 *
 * Shared single source of truth used by `analyzeLegAbductionFrame`, `ruleEngine`, and
 * the live camera angle overlay (`computeRehab246AngleOverlayGeometry`).
 */
export function computeOutwardLegAbductionDeg(
  hip: { x: number; y: number },
  distal: { x: number; y: number },
  otherHip?: { x: number; y: number } | null,
): number {
  const dy = Math.max(1e-6, distal.y - hip.y);
  let outwardDx = Math.abs(distal.x - hip.x);
  if (otherHip && Math.abs(hip.x - otherHip.x) > 1e-4) {
    const outwardSign = hip.x > otherHip.x ? 1 : -1;
    const signedDx = (distal.x - hip.x) * outwardSign;
    // Reject inward adduction (leg crossing toward midline) as 0° abduction
    outwardDx = Math.max(0, signedDx);
  }
  return Math.round((Math.atan2(outwardDx, dy) * 180) / Math.PI);
}

export function computeLegVerticalElevationDeg(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const hip = frame.joints[`${side}_hip`];
  const ankle = frame.joints[`${side}_ankle`];
  const otherSide = side === 'left' ? 'right' : 'left';
  const otherHip = frame.joints[`${otherSide}_hip`];
  return computeOutwardLegAbductionDeg(
    hip,
    ankle,
    otherHip && !otherHip.isMissing ? otherHip : null,
  );
}

export function computeLegThighAbductionDeg(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const hip = frame.joints[`${side}_hip`];
  const knee = frame.joints[`${side}_knee`];
  const otherSide = side === 'left' ? 'right' : 'left';
  const otherHip = frame.joints[`${otherSide}_hip`];
  return computeOutwardLegAbductionDeg(
    hip,
    knee,
    otherHip && !otherHip.isMissing ? otherHip : null,
  );
}

/**
 * Exercise-specific movement analyzer for Leg Abduction — REHAB24-6 Original Paper Ex4 (App ID 6).
 *
 * Original Paper Metrics (Černek et al., SISAP 2024):
 * - Sideways leg elevation / abduction angle from vertical (unilateral leg choice: left or right)
 * - Lifting knee extension angle (verifying straightened leg)
 * - Trunk lateral inclination angle
 * - Pelvic horizontal tilt angle
 * - Inter-leg abduction angle
 */
export function analyzeLegAbductionFrame(
  frame: NormalizedPoseFrame | null | undefined,
  context: MovementAnalysisContext,
): MovementAnalysisResult {
  const { protocol, recentFrames = [], previousResult, workingSide } = context;
  const timestampMs = frame?.timestampMs ?? Date.now();
  const requiredJoints: Joint17Name[] = [
    'left_hip',
    'right_hip',
    'left_knee',
    'right_knee',
    'left_ankle',
    'right_ankle',
  ];

  const reliability = evaluateLandmarkReliability(frame, requiredJoints, protocol);
  if (!reliability.isReliable || !frame) {
    return buildUnreliableAnalysisResult(protocol, timestampMs, reliability);
  }

  const joints = frame.joints;
  const leftElevDeg = computeLegVerticalElevationDeg(frame, 'left');
  const rightElevDeg = computeLegVerticalElevationDeg(frame, 'right');

  // Unilateral leg freedom (REHAB24-6 Ex4): automatically track whichever leg is lifting
  const activeSide: 'left' | 'right' = workingSide === 'left' || workingSide === 'right' ? workingSide :
    (rightElevDeg > leftElevDeg + 4 ? 'right' : 'left');
  const primaryAngleDeg =
    activeSide === 'right' ? rightElevDeg : leftElevDeg;

  const activeHip = joints[`${activeSide}_hip`];
  const activeKnee = joints[`${activeSide}_knee`];
  const activeAnkle = joints[`${activeSide}_ankle`];
  const liftingKneeExtensionDeg = calculateJointAngleDeg(
    activeHip,
    activeKnee,
    activeAnkle,
  );

  const midHip = {
    x: 0.5 * (joints.left_hip.x + joints.right_hip.x),
    y: 0.5 * (joints.left_hip.y + joints.right_hip.y),
  };
  const interLegAngleDeg = calculateJointAngleDeg(
    joints.left_ankle,
    midHip,
    joints.right_ankle,
  );

  const pelvicTiltDeg = calculateHorizontalTiltDeg(
    joints.left_hip,
    joints.right_hip,
  );

  const hasShoulders =
    !joints.left_shoulder?.isMissing && !joints.right_shoulder?.isMissing;
  const trunkLean = hasShoulders
    ? calculateTrunkLeanDeg(joints)
    : { angleDeg: 0, direction: 'neutral' as const };

  const angularVelocity = computeAngularVelocityDegPerSec(
    primaryAngleDeg,
    timestampMs,
    previousResult,
  );

  const angleSeries = [...recentFrames.slice(-11), frame]
    .filter(
      f =>
        !f.joints[`${activeSide}_hip`]?.isMissing &&
        !f.joints[`${activeSide}_ankle`]?.isMissing,
    )
    .map(f => computeLegVerticalElevationDeg(f, activeSide));
  const smoothness = computeMovementSmoothness(angleSeries);

  const prevAngle = previousResult?.primaryAngleDeg ?? primaryAngleDeg;
  const delta = primaryAngleDeg - prevAngle;
  const restBaseline = protocol.approved_movement_parameters.rest_angle_deg ?? 10;

  let movementPhase: AnalysisMovementPhase = 'READY';
  if (primaryAngleDeg <= restBaseline) {
    movementPhase = 'READY';
  } else if (delta > 1.5) {
    movementPhase = 'RAISING';
  } else if (delta < -1.5) {
    movementPhase = 'LOWERING';
  } else {
    movementPhase = 'HOLD';
  }

  return {
    exerciseId: protocol.exercise_id,
    onnxExerciseId: protocol.onnx_exercise_id,
    rehab246PaperCode: 'Ex4',
    protocolVersion: protocol.protocol_version,
    timestampMs,
    trackingStatus: 'sufficient',
    isReliable: true,
    averageConfidence: reliability.averageConfidence,
    missingJoints: [],
    lowConfidenceJoints: [],
    movementPhase,
    activeSide,
    primaryAngleDeg,
    rangeOfMotionDeg: primaryAngleDeg,
    angularVelocityDegPerSec: angularVelocity,
    movementSmoothness: smoothness,
    trunkInclinationDeg: trunkLean.angleDeg,
    leftRightAsymmetryDeg: Math.abs(leftElevDeg - rightElevDeg),
    displayAngles: (() => {
      const effectiveTargetDeg =
        typeof context.targetAngleDeg === 'number' && context.targetAngleDeg > 0
          ? context.targetAngleDeg
          : protocol.approved_movement_parameters.target_range_deg ??
            LEG_ABDUCTION_DEFAULT_TARGET_DEG;
      return [
      {
        key: 'leg_abduction',
        labelEn: 'Abduction',
        labelUr: 'ٹانگ کا زاویہ',
        shortLabelEn: 'ABD',
        valueDeg: primaryAngleDeg,
        targetDeg: effectiveTargetDeg,
        targetMinDeg: Math.min(effectiveTargetDeg, Math.round(effectiveTargetDeg * 0.84)),
        targetMaxDeg: Math.min(75, Math.max(effectiveTargetDeg + 10, Math.round(effectiveTargetDeg * 1.3))),
        anchorJoint: `${activeSide}_hip`,
      },
      {
        key: 'lifting_knee',
        labelEn: 'Knee',
        labelUr: 'گھٹنا',
        shortLabelEn: 'KN',
        valueDeg: liftingKneeExtensionDeg,
        targetDeg: 175,
        targetMinDeg: 160,
        targetMaxDeg: 180,
        anchorJoint: `${activeSide}_knee`,
      },
      {
        key: 'trunk_lean',
        labelEn: 'Trunk',
        labelUr: 'دھڑ',
        shortLabelEn: 'TRK',
        valueDeg: trunkLean.angleDeg,
        targetDeg: 0,
        targetMinDeg: 0,
        targetMaxDeg: 12,
        anchorJoint: `${activeSide}_shoulder`,
      },
      {
        key: 'pelvic_tilt',
        labelEn: 'Pelvis',
        labelUr: 'کولہا',
        valueDeg: pelvicTiltDeg,
        targetDeg: 0,
      },
      ];
    })(),
    measurements: {
      leg_abduction_angle_deg: primaryAngleDeg,
      knee_flexion_angle_deg: liftingKneeExtensionDeg,
      inter_leg_angle_deg: interLegAngleDeg,
      pelvic_tilt_deg: pelvicTiltDeg,
      trunk_inclination_deg: trunkLean.angleDeg,
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      activeSide,
      oppositeLegElevationDeg: activeSide === 'left' ? rightElevDeg : leftElevDeg,
      liftingKneeExtensionDeg,
      trunkLeanDeg: trunkLean.angleDeg,
      trunkLeanDirection: trunkLean.direction,
      pelvicTiltDeg,
      interLegAngleDeg,
    },
    notes: [],
  };
}
