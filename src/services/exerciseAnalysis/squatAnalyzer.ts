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

function computeBilateralSquatFlexion(frame: NormalizedPoseFrame): {
  leftKneeInteriorDeg: number;
  rightKneeInteriorDeg: number;
  avgKneeInteriorDeg: number;
  squatFlexionExcursionDeg: number;
  isSideProfile: boolean;
} {
  const j = frame.joints;
  const leftKneeInteriorDeg = calculateJointAngleDeg(
    j.left_hip,
    j.left_knee,
    j.left_ankle,
  );
  const rightKneeInteriorDeg = calculateJointAngleDeg(
    j.right_hip,
    j.right_knee,
    j.right_ankle,
  );

  const hipWidth = Math.abs(j.left_hip.x - j.right_hip.x);
  const isSideProfile = hipWidth <= 0.07;
  const leftConf =
    (j.left_hip.confidence + j.left_knee.confidence + j.left_ankle.confidence) /
    3;
  const rightConf =
    (j.right_hip.confidence +
      j.right_knee.confidence +
      j.right_ankle.confidence) /
    3;

  // In true side view, prefer the higher-confidence near leg when the occluded far leg
  // has lower tracking confidence, while using the bilateral average in frontal/oblique views.
  let avgKneeInteriorDeg: number;
  if (isSideProfile && Math.abs(leftConf - rightConf) >= 0.08) {
    avgKneeInteriorDeg =
      leftConf >= rightConf ? leftKneeInteriorDeg : rightKneeInteriorDeg;
  } else {
    avgKneeInteriorDeg = Math.round(
      (leftKneeInteriorDeg + rightKneeInteriorDeg) / 2,
    );
  }

  const squatFlexionExcursionDeg = Math.max(0, 180 - avgKneeInteriorDeg);
  return {
    leftKneeInteriorDeg,
    rightKneeInteriorDeg,
    avgKneeInteriorDeg,
    squatFlexionExcursionDeg,
    isSideProfile,
  };
}

/**
 * Exercise-specific movement analyzer for Squat — REHAB24-6 Original Paper Ex6 (App ID 7).
 *
 * Original Paper Metrics (Černek et al., SISAP 2024):
 * - Bilateral knee flexion angle & squat depth excursion (180° - interior knee angle)
 * - Bilateral hip flexion angle
 * - Trunk forward/lateral inclination angle
 * - Medial knee valgus alignment proxy (normalized inward knee collapse)
 * - Left-right knee flexion symmetry
 */
