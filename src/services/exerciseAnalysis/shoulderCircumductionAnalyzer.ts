import { Joint17Name, NormalizedPoseFrame } from '../../types';
import {
  buildUnreliableAnalysisResult,
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
  computeJointDistance,
  computeMovementSmoothness,
  evaluateLandmarkReliability,
} from './analysisMath';
import {
  AnalysisMovementPhase,
  MovementAnalysisContext,
  MovementAnalysisResult,
} from './types';

function computeWristBearingDeg(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const sh = frame.joints[`${side}_shoulder`];
  const wr = frame.joints[`${side}_wrist`];
  const rad = Math.atan2(wr.y - sh.y, wr.x - sh.x);
  return ((rad * 180) / Math.PI + 360) % 360;
}

/**
 * Exercise-specific movement analyzer for Shoulder Circumduction (App ID 3, ONNX ID 3).
 * Measures wrist circular trajectory radius (torso-normalized), circularity ratio,
 * angular sweep velocity, smoothness, shoulder hiking tilt, and trunk sway.
 */
export function analyzeShoulderCircumductionFrame(
  frame: NormalizedPoseFrame | null | undefined,
  context: MovementAnalysisContext,
): MovementAnalysisResult {
  const { protocol, recentFrames = [], previousResult, workingSide } = context;
  const timestampMs = frame?.timestampMs ?? Date.now();
  if (workingSide !== 'left' && workingSide !== 'right') {
    return buildUnreliableAnalysisResult(protocol, timestampMs, {
      trackingStatus: 'insufficient_landmarks',
      isReliable: false,
      averageConfidence: 0,
      missingJoints: [],
      lowConfidenceJoints: [],
      minConfidenceUsed: 1,
    });
  }
  const requiredJoints: Joint17Name[] = [
    `${workingSide}_shoulder`,
    `${workingSide}_elbow`,
    `${workingSide}_wrist`,
    'left_shoulder',
    'right_shoulder',
  ];

  const reliability = evaluateLandmarkReliability(frame, requiredJoints, protocol);
  if (!reliability.isReliable || !frame) {
    return buildUnreliableAnalysisResult(protocol, timestampMs, reliability);
  }

  const joints = frame.joints;
  const shoulderWidth = Math.max(
    0.1,
    computeJointDistance(joints.left_shoulder, joints.right_shoulder),
  );
  const effectiveLHip =
    joints.left_hip && !joints.left_hip.isMissing
      ? joints.left_hip
      : { ...joints.left_shoulder, y: Math.min(1, joints.left_shoulder.y + shoulderWidth * 1.45) };
  const effectiveRHip =
    joints.right_hip && !joints.right_hip.isMissing
      ? joints.right_hip
      : { ...joints.right_shoulder, y: Math.min(1, joints.right_shoulder.y + shoulderWidth * 1.45) };

  const leftElev = calculateJointAngleDeg(
    effectiveLHip,
    joints.left_shoulder,
    joints.left_wrist,
  );
  const rightElev = calculateJointAngleDeg(
    effectiveRHip,
    joints.right_shoulder,
    joints.right_wrist,
  );
  const activeSide = workingSide;

  const torsoLen = Math.max(
    0.08,
    (computeJointDistance(joints.left_shoulder, effectiveLHip) +
      computeJointDistance(joints.right_shoulder, effectiveRHip)) /
      2,
  );

  const windowFrames = [...recentFrames.slice(-23), frame].filter(
    f =>
      !f.joints[`${activeSide}_shoulder`]?.isMissing &&
      !f.joints[`${activeSide}_wrist`]?.isMissing,
  );

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const bearings: number[] = [];

  for (const f of windowFrames) {
    const sh = f.joints[`${activeSide}_shoulder`];
    const wr = f.joints[`${activeSide}_wrist`];
    const rx = (wr.x - sh.x) / torsoLen;
    const ry = (wr.y - sh.y) / torsoLen;
    minX = Math.min(minX, rx);
    maxX = Math.max(maxX, rx);
    minY = Math.min(minY, ry);
    maxY = Math.max(maxY, ry);
    bearings.push(computeWristBearingDeg(f, activeSide));
  }

  const spanX = Number.isFinite(maxX - minX) ? maxX - minX : 0;
  const spanY = Number.isFinite(maxY - minY) ? maxY - minY : 0;
  const radiusNorm = Number(((spanX + spanY) / 4).toFixed(3));
  const maxSpan = Math.max(spanX, spanY);
  const minSpan = Math.min(spanX, spanY);
  const circularityRatio =
    maxSpan > 0.05 ? Number((minSpan / maxSpan).toFixed(3)) : 0;

  const currentBearing = computeWristBearingDeg(frame, activeSide);
  let angularVelocity: number | null = null;
  if (
    previousResult &&
    previousResult.isReliable &&
    previousResult.primaryAngleDeg !== null
  ) {
    const dtSec = (timestampMs - previousResult.timestampMs) / 1000;
    if (dtSec > 0.005 && dtSec <= 2.0) {
      let diff = Math.abs(currentBearing - previousResult.primaryAngleDeg);
      if (diff > 180) diff = 360 - diff;
      angularVelocity = Number((diff / dtSec).toFixed(1));
    }
  }

  const smoothness = computeMovementSmoothness(bearings);
  const shoulderTiltDeg = calculateHorizontalTiltDeg(
    joints.left_shoulder,
    joints.right_shoulder,
  );
  const trunkLean = calculateTrunkLeanDeg(joints);
  const isActivelyCircling =
    radiusNorm > 0.12 || (angularVelocity !== null && angularVelocity > 12);

  const movementPhase: AnalysisMovementPhase = isActivelyCircling
    ? 'CIRCLING'
    : 'READY';

  const activeElbowDeg = calculateJointAngleDeg(
    joints[`${activeSide}_shoulder`],
    joints[`${activeSide}_elbow`],
    joints[`${activeSide}_wrist`],
  );
  const armElevationDeg = activeSide === 'left' ? leftElev : rightElev;
  const effectiveTargetDeg =
    typeof context.targetAngleDeg === 'number' && context.targetAngleDeg > 0
      ? context.targetAngleDeg
      : protocol.approved_movement_parameters.target_range_deg ?? 110;
  const displayAngles = [
    {
      key: 'arm_elevation',
      labelEn: 'Shoulder Arc',
      labelUr: 'کندھے کا دائرہ',
      shortLabelEn: 'SH',
      valueDeg: armElevationDeg,
      targetDeg: effectiveTargetDeg,
      targetMinDeg: Math.min(effectiveTargetDeg, Math.round(effectiveTargetDeg * 0.60)),
      targetMaxDeg: 180,
      anchorJoint: `${activeSide}_shoulder` as Joint17Name,
    },
    {
      key: 'elbow_extension',
      labelEn: 'Elbow',
      labelUr: 'کہنی',
      shortLabelEn: 'EL',
      valueDeg: activeElbowDeg,
      targetDeg: 170,
      targetMinDeg: 145,
      targetMaxDeg: 180,
      anchorJoint: `${activeSide}_elbow` as Joint17Name,
    },
    {
      key: 'circle_bearing',
      labelEn: 'Orbit',
      labelUr: 'زاویہ گردش',
      shortLabelEn: 'ORB',
      valueDeg: Math.round(currentBearing),
      targetDeg: 360,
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
    activeSide,
    primaryAngleDeg: Math.round(currentBearing),
    rangeOfMotionDeg: armElevationDeg,
    angularVelocityDegPerSec: angularVelocity,
    movementSmoothness: smoothness,
    trunkInclinationDeg: trunkLean.angleDeg,
    leftRightAsymmetryDeg: Math.abs(leftElev - rightElev),
    displayAngles,
    measurements: {
      circumduction_radius_norm: radiusNorm,
      circumduction_circularity_ratio: circularityRatio,
      shoulder_hiking_tilt_deg: shoulderTiltDeg,
      trunk_inclination_deg: trunkLean.angleDeg,
      elbow_extension_angle_deg: activeElbowDeg,
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      trunkSwayDeg: trunkLean.angleDeg,
      shoulderTiltDeg,
      radiusNorm,
      circularityRatio,
    },
    notes: [],
  };
}
