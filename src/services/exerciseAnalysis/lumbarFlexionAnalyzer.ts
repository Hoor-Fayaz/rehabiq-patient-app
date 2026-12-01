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
    leftRightAsymmetryDeg: null,
    measurements: {
      lumbar_flexion_angle_deg: lumbarFlexionDeg,
      trunk_inclination_deg: trunkInclinationDeg,
      ...(kneeAngleDeg !== null ? { knee_flexion_angle_deg: kneeAngleDeg } : {}),
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      trunkInclinationDeg,
      ...(kneeAngleDeg !== null ? { kneeAngleDeg } : {}),
    },
    notes: [],
  };
}