export function analyzeSquatFrame(
  frame: NormalizedPoseFrame | null | undefined,
  context: MovementAnalysisContext,
): MovementAnalysisResult {
  const { protocol, recentFrames = [], previousResult } = context;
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

  const j = frame.joints;
  const {
    leftKneeInteriorDeg,
    rightKneeInteriorDeg,
    avgKneeInteriorDeg,
    squatFlexionExcursionDeg,
    isSideProfile,
  } = computeBilateralSquatFlexion(frame);

  const hasShoulders =
    !j.left_shoulder?.isMissing && !j.right_shoulder?.isMissing;

  let hipFlexionExcursionDeg = 0;
  let trunkInclinationDeg = 0;
  if (hasShoulders) {
    const leftHipInt = calculateJointAngleDeg(
      j.left_shoulder,
      j.left_hip,
      j.left_knee,
    );
    const rightHipInt = calculateJointAngleDeg(
      j.right_shoulder,
      j.right_hip,
      j.right_knee,
    );
    hipFlexionExcursionDeg = Math.max(
      0,
      180 - Math.round((leftHipInt + rightHipInt) / 2),
    );

    const midSh = {
      x: 0.5 * (j.left_shoulder.x + j.right_shoulder.x),
      y: 0.5 * (j.left_shoulder.y + j.right_shoulder.y),
    };
    const midHip = {
      x: 0.5 * (j.left_hip.x + j.right_hip.x),
      y: 0.5 * (j.left_hip.y + j.right_hip.y),
    };
    trunkInclinationDeg = computeVerticalInclinationDeg(midSh, midHip);
  }

  // Frontal-plane medial knee valgus proxy (positive = inward collapse toward body midline).
  // Require knees to actually converge relative to hip/ankle spread so parallel sagittal knee
  // travel in side-oblique views never produces false valgus.
  const hipWidth = Math.abs(j.left_hip.x - j.right_hip.x);
  const ankleWidth = Math.abs(j.left_ankle.x - j.right_ankle.x);
  const kneeWidth = Math.abs(j.left_knee.x - j.right_knee.x);
  let kneeValgusOffsetNorm = 0;
  if (hipWidth > 0.06 && ankleWidth > 0.06) {
    const refWidth = Math.min(hipWidth, ankleWidth);
    const kneeNarrowing = (refWidth - kneeWidth) / refWidth;
    if (kneeNarrowing > 0.08) {
      const midHipX = 0.5 * (j.left_hip.x + j.right_hip.x);
      const leftSideSign = j.left_hip.x >= midHipX ? 1 : -1;
      const rightSideSign = -leftSideSign;

      const leftLineMidX = 0.5 * (j.left_hip.x + j.left_ankle.x);
      const rightLineMidX = 0.5 * (j.right_hip.x + j.right_ankle.x);

      const leftInward = ((leftLineMidX - j.left_knee.x) * leftSideSign) / hipWidth;
      const rightInward = ((rightLineMidX - j.right_knee.x) * rightSideSign) / hipWidth;
      kneeValgusOffsetNorm = Number(
        Math.max(0, leftInward, rightInward).toFixed(3),
      );
    }
  }

  // Only evaluate left-right knee asymmetry when BOTH legs are genuinely unoccluded
  // in frontal/oblique view; in side profile the far leg is occluded behind the near leg.
  const kneeAsymmetryDeg = isSideProfile
    ? 0
    : Math.abs(leftKneeInteriorDeg - rightKneeInteriorDeg);

  const angularVelocity = computeAngularVelocityDegPerSec(
    squatFlexionExcursionDeg,
    timestampMs,
    previousResult,
  );

  const angleSeries = [...recentFrames.slice(-11), frame]
    .filter(
      f =>
        !f.joints.left_hip?.isMissing &&
        !f.joints.left_knee?.isMissing &&
        !f.joints.left_ankle?.isMissing &&
        !f.joints.right_hip?.isMissing &&
        !f.joints.right_knee?.isMissing &&
        !f.joints.right_ankle?.isMissing,
    )
    .map(f => computeBilateralSquatFlexion(f).squatFlexionExcursionDeg);
  const smoothness = computeMovementSmoothness(angleSeries);

  const prevAngle = previousResult?.primaryAngleDeg ?? squatFlexionExcursionDeg;
  const delta = squatFlexionExcursionDeg - prevAngle;
  const restBaseline = protocol.approved_movement_parameters.rest_angle_deg ?? 15;

  let movementPhase: AnalysisMovementPhase = 'READY';
  if (squatFlexionExcursionDeg <= restBaseline) {
    movementPhase = 'READY';
  } else if (delta > 1.5) {
    movementPhase = 'LOWERING';
  } else if (delta < -1.5) {
    movementPhase = 'RAISING';
  } else {
    movementPhase = 'HOLD';
  }

  return {
    exerciseId: protocol.exercise_id,
    onnxExerciseId: protocol.onnx_exercise_id,
    rehab246PaperCode: 'Ex6',
    protocolVersion: protocol.protocol_version,
    timestampMs,
    trackingStatus: 'sufficient',
    isReliable: true,
    averageConfidence: reliability.averageConfidence,
    missingJoints: [],
    lowConfidenceJoints: [],
    movementPhase,
    activeSide: 'bilateral',
    primaryAngleDeg: squatFlexionExcursionDeg,
    rangeOfMotionDeg: squatFlexionExcursionDeg,
    angularVelocityDegPerSec: angularVelocity,
    movementSmoothness: smoothness,
    trunkInclinationDeg,
    leftRightAsymmetryDeg: kneeAsymmetryDeg,
    displayAngles: (() => {
      const effectiveTargetDeg =
        typeof context.targetAngleDeg === 'number' && context.targetAngleDeg > 0
          ? context.targetAngleDeg
          : protocol.approved_movement_parameters.target_range_deg ?? 90;
      const targetInteriorDeg = Math.max(50, 180 - effectiveTargetDeg);
      return [
      {
        key: 'knee_flexion',
        labelEn: 'Knee',
        labelUr: 'گھٹنا',
        shortLabelEn: 'KN',
        valueDeg: avgKneeInteriorDeg,
        targetDeg: targetInteriorDeg,
        targetMinDeg: Math.max(45, targetInteriorDeg - 15),
        targetMaxDeg: Math.min(165, 180 - Math.round(effectiveTargetDeg * 0.88)),
        anchorJoint: 'right_knee',
      },
      {
        key: 'hip_flexion',
        labelEn: 'Hip Flex',
        labelUr: 'کولہا',
        shortLabelEn: 'HIP',
        valueDeg: hipFlexionExcursionDeg,
        targetDeg: 85,
        targetMinDeg: 65,
        targetMaxDeg: 115,
        anchorJoint: 'right_hip',
      },
      {
        key: 'trunk_lean',
        labelEn: 'Trunk',
        labelUr: 'دھڑ',
        shortLabelEn: 'TRK',
        valueDeg: trunkInclinationDeg,
        targetDeg: 15,
        targetMinDeg: 0,
        targetMaxDeg: 30,
        anchorJoint: 'right_shoulder',
      },
      {
        key: 'knee_symmetry',
        labelEn: 'Sym Δ',
        labelUr: 'توازن',
        valueDeg: kneeAsymmetryDeg,
      },
      ];
    })(),
    measurements: {
      squat_depth_knee_angle_deg: squatFlexionExcursionDeg,
      knee_flexion_angle_deg: avgKneeInteriorDeg,
      hip_flexion_angle_deg: hipFlexionExcursionDeg,
      trunk_inclination_deg: trunkInclinationDeg,
      knee_valgus_offset_norm: kneeValgusOffsetNorm,
      left_right_asymmetry_deg: kneeAsymmetryDeg,
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      leftKneeInteriorDeg,
      rightKneeInteriorDeg,
      avgKneeInteriorDeg,
      squatFlexionExcursionDeg,
      hipFlexionExcursionDeg,
      trunkInclinationDeg,
      kneeValgusOffsetNorm,
      kneeAsymmetryDeg,
    },
    notes: [],
  };
}
