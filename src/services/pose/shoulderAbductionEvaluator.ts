/**
 * RehabIQ Shoulder Abduction Biomechanical Evaluator
 *
 * Implements clinically accurate, interpretable kinematics for Exercise #1 (Shoulder Abduction):
 * - Dynamic active arm detection (unilateral left, unilateral right, bilateral)
 * - Shoulder elevation and abduction excursion angle
 * - Elbow extension validation (detects bent elbow / elbow flexion)
 * - Shoulder hiking detection (detects upper trapezius compensation / shrugging toward ear)
 * - Trunk lateral lean / compensation
 * - Specific affected joint and bone mapping for live white/red AR skeleton feedback
 * - Strict repetition validation criteria (incorrect reps are rejected)
 */

import {
  Joint17Name,
  Joint17Point,
  MovementRuleViolation,
  NormalizedPoseFrame,
} from '../../types';
import {
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
} from '../../utils/geometry';

export {
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
};

export interface ShoulderAbductionAnalysis {
  activeSide: 'left' | 'right' | 'bilateral';
  measuredExcursionDeg: number;
  rawAbductionAngleDeg: number;
  elbowAngleDeg: number;
  shoulderTiltDeg: number;
  earToShoulderDistance: number;
  trunkLeanDeg: number;
  violations: MovementRuleViolation[];
}

/**
 * Evaluates a single pose frame for Shoulder Abduction kinematics and form violations.
 */
