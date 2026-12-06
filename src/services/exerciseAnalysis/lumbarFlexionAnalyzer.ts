import { Joint17Name, NormalizedPoseFrame } from '../../types';
import {
  buildUnreliableAnalysisResult,
  calculateJointAngleDeg,
  computeAngularVelocityDegPerSec,
  computeMovementSmoothness,
  computeVerticalInclinationDeg,
  evaluateLandmarkReliability,
} from './analysisMath';
import {
  AnalysisMovementPhase,
  MovementAnalysisContext,
  MovementAnalysisResult,
} from './types';

function chooseVisibleSide(frame: NormalizedPoseFrame): 'left' | 'right' {
  const lScore =
    (frame.joints.left_shoulder?.confidence ?? 0) +
    (frame.joints.left_hip?.confidence ?? 0) +
    (frame.joints.left_knee?.confidence ?? 0);
  const rScore =
    (frame.joints.right_shoulder?.confidence ?? 0) +
    (frame.joints.right_hip?.confidence ?? 0) +
    (frame.joints.right_knee?.confidence ?? 0);
  return rScore > lScore ? 'right' : 'left';
}

function computeLumbarFlexionDeg(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const sh = frame.joints[`${side}_shoulder`];
  const hip = frame.joints[`${side}_hip`];
  const knee = frame.joints[`${side}_knee`];
  const interior = calculateJointAngleDeg(sh, hip, knee);
  return Math.max(0, 180 - interior);
}

/**
 * Exercise-specific movement analyzer for Lumbar Flexion (App ID 10, ONNX ID 1).
 * Measures forward trunk/lumbar flexion angle, knee micro-bend angle, speed, smoothness, and phase.
 */
