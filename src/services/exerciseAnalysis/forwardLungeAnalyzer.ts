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

function computeLungeKinematics(
  frame: NormalizedPoseFrame,
  workingSide?: 'left' | 'right',
): {
  frontSide: 'left' | 'right';
  frontKneeInteriorDeg: number;
  backKneeInteriorDeg: number;
  frontKneeFlexionExcursionDeg: number;
  frontHipFlexionDeg: number;
  backHipFlexionDeg: number;
  strideLengthNorm: number;
  kneeOverToeOffsetNorm: number;
  trunkInclinationDeg: number;
  workingSide?: 'left' | 'right';
} {
  const j = frame.joints;
  const hasJoint = (name: Joint17Name) =>
    Boolean(j[name] && !j[name].isMissing && j[name].confidence >= 0.3);

  const leftLegVisible = hasJoint('left_hip') && hasJoint('left_knee') && hasJoint('left_ankle');
  const rightLegVisible = hasJoint('right_hip') && hasJoint('right_knee') && hasJoint('right_ankle');

  const leftKneeInt = leftLegVisible
    ? calculateJointAngleDeg(j.left_hip, j.left_knee, j.left_ankle)
    : 180;
  const rightKneeInt = rightLegVisible
    ? calculateJointAngleDeg(j.right_hip, j.right_knee, j.right_ankle)
    : 180;

  const leftSh = hasJoint('left_shoulder') ? j.left_shoulder : j.right_shoulder;
  const rightSh = hasJoint('right_shoulder') ? j.right_shoulder : j.left_shoulder;

  const leftHipFlex = leftLegVisible
    ? Math.max(0, 180 - calculateJointAngleDeg(leftSh, j.left_hip, j.left_knee))
    : 0;
  const rightHipFlex = rightLegVisible
    ? Math.max(0, 180 - calculateJointAngleDeg(rightSh, j.right_hip, j.right_knee))
    : 0;

  // View-invariant front leg detection (REHAB24-6 Ex5 unilateral freedom):
  // Respects locked workingSide when provided; falls back to visible leg if far leg occluded.
  let frontSide: 'left' | 'right' = workingSide ?? (leftLegVisible ? 'left' : 'right');
  if (!workingSide && leftLegVisible && rightLegVisible) {
    if (rightHipFlex > leftHipFlex + 6) {
      frontSide = 'right';
    } else if (leftHipFlex > rightHipFlex + 6) {
      frontSide = 'left';
    } else if (rightKneeInt < leftKneeInt - 4) {
      frontSide = 'right';
    }
  }

  const backSide: 'left' | 'right' = frontSide === 'left' ? 'right' : 'left';
  const backLegVisible = backSide === 'left' ? leftLegVisible : rightLegVisible;
  const frontKneeInteriorDeg = frontSide === 'left' ? leftKneeInt : rightKneeInt;
  const backKneeInteriorDeg = backLegVisible
    ? backSide === 'left' ? leftKneeInt : rightKneeInt
    : frontKneeInteriorDeg;
  const frontKneeFlexionExcursionDeg = Math.max(0, 180 - frontKneeInteriorDeg);
  const frontHipFlexionDeg = frontSide === 'left' ? leftHipFlex : rightHipFlex;
  const backHipFlexionDeg = backLegVisible
    ? backSide === 'left' ? leftHipFlex : rightHipFlex
    : 0;

  const frontHip = j[`${frontSide}_hip`];
  const backHip = hasJoint(`${backSide}_hip`) ? j[`${backSide}_hip`] : frontHip;
  const midSh = {
    x: 0.5 * (leftSh.x + rightSh.x),
    y: 0.5 * (leftSh.y + rightSh.y),
  };
  const midHip = {
    x: 0.5 * (frontHip.x + backHip.x),
    y: 0.5 * (frontHip.y + backHip.y),
  };
  const trunkInclinationDeg = computeVerticalInclinationDeg(midSh, midHip);

  const torsoHeight = Math.max(
    0.08,
    Math.hypot(midSh.x - midHip.x, midSh.y - midHip.y),
  );
  const strideLengthNorm = backLegVisible
    ? Number((Math.abs(j.left_ankle.x - j.right_ankle.x) / torsoHeight).toFixed(3))
    : 0;

  // Measure whether front knee pushes excessively past front ankle in the forward stride direction.
  // Use thigh forward vector (frontKnee.x - frontHip.x) when clear so far-leg occlusion or
  // camera mirroring never flips the stride sign.
  const frontAnkle = j[`${frontSide}_ankle`];
  const backAnkle = j[`${backSide}_ankle`];
  const frontKnee = j[`${frontSide}_knee`];
  const thighDx = frontKnee.x - frontHip.x;
  const strideDir =
    Math.abs(thighDx) >= 0.025
      ? thighDx >= 0 ? 1 : -1
      : backLegVisible
        ? frontAnkle.x >= backAnkle.x ? 1 : -1
        : 1;
  const forwardOverAnkle = ((frontKnee.x - frontAnkle.x) * strideDir) / torsoHeight;
  const kneeOverToeOffsetNorm = Number(Math.max(0, forwardOverAnkle).toFixed(3));

  return {
    frontSide,
    frontKneeInteriorDeg,
    backKneeInteriorDeg,
    frontKneeFlexionExcursionDeg,
    frontHipFlexionDeg,
    backHipFlexionDeg,
    strideLengthNorm,
    kneeOverToeOffsetNorm,
    trunkInclinationDeg,
  };
}