export function evaluateShoulderAbductionFrame(
  frame: NormalizedPoseFrame,
  setNo: number,
  repNo: number,
  targetAngleDeg: number = 90,
  workingSide?: 'left' | 'right' | 'bilateral',
): ShoulderAbductionAnalysis {
  const joints = frame.joints;
  const violations: MovementRuleViolation[] = [];

  // 1. Calculate unilateral abduction angles for both left and right arms
  const lHip = joints.left_hip;
  const lShoulder = joints.left_shoulder;
  const lElbow = joints.left_elbow;
  const lWrist = joints.left_wrist;
  const lEar = joints.left_ear.isMissing ? joints.nose : joints.left_ear;

  const rHip = joints.right_hip;
  const rShoulder = joints.right_shoulder;
  const rElbow = joints.right_elbow;
  const rWrist = joints.right_wrist;
  const rEar = joints.right_ear.isMissing ? joints.nose : joints.right_ear;

  const leftValid = !lShoulder.isMissing && !lElbow.isMissing;
  const rightValid = !rShoulder.isMissing && !rElbow.isMissing;

  // When hips are off-frame in waist-up frontal framing, fall back to a vertical torso reference below the shoulder.
  const shoulderWidth =
    !lShoulder.isMissing && !rShoulder.isMissing
      ? Math.max(0.12, Math.abs(lShoulder.x - rShoulder.x))
      : 0.18;
  const effectiveLHip: Joint17Point = !lHip.isMissing
    ? lHip
    : { ...lShoulder, y: Math.min(1, lShoulder.y + shoulderWidth * 1.45) };
  const effectiveRHip: Joint17Point = !rHip.isMissing
    ? rHip
    : { ...rShoulder, y: Math.min(1, rShoulder.y + shoulderWidth * 1.45) };

  const leftRaw = leftValid ? calculateJointAngleDeg(effectiveLHip, lShoulder, lElbow) : 0;
  const rightRaw = rightValid ? calculateJointAngleDeg(effectiveRHip, rShoulder, rElbow) : 0;

  // Baseline arm resting at side is ~16° in frontal view
  const leftExcursion = Math.max(0, leftRaw - 16);
  const rightExcursion = Math.max(0, rightRaw - 16);

  // 2. Determine active moving arm
  let activeSide: 'left' | 'right' | 'bilateral' = 'left';
  let measuredExcursionDeg = leftExcursion;
  let rawAbductionAngleDeg = leftRaw;

  if (workingSide === 'bilateral') {
    activeSide = 'bilateral';
    measuredExcursionDeg = Math.round((leftExcursion + rightExcursion) / 2);
    rawAbductionAngleDeg = Math.round((leftRaw + rightRaw) / 2);
  } else if (workingSide === 'right') {
    activeSide = 'right';
    measuredExcursionDeg = rightExcursion;
    rawAbductionAngleDeg = rightRaw;
  } else if (workingSide === 'left') {
    activeSide = 'left';
    measuredExcursionDeg = leftExcursion;
    rawAbductionAngleDeg = leftRaw;
  } else if (rightExcursion > leftExcursion + 6) {
    activeSide = 'right';
    measuredExcursionDeg = rightExcursion;
    rawAbductionAngleDeg = rightRaw;
  } else if (
    leftExcursion >= 20 &&
    rightExcursion >= 20 &&
    Math.abs(leftExcursion - rightExcursion) <= 15
  ) {
    activeSide = 'bilateral';
    measuredExcursionDeg = Math.round((leftExcursion + rightExcursion) / 2);
    rawAbductionAngleDeg = Math.round((leftRaw + rightRaw) / 2);
  }

  // 3. Elbow Extension Validation (Straight Arm Check)
  // Above ~130° overhead elevation, 2D frontal projection foreshortens a straight arm;
  // keep strict elbow extension check during active abduction up to 130° so valid ~180° overhead reps pass.
  let activeElbowAngle = 180;
  if (activeSide === 'left' || activeSide === 'bilateral') {
    if (!lShoulder.isMissing && !lElbow.isMissing && !lWrist.isMissing) {
      const leftElbowAngle = calculateJointAngleDeg(lShoulder, lElbow, lWrist);
      activeElbowAngle = leftElbowAngle;
      // When arm is actively elevated below full overhead foreshortening, elbow must remain extended (>= 145°)
      if (leftExcursion >= 20 && leftRaw <= 130 && leftElbowAngle < 145) {
        violations.push({
          code: 'BENT_ELBOW_LEFT',
          title_en: 'Left elbow bent',
          title_ur: 'بائیں کہنی مڑی ہوئی ہے',
          cue_en: 'Keep your elbow straight.',
          cue_ur: 'اپنی کہنی کو سیدھا رکھیں۔',
          severity: 'Needs focus',
          set_no: setNo,
          rep_no: repNo,
          timestamp_ms: frame.timestampMs,
          measured_angle_deg: leftElbowAngle,
          target_angle_deg: 175,
          affectedJoints: ['left_shoulder', 'left_elbow', 'left_wrist'],
          affectedBones: [
            ['left_shoulder', 'left_elbow'],
            ['left_elbow', 'left_wrist'],
          ],
        });
      }
    }
  }

  if (activeSide === 'right' || activeSide === 'bilateral') {
    if (!rShoulder.isMissing && !rElbow.isMissing && !rWrist.isMissing) {
      const rightElbowAngle = calculateJointAngleDeg(rShoulder, rElbow, rWrist);
      if (activeSide === 'right') {
        activeElbowAngle = rightElbowAngle;
      }
      if (rightExcursion >= 20 && rightRaw <= 130 && rightElbowAngle < 145) {
        violations.push({
          code: 'BENT_ELBOW_RIGHT',
          title_en: 'Right elbow bent',
          title_ur: 'دائیں کہنی مڑی ہوئی ہے',
          cue_en: 'Keep your elbow straight.',
          cue_ur: 'اپنی کہنی کو سیدھا رکھیں۔',
          severity: 'Needs focus',
          set_no: setNo,
          rep_no: repNo,
          timestamp_ms: frame.timestampMs,
          measured_angle_deg: rightElbowAngle,
          target_angle_deg: 175,
          affectedJoints: ['right_shoulder', 'right_elbow', 'right_wrist'],
          affectedBones: [
            ['right_shoulder', 'right_elbow'],
            ['right_elbow', 'right_wrist'],
          ],
        });
      }
    }
  }

  // 4. Shoulder Hiking / Shrug Check (Upper Trapezius Compensation)
  // Scale ear-to-shoulder threshold relative to torso height so full-body camera distances
  // do not falsely trigger hiking, and allow natural scapular upward rotation above 115° overhead.
  const shoulderTilt =
    !lShoulder.isMissing && !rShoulder.isMissing
      ? calculateHorizontalTiltDeg(lShoulder, rShoulder)
      : 0;

  const torsoHeightSamples: number[] = [];
  if (!lShoulder.isMissing && !lHip.isMissing) {
    torsoHeightSamples.push(Math.abs(lHip.y - lShoulder.y));
  }
  if (!rShoulder.isMissing && !rHip.isMissing) {
    torsoHeightSamples.push(Math.abs(rHip.y - rShoulder.y));
  }
  const torsoHeight =
    torsoHeightSamples.length > 0
      ? Math.max(
          0.08,
          torsoHeightSamples.reduce((a, b) => a + b, 0) / torsoHeightSamples.length,
        )
      : 0.30;
  const minEarShoulderGap = torsoHeight * 0.15;
  const minAsymmetricElevation = torsoHeight * 0.125;

  let activeEarDist = 0.12;

  if (activeSide === 'left' || activeSide === 'bilateral') {
    if (!lShoulder.isMissing && !lEar.isMissing) {
      // In normalized coordinates, smaller Y means higher in the image
      const verticalGap = lShoulder.y - lEar.y;
      activeEarDist = verticalGap;
      const isElevatedAboveRight =
        !rShoulder.isMissing &&
        rShoulder.y - lShoulder.y > minAsymmetricElevation &&
        shoulderTilt > 9;
      const isNarrowedToEar = verticalGap < minEarShoulderGap;

      if (leftExcursion >= 20 && leftRaw <= 115 && (isElevatedAboveRight || isNarrowedToEar)) {
        violations.push({
          code: 'SHOULDER_HIKING_LEFT',
          title_en: 'Left shoulder hiked toward ear',
          title_ur: 'بایاں کندھا کان کی طرف اٹھا ہوا',
          cue_en: 'Keep your shoulder relaxed; do not lift it toward your ear.',
          cue_ur: 'اپنے کندھے کو ڈھیلا رکھیں، اسے کان کی طرف نہ اٹھائیں۔',
          severity: 'Needs focus',
          set_no: setNo,
          rep_no: repNo,
          timestamp_ms: frame.timestampMs,
          measured_angle_deg: shoulderTilt,
          target_angle_deg: 0,
          affectedJoints: ['left_shoulder', 'left_ear', 'nose'],
          affectedBones: [
            ['left_shoulder', 'right_shoulder'],
          ],
        });
      }
    }
  }

  if (activeSide === 'right' || activeSide === 'bilateral') {
    if (!rShoulder.isMissing && !rEar.isMissing) {
      const verticalGap = rShoulder.y - rEar.y;
      if (activeSide === 'right') {
        activeEarDist = verticalGap;
      }
      const isElevatedAboveLeft =
        !lShoulder.isMissing &&
        lShoulder.y - rShoulder.y > minAsymmetricElevation &&
        shoulderTilt > 9;
      const isNarrowedToEar = verticalGap < minEarShoulderGap;

      if (rightExcursion >= 20 && rightRaw <= 115 && (isElevatedAboveLeft || isNarrowedToEar)) {
        violations.push({
          code: 'SHOULDER_HIKING_RIGHT',
          title_en: 'Right shoulder hiked toward ear',
          title_ur: 'دایاں کندھا کان کی طرف اٹھا ہوا',
          cue_en: 'Keep your shoulder relaxed; do not lift it toward your ear.',
          cue_ur: 'اپنے کندھے کو ڈھیلا رکھیں، اسے کان کی طرف نہ اٹھائیں۔',
          severity: 'Needs focus',
          set_no: setNo,
          rep_no: repNo,
          timestamp_ms: frame.timestampMs,
          measured_angle_deg: shoulderTilt,
          target_angle_deg: 0,
          affectedJoints: ['right_shoulder', 'right_ear', 'nose'],
          affectedBones: [
            ['left_shoulder', 'right_shoulder'],
          ],
        });
      }
    }
  }

  // 5. Trunk Lateral Lean / Compensation
  const trunkLean = calculateTrunkLeanDeg(joints);
  const isOppositeLean =
    (activeSide === 'left' && trunkLean.direction === 'right' && trunkLean.angleDeg > 9) ||
    (activeSide === 'right' && trunkLean.direction === 'left' && trunkLean.angleDeg > 9) ||
    trunkLean.angleDeg > 12;

  if (measuredExcursionDeg >= 18 && isOppositeLean) {
    violations.push({
      code: 'TRUNK_LEAN',
      title_en: `Trunk leaned ${trunkLean.direction}`,
      title_ur: `دھڑ ${trunkLean.direction === 'right' ? 'دائیں' : 'بائیں'} طرف جھک گیا`,
      cue_en: 'Avoid leaning your body to the side; keep your trunk upright.',
      cue_ur: 'جسم کو سائیڈ میں جھکانے سے گریز کریں؛ دھڑ سیدھا رکھیں۔',
      severity: 'Needs focus',
      set_no: setNo,
      rep_no: repNo,
      timestamp_ms: frame.timestampMs,
      measured_angle_deg: trunkLean.angleDeg,
      target_angle_deg: 0,
      affectedJoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'],
      affectedBones: [
        ['left_shoulder', 'right_shoulder'],
        ['left_shoulder', 'left_hip'],
        ['right_shoulder', 'right_hip'],
        ['left_hip', 'right_hip'],
      ],
    });
  }

  return {
    activeSide,
    measuredExcursionDeg,
    rawAbductionAngleDeg,
    elbowAngleDeg: activeElbowAngle,
    shoulderTiltDeg: shoulderTilt,
    earToShoulderDistance: activeEarDist,
    trunkLeanDeg: trunkLean.angleDeg,
    violations,
  };
}