export function analyzeLumbarFlexionFrame(
  frame: NormalizedPoseFrame | null | undefined,
  context: MovementAnalysisContext,
): MovementAnalysisResult {
  const { protocol, recentFrames = [], previousResult } = context;
  const timestampMs = frame?.timestampMs ?? Date.now();
  const side: 'left' | 'right' = frame ? chooseVisibleSide(frame) : 'left';
  const requiredJoints: Joint17Name[] = [
    `${side}_shoulder`,
    `${side}_hip`,
    `${side}_knee`,
  ];

  const reliability = evaluateLandmarkReliability(frame, requiredJoints, protocol);
  if (!reliability.isReliable || !frame) {
    return buildUnreliableAnalysisResult(protocol, timestampMs, reliability);
  }

  const sh = frame.joints[`${side}_shoulder`];
  const hip = frame.joints[`${side}_hip`];
  const knee = frame.joints[`${side}_knee`];
  const ankle = frame.joints[`${side}_ankle`];

  const lumbarFlexionDeg = computeLumbarFlexionDeg(frame, side);
  const trunkInclinationDeg = computeVerticalInclinationDeg(sh, hip);
  const kneeAngleDeg =
    ankle && !ankle.isMissing ? calculateJointAngleDeg(hip, knee, ankle) : null;

  const angularVelocity = computeAngularVelocityDegPerSec(
    lumbarFlexionDeg,
    timestampMs,
    previousResult,
  );

  const angleSeries = [...recentFrames.slice(-11), frame]
    .filter(
      f =>
        !f.joints[`${side}_shoulder`]?.isMissing &&
        !f.joints[`${side}_hip`]?.isMissing &&
        !f.joints[`${side}_knee`]?.isMissing,
    )
    .map(f => computeLumbarFlexionDeg(f, side));
  const smoothness = computeMovementSmoothness(angleSeries);

  const prevAngle = previousResult?.primaryAngleDeg ?? lumbarFlexionDeg;
  const delta = lumbarFlexionDeg - prevAngle;
  const restBaseline = protocol.approved_movement_parameters.rest_angle_deg ?? 10;

  let movementPhase: AnalysisMovementPhase = 'READY';
  if (lumbarFlexionDeg <= restBaseline) {
    movementPhase = 'READY';
  } else if (delta > 1.5) {
    movementPhase = 'FLEXING';
  } else if (delta < -1.5) {
    movementPhase = 'RETURNING';
  } else {
    movementPhase = 'HOLD';
  }

  const isSupinePosture = Math.abs(sh.x - hip.x) > Math.abs(sh.y - hip.y);
  const supineTorsoTiltDeg = Math.round(
    Math.abs((Math.atan2(sh.y - hip.y, Math.abs(sh.x - hip.x) + 1e-5) * 180) / Math.PI),
  );
  const bothLegsVisible =
    !frame.joints.left_shoulder?.isMissing &&
    !frame.joints.left_hip?.isMissing &&
    !frame.joints.left_knee?.isMissing &&
    !frame.joints.right_shoulder?.isMissing &&
    !frame.joints.right_hip?.isMissing &&
    !frame.joints.right_knee?.isMissing;
  const leftLegFlexDeg = bothLegsVisible
    ? computeLumbarFlexionDeg(frame, 'left')
    : null;
  const rightLegFlexDeg = bothLegsVisible
    ? computeLumbarFlexionDeg(frame, 'right')
    : null;
  const bilateralLegAsymDeg =
    leftLegFlexDeg !== null && rightLegFlexDeg !== null
      ? Math.abs(leftLegFlexDeg - rightLegFlexDeg)
      : null;
  const minBilateralLegFlexDeg =
    leftLegFlexDeg !== null && rightLegFlexDeg !== null
      ? Math.min(leftLegFlexDeg, rightLegFlexDeg)
      : null;

  const effectiveTargetDeg =
    typeof context.targetAngleDeg === 'number' && context.targetAngleDeg > 0
      ? context.targetAngleDeg
      : protocol.approved_movement_parameters.target_range_deg ?? 60;
  const displayAngles = [
    {
      key: 'lumbar_hip_flexion',
      labelEn: isSupinePosture ? 'Lumbar / Hip' : 'Lumbar Flex',
      labelUr: 'لمبر فلیکشن',
      shortLabelEn: 'LUM',
      valueDeg: lumbarFlexionDeg,
      targetDeg: effectiveTargetDeg,
      targetMinDeg: Math.min(effectiveTargetDeg, Math.round(effectiveTargetDeg * 0.75)),
      targetMaxDeg: Math.min(120, effectiveTargetDeg + 25),
      anchorJoint: `${side}_hip` as Joint17Name,
    },
    ...(kneeAngleDeg !== null
      ? [
          {
            key: 'knee_flexion',
            labelEn: isSupinePosture ? 'Knee Tuck' : 'Knee',
            labelUr: 'گھٹنا',
            shortLabelEn: 'KN',
            valueDeg: kneeAngleDeg,
            targetDeg: isSupinePosture ? 80 : 170,
            targetMinDeg: isSupinePosture ? 45 : 155,
            targetMaxDeg: isSupinePosture ? 120 : 180,
            anchorJoint: `${side}_knee` as Joint17Name,
          },
        ]
      : []),
    {
      key: 'torso_stability',
      labelEn: isSupinePosture ? 'Back Flat' : 'Trunk',
      labelUr: isSupinePosture ? 'کمر سیدھی' : 'دھڑ',
      shortLabelEn: 'TRK',
      valueDeg: isSupinePosture ? supineTorsoTiltDeg : trunkInclinationDeg,
      targetDeg: 0,
      targetMinDeg: 0,
      targetMaxDeg: 18,
    },
  ];

  return {
    exerciseId: protocol.exercise_id,
    onnxExerciseId: protocol.onnx_exercise_id,
    protocolVersion: protocol.protocol_version,
    timestampMs,
    trackingStatus: 'sufficient',
    isReliable: true,
    averageConfidence: reliability.averageConfidence,
    missingJoints: [],
    lowConfidenceJoints: [],
    movementPhase,
    activeSide: 'axial',
    primaryAngleDeg: lumbarFlexionDeg,
    rangeOfMotionDeg: lumbarFlexionDeg,
    angularVelocityDegPerSec: angularVelocity,
    movementSmoothness: smoothness,
    trunkInclinationDeg,
    leftRightAsymmetryDeg: bilateralLegAsymDeg,
    displayAngles,
    measurements: {
      lumbar_flexion_angle_deg: lumbarFlexionDeg,
      trunk_inclination_deg: trunkInclinationDeg,
      ...(kneeAngleDeg !== null ? { knee_flexion_angle_deg: kneeAngleDeg } : {}),
      ...(bilateralLegAsymDeg !== null
        ? { left_right_asymmetry_deg: bilateralLegAsymDeg }
        : {}),
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      trunkInclinationDeg,
      supineTorsoTiltDeg,
      isSupinePosture,
      ...(kneeAngleDeg !== null ? { kneeAngleDeg } : {}),
      ...(bilateralLegAsymDeg !== null ? { bilateralLegAsymDeg } : {}),
      ...(minBilateralLegFlexDeg !== null ? { minBilateralLegFlexDeg } : {}),
    },
    notes: [],
  };
}