/**
 * Exercise-specific movement analyzer for Forward Lunge — REHAB24-6 Original Paper Ex5 (App ID 9).
 *
 * Original Paper Metrics (Černek et al., SISAP 2024):
 * - "Pushing a knee of the back leg down while keeping a right angle (90°) on the front knee."
 * - Dynamic front/back leg detection (unilateral leg choice)
 * - Front knee interior angle (target ~90°) and flexion excursion
 * - Back knee interior angle (lowering depth)
 * - Trunk inclination angle
 * - Front knee-over-ankle offset & foot stride length
 */
export function analyzeForwardLungeFrame(
  frame: NormalizedPoseFrame | null | undefined,
  context: MovementAnalysisContext,
): MovementAnalysisResult {
  const { protocol, recentFrames = [], previousResult, workingSide } = context;
  const lungeWorkingSide = workingSide === 'left' || workingSide === 'right'
    ? workingSide
    : undefined;
  const timestampMs = frame?.timestampMs ?? Date.now();
  // In side-profile lunges, the far-side trailing ankle/knee can be naturally occluded behind
  // the front leg. Require the working front leg when locked (or either complete leg when unlocked)
  // so brief far-leg occlusion never destroys a valid lunge repetition.
  const leftLegJoints: Joint17Name[] = ['left_hip', 'left_knee', 'left_ankle'];
  const rightLegJoints: Joint17Name[] = ['right_hip', 'right_knee', 'right_ankle'];
  const leftRel = evaluateLandmarkReliability(frame, leftLegJoints, protocol);
  const rightRel = evaluateLandmarkReliability(frame, rightLegJoints, protocol);

  const reliability =
    lungeWorkingSide === 'left'
      ? leftRel
      : lungeWorkingSide === 'right'
        ? rightRel
        : leftRel.isReliable
          ? leftRel
          : rightRel;

  if (!reliability.isReliable || !frame) {
    return buildUnreliableAnalysisResult(protocol, timestampMs, reliability);
  }

  // Require at least one visible shoulder for trunk & hip flexion geometry
  const hasAnyShoulder =
    (!frame.joints.left_shoulder?.isMissing &&
      frame.joints.left_shoulder.confidence >= reliability.minConfidenceUsed) ||
    (!frame.joints.right_shoulder?.isMissing &&
      frame.joints.right_shoulder.confidence >= reliability.minConfidenceUsed);
  if (!hasAnyShoulder) {
    return buildUnreliableAnalysisResult(protocol, timestampMs, {
      ...reliability,
      trackingStatus: 'insufficient_landmarks',
      isReliable: false,
      missingJoints: ['left_shoulder', 'right_shoulder'],
    });
  }

  const kin = computeLungeKinematics(frame, lungeWorkingSide);

  const angularVelocity = computeAngularVelocityDegPerSec(
    kin.frontKneeFlexionExcursionDeg,
    timestampMs,
    previousResult,
  );

  const angleSeries = [...recentFrames.slice(-11), frame]
    .filter(
      f =>
        !f.joints.left_hip?.isMissing &&
        !f.joints.right_hip?.isMissing &&
        !f.joints.left_knee?.isMissing &&
        !f.joints.right_knee?.isMissing &&
        !f.joints.left_ankle?.isMissing &&
        !f.joints.right_ankle?.isMissing &&
        (!f.joints.left_shoulder?.isMissing || !f.joints.right_shoulder?.isMissing),
    )
    .map(f => computeLungeKinematics(f, lungeWorkingSide).frontKneeFlexionExcursionDeg);
  const smoothness = computeMovementSmoothness(angleSeries);

  const prevAngle =
    previousResult?.primaryAngleDeg ?? kin.frontKneeFlexionExcursionDeg;
  const delta = kin.frontKneeFlexionExcursionDeg - prevAngle;
  const restBaseline = protocol.approved_movement_parameters.rest_angle_deg ?? 15;

  let movementPhase: AnalysisMovementPhase = 'READY';
  if (kin.frontKneeFlexionExcursionDeg <= restBaseline) {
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
    rehab246PaperCode: 'Ex5',
    protocolVersion: protocol.protocol_version,
    timestampMs,
    trackingStatus: 'sufficient',
    isReliable: true,
    averageConfidence: reliability.averageConfidence,
    missingJoints: [],
    lowConfidenceJoints: [],
    movementPhase,
    activeSide: kin.frontSide,
    primaryAngleDeg: kin.frontKneeFlexionExcursionDeg,
    rangeOfMotionDeg: kin.frontKneeFlexionExcursionDeg,
    angularVelocityDegPerSec: angularVelocity,
    movementSmoothness: smoothness,
    trunkInclinationDeg: kin.trunkInclinationDeg,
    leftRightAsymmetryDeg: Math.abs(
      kin.frontKneeInteriorDeg - kin.backKneeInteriorDeg,
    ),
    displayAngles: (() => {
      const effectiveTargetDeg =
        typeof context.targetAngleDeg === 'number' && context.targetAngleDeg > 0
          ? context.targetAngleDeg
          : protocol.approved_movement_parameters.target_range_deg ?? 95;
      const targetInteriorDeg = Math.max(55, 180 - effectiveTargetDeg);
      return [
      {
        key: 'front_knee',
        labelEn: 'Front Knee',
        labelUr: 'سامنے گھٹنا',
        shortLabelEn: 'FK',
        valueDeg: kin.frontKneeInteriorDeg,
        targetDeg: targetInteriorDeg,
        targetMinDeg: Math.max(50, targetInteriorDeg - 15),
        targetMaxDeg: Math.min(165, 180 - Math.round(effectiveTargetDeg * 0.85)),
        anchorJoint: `${kin.frontSide}_knee`,
      },
      {
        key: 'back_knee',
        labelEn: 'Back Knee',
        labelUr: 'پچھلا گھٹنا',
        shortLabelEn: 'BK',
        valueDeg: kin.backKneeInteriorDeg,
        targetDeg: 90,
        targetMinDeg: 75,
        targetMaxDeg: 110,
        anchorJoint: kin.frontSide === 'left' ? 'right_knee' : 'left_knee',
      },
      {
        key: 'trunk_lean',
        labelEn: 'Trunk',
        labelUr: 'دھڑ',
        shortLabelEn: 'TRK',
        valueDeg: kin.trunkInclinationDeg,
        targetDeg: 0,
        targetMinDeg: 0,
        targetMaxDeg: 15,
        anchorJoint: `${kin.frontSide}_shoulder`,
      },
      ];
    })(),
    measurements: {
      front_knee_angle_deg: kin.frontKneeInteriorDeg,
      back_knee_angle_deg: kin.backKneeInteriorDeg,
      knee_flexion_angle_deg: kin.frontKneeInteriorDeg,
      hip_flexion_angle_deg: kin.frontHipFlexionDeg,
      trunk_inclination_deg: kin.trunkInclinationDeg,
      stride_length_norm: kin.strideLengthNorm,
      knee_over_toe_offset_norm: kin.kneeOverToeOffsetNorm,
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      frontSide: kin.frontSide,
      oppositeHipFlexionDeg: kin.backHipFlexionDeg,
      frontKneeInteriorDeg: kin.frontKneeInteriorDeg,
      backKneeInteriorDeg: kin.backKneeInteriorDeg,
      frontKneeFlexionExcursionDeg: kin.frontKneeFlexionExcursionDeg,
      frontHipFlexionDeg: kin.frontHipFlexionDeg,
      trunkInclinationDeg: kin.trunkInclinationDeg,
      strideLengthNorm: kin.strideLengthNorm,
      kneeOverToeOffsetNorm: kin.kneeOverToeOffsetNorm,
    },
    notes: [],
  };
}
