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

function chooseBestSide(
  frame: NormalizedPoseFrame,
  minConfidence: number,
): 'left' | 'right' {
  const leftJoints: Joint17Name[] = ['left_shoulder', 'left_hip', 'left_knee', 'left_ankle'];
  const rightJoints: Joint17Name[] = ['right_shoulder', 'right_hip', 'right_knee', 'right_ankle'];

  const isSideReliable = (names: Joint17Name[]) =>
    names.every(n => {
      const pt = frame.joints[n];
      return Boolean(pt && !pt.isMissing && pt.confidence >= minConfidence);
    });

  const leftOk = isSideReliable(leftJoints);
  const rightOk = isSideReliable(rightJoints);

  // When both sides are visible (e.g. supine side-view lifting either leg), track the actively flexing leg
  if (leftOk && rightOk) {
    const leftFlex = computeHipFlexionExcursion(frame, 'left');
    const rightFlex = computeHipFlexionExcursion(frame, 'right');
    if (rightFlex > leftFlex + 8) {
      return 'right';
    }
    if (leftFlex > rightFlex + 8) {
      return 'left';
    }
  } else if (rightOk && !leftOk) {
    return 'right';
  } else if (leftOk && !rightOk) {
    return 'left';
  }

  const scoreSide = (names: Joint17Name[]) =>
    names.reduce((sum, n) => {
      const pt = frame.joints[n];
      if (!pt || pt.isMissing || pt.confidence < minConfidence) return sum;
      return sum + pt.confidence;
    }, 0);

  return scoreSide(rightJoints) > scoreSide(leftJoints) ? 'right' : 'left';
}

function computeHipFlexionExcursion(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const sh = frame.joints[`${side}_shoulder`];
  const hip = frame.joints[`${side}_hip`];
  const knee = frame.joints[`${side}_knee`];
  // Standing upright shoulder-hip-knee is ~180°; flexion excursion = 180 - interior angle
  const interior = calculateJointAngleDeg(sh, hip, knee);
  return Math.max(0, 180 - interior);
}

/**
 * Exercise-specific movement analyzer for Hip Flexion (App ID 5, ONNX ID 0).
 * Computes hip flexion excursion, knee angle, sagittal trunk inclination, velocity, smoothness, and phase.
 */
export function analyzeHipFlexionFrame(
  frame: NormalizedPoseFrame | null | undefined,
  context: MovementAnalysisContext,
): MovementAnalysisResult {
  const { protocol, recentFrames = [], previousResult, workingSide } = context;
  const timestampMs = frame?.timestampMs ?? Date.now();
  const minConf = protocol.approved_movement_parameters.min_landmark_confidence ?? 0.35;

  const side: 'left' | 'right' = workingSide === 'left' || workingSide === 'right'
    ? workingSide
    : frame ? chooseBestSide(frame, minConf) : 'left';
  const requiredJoints: Joint17Name[] = [
    `${side}_shoulder`,
    `${side}_hip`,
    `${side}_knee`,
    `${side}_ankle`,
  ];

  const reliability = evaluateLandmarkReliability(frame, requiredJoints, protocol);
  if (!reliability.isReliable || !frame) {
    return buildUnreliableAnalysisResult(protocol, timestampMs, reliability);
  }

  const sh = frame.joints[`${side}_shoulder`];
  const hip = frame.joints[`${side}_hip`];
  const knee = frame.joints[`${side}_knee`];
  const ankle = frame.joints[`${side}_ankle`];

  const hipFlexionExcursionDeg = computeHipFlexionExcursion(frame, side);
  const kneeFlexionAngleDeg = calculateJointAngleDeg(hip, knee, ankle);
  const trunkInclinationDeg = computeVerticalInclinationDeg(sh, hip);
  const angularVelocity = computeAngularVelocityDegPerSec(
    hipFlexionExcursionDeg,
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
    .map(f => computeHipFlexionExcursion(f, side));
  const smoothness = computeMovementSmoothness(angleSeries);

  const prevAngle = previousResult?.primaryAngleDeg ?? hipFlexionExcursionDeg;
  const delta = hipFlexionExcursionDeg - prevAngle;
  const restBaseline = protocol.approved_movement_parameters.rest_angle_deg ?? 15;

  let movementPhase: AnalysisMovementPhase = 'READY';
  if (hipFlexionExcursionDeg <= restBaseline) {
    movementPhase = 'READY';
  } else if (delta > 1.5) {
    movementPhase = 'RAISING';
  } else if (delta < -1.5) {
    movementPhase = 'LOWERING';
  } else {
    movementPhase = 'HOLD';
  }

  const isSupinePosture = Math.abs(sh.x - hip.x) > Math.abs(sh.y - hip.y);
  const supineTorsoTiltDeg = Math.round(
    Math.abs((Math.atan2(sh.y - hip.y, Math.abs(sh.x - hip.x) + 1e-5) * 180) / Math.PI),
  );
  const effectiveTargetDeg =
    typeof context.targetAngleDeg === 'number' && context.targetAngleDeg > 0
      ? context.targetAngleDeg
      : protocol.approved_movement_parameters.target_range_deg ?? 85;
  const displayAngles = [
    {
      key: 'hip_flexion',
      labelEn: 'Hip Flexion',
      labelUr: 'کولہا فلیکشن',
      shortLabelEn: 'HIP',
      valueDeg: hipFlexionExcursionDeg,
      targetDeg: effectiveTargetDeg,
      targetMinDeg: Math.min(effectiveTargetDeg, Math.round(effectiveTargetDeg * 0.75)),
      targetMaxDeg: Math.min(140, effectiveTargetDeg + 25),
      anchorJoint: `${side}_hip` as Joint17Name,
    },
    {
      key: 'knee_angle',
      labelEn: 'Knee',
      labelUr: 'گھٹنا',
      shortLabelEn: 'KN',
      valueDeg: kneeFlexionAngleDeg,
      targetDeg: isSupinePosture ? 175 : 95,
      targetMinDeg: isSupinePosture ? 150 : 75,
      targetMaxDeg: isSupinePosture ? 180 : 120,
      anchorJoint: `${side}_knee` as Joint17Name,
    },
    {
      key: 'torso_stability',
      labelEn: isSupinePosture ? 'Back Flat' : 'Trunk',
      labelUr: isSupinePosture ? 'کمر سیدھی' : 'دھڑ',
      shortLabelEn: 'TRK',
      valueDeg: isSupinePosture ? supineTorsoTiltDeg : trunkInclinationDeg,
      targetDeg: 0,
      targetMinDeg: 0,
      targetMaxDeg: 15,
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
    activeSide: side,
    primaryAngleDeg: hipFlexionExcursionDeg,
    rangeOfMotionDeg: hipFlexionExcursionDeg,
    angularVelocityDegPerSec: angularVelocity,
    movementSmoothness: smoothness,
    trunkInclinationDeg,
    leftRightAsymmetryDeg: null,
    displayAngles,
    measurements: {
      hip_flexion_angle_deg: hipFlexionExcursionDeg,
      knee_flexion_angle_deg: kneeFlexionAngleDeg,
      trunk_inclination_deg: trunkInclinationDeg,
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      trunkInclinationDeg,
      supineTorsoTiltDeg,
      isSupinePosture,
      kneeAngleDeg: kneeFlexionAngleDeg,
    },
    notes: [],
  };
}
