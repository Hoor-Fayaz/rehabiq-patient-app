/**
 * RehabIQ Exercise-Specific Repetition Validator
 *
 * Enforces strict biomechanical repetition validation for the five supported exercises:
 *   1. Shoulder Abduction (App ID 1, ONNX ID 2)
 *   2. Shoulder External Rotation (App ID 2, ONNX ID 4)
 *   3. Shoulder Circumduction (App ID 3, ONNX ID 3)
 *   4. Hip Flexion (App ID 5, ONNX ID 0)
 *   5. Lumbar Flexion (App ID 10, ONNX ID 1)
 *
 * A repetition is ONLY accepted when the patient completes a full, directionally valid,
 * form-compliant cycle of the currently selected exercise with reliable tracking throughout.
 */

import {
  Joint17Name,
  MovementRuleViolation,
  NormalizedPoseFrame,
} from '../../types';
import {
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
} from '../../utils/geometry';
import {
  computeJointDistance,
  computeVerticalInclinationDeg,
} from '../exerciseAnalysis/analysisMath';
import { MovementAnalysisResult } from '../exerciseAnalysis/types';
import { ShoulderAbductionAnalysis } from './shoulderAbductionEvaluator';

export interface CircumductionCycleTracker {
  activeSide: 'left' | 'right' | null;
  direction: -1 | 0 | 1;
  startBearingDeg: number | null;
  lastBearingDeg: number | null;
  lastElbowBearingDeg: number | null;
  signedWristSweepDeg: number;
  signedElbowSweepDeg: number;
  oppositeSweepDeg: number;
  quadrantsMask: number;
  elbowQuadrantsMask: number;
  minWristX: number;
  maxWristX: number;
  minWristY: number;
  maxWristY: number;
  minElbowX: number;
  maxElbowX: number;
  minElbowY: number;
  maxElbowY: number;
  frameCount: number;
  cycleStartTimestampMs: number | null;
  hasCriticalViolation: boolean;
}

export interface CyclicRepTracker {
  hasValidatedStartPosition: boolean;
  cycleStartTimestampMs: number | null;
  cycleActiveSide: 'left' | 'right' | 'bilateral' | null;
  startPosture: 'standing' | 'supine' | null;
  startTrunkInclinationDeg: number | null;
  peakTrunkInclinationDeg: number;
  startKneeY: number | null;
  minKneeY: number;
  startThighAngleDeg: number | null;
  peakThighDeltaDeg: number;
  concentricMaxDeg: number;
  eccentricMinDeg: number;
  directionReversals: number;
  validPeakObserved: boolean;
  frameCountInCycle: number;
  lastFrameTimestampMs: number | null;
  lastExcursionDeg: number;
}

export function createInitialCircumductionTracker(): CircumductionCycleTracker {
  return {
    activeSide: null,
    direction: 0,
    startBearingDeg: null,
    lastBearingDeg: null,
    lastElbowBearingDeg: null,
    signedWristSweepDeg: 0,
    signedElbowSweepDeg: 0,
    oppositeSweepDeg: 0,
    quadrantsMask: 0,
    elbowQuadrantsMask: 0,
    minWristX: Infinity,
    maxWristX: -Infinity,
    minWristY: Infinity,
    maxWristY: -Infinity,
    minElbowX: Infinity,
    maxElbowX: -Infinity,
    minElbowY: Infinity,
    maxElbowY: -Infinity,
    frameCount: 0,
    cycleStartTimestampMs: null,
    hasCriticalViolation: false,
  };
}

export function createInitialCyclicRepTracker(): CyclicRepTracker {
  return {
    hasValidatedStartPosition: false,
    cycleStartTimestampMs: null,
    cycleActiveSide: null,
    startPosture: null,
    startTrunkInclinationDeg: null,
    peakTrunkInclinationDeg: 0,
    startKneeY: null,
    minKneeY: Infinity,
    startThighAngleDeg: null,
    peakThighDeltaDeg: 0,
    concentricMaxDeg: 0,
    eccentricMinDeg: Infinity,
    directionReversals: 0,
    validPeakObserved: false,
    frameCountInCycle: 0,
    lastFrameTimestampMs: null,
    lastExcursionDeg: 0,
  };
}

/**
 * Signed angular difference in degrees normalized to (-180, 180].
 */
export function normalizeSignedAngleDeltaDeg(deltaDeg: number): number {
  let d = ((deltaDeg + 540) % 360) - 180;
  if (d <= -180) {
    d += 360;
  }
  return d;
}

/**
 * Smallest unsigned angular distance between two bearings in [0, 180].
 */
export function angularDistanceDeg(aDeg: number, bDeg: number): number {
  return Math.abs(normalizeSignedAngleDeltaDeg(aDeg - bDeg));
}

export function countSetBits(mask: number): number {
  let count = 0;
  let m = mask;
  while (m > 0) {
    count += m & 1;
    m >>= 1;
  }
  return count;
}

function getTorsoLength(frame: NormalizedPoseFrame): number {
  const ls = frame.joints.left_shoulder;
  const rs = frame.joints.right_shoulder;
  const lh = frame.joints.left_hip;
  const rh = frame.joints.right_hip;
  const samples: number[] = [];
  if (ls && !ls.isMissing && lh && !lh.isMissing) {
    samples.push(computeJointDistance(ls, lh));
  }
  if (rs && !rs.isMissing && rh && !rh.isMissing) {
    samples.push(computeJointDistance(rs, rh));
  }
  if (samples.length === 0) {
    // Waist-up framing fallback: approximate torso length from shoulder width
    if (ls && !ls.isMissing && rs && !rs.isMissing) {
      return Math.max(0.14, computeJointDistance(ls, rs) * 1.45);
    }
    return 0.25;
  }
  return Math.max(
    0.08,
    samples.reduce((sum, v) => sum + v, 0) / samples.length,
  );
}

function getOutwardLateralSign(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const sh = frame.joints[`${side}_shoulder`];
  const otherSh = frame.joints[side === 'left' ? 'right_shoulder' : 'left_shoulder'];
  if (sh && !sh.isMissing && otherSh && !otherSh.isMissing) {
    const midShoulderX = (sh.x + otherSh.x) / 2;
    if (Math.abs(sh.x - midShoulderX) > 0.01) {
      return sh.x > midShoulderX ? 1 : -1;
    }
  }
  return side === 'left' ? 1 : -1;
}

function computeThighElevationAngleDeg(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const hip = frame.joints[`${side}_hip`];
  const knee = frame.joints[`${side}_knee`];
  // Positive degrees = knee raised upward (-Y in image coords) relative to hip horizontal line
  const dyUp = hip.y - knee.y;
  const dx = Math.max(1e-4, Math.abs(hip.x - knee.x));
  return (Math.atan2(dyUp, dx) * 180) / Math.PI;
}

function makeViolation(params: {
  code: string;
  titleEn: string;
  titleUr: string;
  cueEn: string;
  cueUr: string;
  setNo: number;
  repNo: number;
  timestampMs: number;
  measuredDeg: number;
  targetDeg: number;
  affectedJoints: Joint17Name[];
  affectedBones: [Joint17Name, Joint17Name][];
}): MovementRuleViolation {
  return {
    code: params.code,
    title_en: params.titleEn,
    title_ur: params.titleUr,
    cue_en: params.cueEn,
    cue_ur: params.cueUr,
    severity: 'Needs focus',
    set_no: params.setNo,
    rep_no: params.repNo,
    timestamp_ms: params.timestampMs,
    measured_angle_deg: Math.round(params.measuredDeg),
    target_angle_deg: Math.round(params.targetDeg),
    affectedJoints: params.affectedJoints,
    affectedBones: params.affectedBones,
  };
}

export interface ExerciseFrameValidation {
  isValidStartPosition: boolean;
  isValidPeakFrame: boolean;
  startPosture: 'standing' | 'supine' | null;
  trunkInclinationDeg: number;
  kneeY: number | null;
  thighAngleDeg: number | null;
  violations: MovementRuleViolation[];
  startGuidanceEn?: string;
  startGuidanceUr?: string;
}

// ============================================================================
// 1. SHOULDER ABDUCTION (App ID 1, ONNX ID 2)
// ============================================================================
export function validateShoulderAbductionMovement(params: {
  frame: NormalizedPoseFrame;
  analysis: ShoulderAbductionAnalysis;
  setNo: number;
  repNo: number;
  restReturnThreshold: number;
  peakThreshold: number;
  isActiveCycle: boolean;
}): ExerciseFrameValidation {
  const { frame, analysis, setNo, repNo, restReturnThreshold, peakThreshold, isActiveCycle } = params;
  const violations: MovementRuleViolation[] = [...analysis.violations];
  const joints = frame.joints;
  const torsoLen = getTorsoLength(frame);
  const trunkLean = calculateTrunkLeanDeg(joints);

  const sideToCheck: 'left' | 'right' =
    analysis.activeSide === 'right' ? 'right' : 'left';
  const sh = joints[`${sideToCheck}_shoulder`];
  const el = joints[`${sideToCheck}_elbow`];

  // Use true midline trunk lean (midShoulder -> midHip) in frontal view so broad shoulders
  // never produce a false single-side vertical inclination error.
  const trunkMidlineDeg = trunkLean.angleDeg;

  // Starting position: standing upright with arms near sides
  const isUpright = trunkMidlineDeg <= 16;
  const isValidStartPosition =
    isUpright && analysis.measuredExcursionDeg <= restReturnThreshold;

  // Validate lateral abduction direction (arm must move OUTWARD away from trunk midline, not inward across chest)
  const checkSides: ('left' | 'right')[] =
    analysis.activeSide === 'bilateral' ? ['left', 'right'] : [sideToCheck];

  let lateralPatternValid = true;
  if (analysis.measuredExcursionDeg >= 20 && analysis.rawAbductionAngleDeg <= 135) {
    for (const s of checkSides) {
      const sSh = joints[`${s}_shoulder`];
      const sEl = joints[`${s}_elbow`];
      const sWr = joints[`${s}_wrist`];
      if (!sSh.isMissing && !sEl.isMissing && !sWr.isMissing) {
        const outwardSign = getOutwardLateralSign(frame, s);
        const elbowOutward = ((sEl.x - sSh.x) * outwardSign) / torsoLen;
        const wristOutward = ((sWr.x - sSh.x) * outwardSign) / torsoLen;
        if (elbowOutward < 0.05 || wristOutward < 0.05) {
          lateralPatternValid = false;
          violations.push(
            makeViolation({
              code: 'WRONG_DIRECTION_ABDUCTION',
              titleEn: 'Arm not raised sideways',
              titleUr: 'بازو سائیڈ کی طرف نہیں اٹھایا گیا',
              cueEn: 'Raise your straight arm out to the side away from your body.',
              cueUr: 'سیدھے بازو کو جسم سے باہر سائیڈ کی طرف اٹھائیں۔',
              setNo,
              repNo,
              timestampMs: frame.timestampMs,
              measuredDeg: analysis.measuredExcursionDeg,
              targetDeg: 90,
              affectedJoints: [`${s}_shoulder`, `${s}_elbow`, `${s}_wrist`],
              affectedBones: [
                [`${s}_shoulder`, `${s}_elbow`],
                [`${s}_elbow`, `${s}_wrist`],
              ],
            }),
          );
        }
      }
    }
  }

  // Reject unrelated deep trunk bending while performing Shoulder Abduction
  if (isActiveCycle || analysis.measuredExcursionDeg >= 20) {
    if (trunkMidlineDeg > 25) {
      lateralPatternValid = false;
      violations.push(
        makeViolation({
          code: 'UNRELATED_BODY_MOVEMENT',
          titleEn: 'Unrelated body movement during abduction',
          titleUr: 'ورزش کے دوران غیر متعلقہ جسمانی حرکت',
          cueEn: 'Stand upright and isolate the sideways arm raise.',
          cueUr: 'سیدھے کھڑے رہیں اور صرف بازو کو سائیڈ سے اوپر اٹھائیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: trunkMidlineDeg,
          targetDeg: 0,
          affectedJoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'],
          affectedBones: [
            ['left_shoulder', 'left_hip'],
            ['right_shoulder', 'right_hip'],
          ],
        }),
      );
    }
  }

  // At overhead (>135°), verify elbow/wrist are genuinely elevated above the shoulder
  let overheadValid = true;
  if (analysis.rawAbductionAngleDeg > 135 && sh && !sh.isMissing && el && !el.isMissing) {
    if (el.y >= sh.y) {
      overheadValid = false;
    }
  }

  const isValidPeakFrame =
    analysis.measuredExcursionDeg >= peakThreshold &&
    lateralPatternValid &&
    overheadValid &&
    violations.length === 0;

  return {
    isValidStartPosition,
    isValidPeakFrame,
    startPosture: isUpright ? 'standing' : null,
    trunkInclinationDeg: trunkMidlineDeg,
    kneeY: null,
    thighAngleDeg: null,
    violations,
    startGuidanceEn: 'Stand upright facing the camera with both arms relaxed at your sides.',
    startGuidanceUr: 'کیمرے کے سامنے سیدھے کھڑے ہوں اور دونوں بازو پہلو کے ساتھ آرام سے رکھیں۔',
  };
}

// ============================================================================
// 2. SHOULDER EXTERNAL ROTATION (App ID 2, ONNX ID 4)
// ============================================================================
export function validateShoulderExternalRotationMovement(params: {
  frame: NormalizedPoseFrame;
  analysis: MovementAnalysisResult;
  setNo: number;
  repNo: number;
  startThreshold: number;
  restReturnThreshold: number;
  peakThreshold: number;
  isActiveCycle: boolean;
}): ExerciseFrameValidation {
  const {
    frame,
    analysis,
    setNo,
    repNo,
    startThreshold,
    restReturnThreshold,
    peakThreshold,
    isActiveCycle,
  } = params;

  const violations: MovementRuleViolation[] = [];
  const joints = frame.joints;
  const side: 'left' | 'right' = analysis.activeSide === 'right' ? 'right' : 'left';
  const sh = joints[`${side}_shoulder`];
  const el = joints[`${side}_elbow`];
  const wr = joints[`${side}_wrist`];
  const hip = joints[`${side}_hip`];
  const torsoLen = getTorsoLength(frame);

  const outwardAngleDeg = analysis.primaryAngleDeg ?? 0;
  const elbowFlexionAngleDeg =
    analysis.measurements.elbow_flexion_angle_deg ??
    calculateJointAngleDeg(sh, el, wr);
  const elbowTrunkDriftNorm =
    analysis.measurements.elbow_trunk_drift_norm ?? 0;
  const effectiveHip =
    hip && !hip.isMissing
      ? hip
      : { ...sh, y: Math.min(1, sh.y + torsoLen) };
  const upperArmAbductionDeg = calculateJointAngleDeg(effectiveHip, sh, el);
  const trunkLean = calculateTrunkLeanDeg(joints);
  const trunkMidlineDeg = trunkLean.angleDeg;

  // Detect upward wrist curl toward shoulder (ordinary elbow flexion / bicep curl)
  const wristAboveElbowNorm = (el.y - wr.y) / torsoLen;
  const isOrdinaryElbowFlexion =
    wristAboveElbowNorm > 0.32 ||
    (elbowFlexionAngleDeg < 55 && wristAboveElbowNorm > 0.14);

  // Detect upper-arm abduction / elbow winging (e.g. performing Shoulder Abduction or Arm Raising)
  const isElbowWinging =
    upperArmAbductionDeg > 40 || elbowTrunkDriftNorm > 0.48;

  // Starting position: upright posture, upper arm tucked at side, forearm near neutral center (not curled)
  const isUpright = trunkMidlineDeg <= 16;
  const isValidStartPosition =
    isUpright &&
    !isElbowWinging &&
    !isOrdinaryElbowFlexion &&
    outwardAngleDeg <= restReturnThreshold;

  const shouldValidateForm =
    isActiveCycle || outwardAngleDeg >= startThreshold || isOrdinaryElbowFlexion;

  if (shouldValidateForm) {
    if (isElbowWinging) {
      violations.push(
        makeViolation({
          code: 'SER_ELBOW_WINGING',
          titleEn: 'Elbow drifted away from side',
          titleUr: 'کہنی پہلو سے دور ہو گئی',
          cueEn: 'Keep your elbow tucked close to your ribs while rotating your forearm outward.',
          cueUr: 'کلائی کو باہر گھماتے ہوئے کہنی کو پہلو کے قریب رکھیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: upperArmAbductionDeg,
          targetDeg: 15,
          affectedJoints: [`${side}_shoulder`, `${side}_elbow`, `${side}_wrist`],
          affectedBones: [
            [`${side}_shoulder`, `${side}_elbow`],
            [`${side}_elbow`, `${side}_wrist`],
          ],
        }),
      );
    }

    if (isOrdinaryElbowFlexion) {
      violations.push(
        makeViolation({
          code: 'SER_ORDINARY_ELBOW_FLEXION',
          titleEn: 'Elbow flexing upward instead of outward rotation',
          titleUr: 'بیرونی گردش کے بجائے کہنی اوپر مڑ رہی ہے',
          cueEn: 'Keep your elbow at 90 degrees and rotate your forearm outward to the side.',
          cueUr: 'کہنی کو 90 درجے پر رکھیں اور بازو کو اوپر کے بجائے باہر کی طرف گھمائیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: elbowFlexionAngleDeg,
          targetDeg: 90,
          affectedJoints: [`${side}_shoulder`, `${side}_elbow`, `${side}_wrist`],
          affectedBones: [
            [`${side}_shoulder`, `${side}_elbow`],
            [`${side}_elbow`, `${side}_wrist`],
          ],
        }),
      );
    }

    // At peak external rotation, forearm must be rotated outward with elbow near 90° (not straight-arm swing)
    if (outwardAngleDeg >= peakThreshold && elbowFlexionAngleDeg > 140) {
      violations.push(
        makeViolation({
          code: 'SER_ELBOW_STRAIGHT',
          titleEn: 'Elbow straightened during external rotation',
          titleUr: 'بیرونی گردش کے دوران کہنی سیدھی ہو گئی',
          cueEn: 'Keep your elbow bent near 90 degrees against your side.',
          cueUr: 'اپنی کہنی کو پہلو کے ساتھ 90 درجے پر مڑا رکھیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: elbowFlexionAngleDeg,
          targetDeg: 90,
          affectedJoints: [`${side}_shoulder`, `${side}_elbow`, `${side}_wrist`],
          affectedBones: [
            [`${side}_shoulder`, `${side}_elbow`],
            [`${side}_elbow`, `${side}_wrist`],
          ],
        }),
      );
    }

    if (trunkLean.angleDeg > 14) {
      violations.push(
        makeViolation({
          code: 'TRUNK_LEAN',
          titleEn: `Trunk leaned ${trunkLean.direction}`,
          titleUr: `دھڑ ${trunkLean.direction === 'right' ? 'دائیں' : 'بائیں'} طرف جھک گیا`,
          cueEn: 'Keep your trunk steady; rotate only from your shoulder.',
          cueUr: 'دھڑ کو سیدھا اور ساکن رکھیں؛ صرف کندھے سے بازو گھمائیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: trunkLean.angleDeg,
          targetDeg: 0,
          affectedJoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'],
          affectedBones: [
            ['left_shoulder', 'right_shoulder'],
            ['left_shoulder', 'left_hip'],
            ['right_shoulder', 'right_hip'],
          ],
        }),
      );
    }
  }

  const isValidPeakFrame =
    outwardAngleDeg >= peakThreshold &&
    !isElbowWinging &&
    !isOrdinaryElbowFlexion &&
    elbowFlexionAngleDeg >= 60 &&
    elbowFlexionAngleDeg <= 140 &&
    violations.length === 0;

  return {
    isValidStartPosition,
    isValidPeakFrame,
    startPosture: isUpright ? 'standing' : null,
    trunkInclinationDeg: trunkMidlineDeg,
    kneeY: null,
    thighAngleDeg: null,
    violations,
    startGuidanceEn: 'Keep your elbow bent at 90 degrees tucked at your side facing the camera.',
    startGuidanceUr: 'کیمرے کے سامنے کہنی کو 90 درجے پر موڑ کر پہلو کے ساتھ رکھیں۔',
  };
}

// ============================================================================
// 3. SHOULDER CIRCUMDUCTION (App ID 3, ONNX ID 3)
// ============================================================================
export interface CircumductionStepResult {
  tracker: CircumductionCycleTracker;
  activeSide: 'left' | 'right';
  bearingDeg: number;
  sweepDeg: number;
  outcome: 'in_progress' | 'idle' | 'accepted' | 'rejected';
  rejectionViolation: MovementRuleViolation | null;
  activeViolations: MovementRuleViolation[];
  circularityRatio: number;
  radiusNorm: number;
}

export function evaluateShoulderCircumductionStep(params: {
  prevTracker: CircumductionCycleTracker;
  frame: NormalizedPoseFrame;
  analysis: MovementAnalysisResult;
  setNo: number;
  repNo: number;
  isWithinRepCooldown: boolean;
}): CircumductionStepResult {
  let { prevTracker } = params;
  const { frame, analysis, setNo, repNo, isWithinRepCooldown } = params;
  const joints = frame.joints;
  const torsoLen = getTorsoLength(frame);

  // Lock active side during an ongoing circle to prevent side-switching noise
  const activeSide: 'left' | 'right' =
    analysis.activeSide === 'right' ? 'right' : 'left';
  if (prevTracker.activeSide && prevTracker.activeSide !== activeSide) {
    prevTracker = createInitialCircumductionTracker();
  }

  const sh = joints[`${activeSide}_shoulder`];
  const el = joints[`${activeSide}_elbow`];
  const wr = joints[`${activeSide}_wrist`];
  const hip = joints[`${activeSide}_hip`];

  const wx = (wr.x - sh.x) / torsoLen;
  const wy = (wr.y - sh.y) / torsoLen;
  const ex = (el.x - sh.x) / torsoLen;
  const ey = (el.y - sh.y) / torsoLen;

  const wristBearingDeg =
    ((Math.atan2(wr.y - sh.y, wr.x - sh.x) * 180) / Math.PI + 360) % 360;
  const elbowBearingDeg =
    ((Math.atan2(el.y - sh.y, el.x - sh.x) * 180) / Math.PI + 360) % 360;

  const wristDistNorm = Math.hypot(wx, wy);
  const effectiveHip =
    hip && !hip.isMissing ? hip : { ...sh, y: Math.min(1, sh.y + torsoLen) };
  const armElevDeg = calculateJointAngleDeg(effectiveHip, sh, wr);
  const trunkLean = calculateTrunkLeanDeg(joints);
  const shoulderTiltDeg = calculateHorizontalTiltDeg(
    joints.left_shoulder,
    joints.right_shoulder,
  );

  const activeViolations: MovementRuleViolation[] = [];
  if (trunkLean.angleDeg > 16) {
    activeViolations.push(
      makeViolation({
        code: 'SC_TRUNK_SWAY',
        titleEn: `Trunk swayed ${trunkLean.direction}`,
        titleUr: `دھڑ ${trunkLean.direction === 'right' ? 'دائیں' : 'بائیں'} طرف جھول گیا`,
        cueEn: 'Keep your trunk upright and centered while circling your shoulder.',
        cueUr: 'کندھے کو گھماتے ہوئے اپنے دھڑ کو درمیان میں سیدھا رکھیں۔',
        setNo,
        repNo,
        timestampMs: frame.timestampMs,
        measuredDeg: trunkLean.angleDeg,
        targetDeg: 0,
        affectedJoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'],
        affectedBones: [
          ['left_shoulder', 'right_shoulder'],
          ['left_shoulder', 'left_hip'],
          ['right_shoulder', 'right_hip'],
        ],
      }),
    );
  }
  if (shoulderTiltDeg > 16 && armElevDeg >= 20 && armElevDeg <= 120) {
    activeViolations.push(
      makeViolation({
        code: 'SC_SHOULDER_SHRUG',
        titleEn: 'Shoulder shrugged during circumduction',
        titleUr: 'گول حرکت کے دوران کندھا اوپر اٹھ گیا',
        cueEn: 'Relax your shoulder away from your ear while making circles.',
        cueUr: 'دائرے بناتے ہوئے کندھے کو کان سے نیچے اور ڈھیلا رکھیں۔',
        setNo,
        repNo,
        timestampMs: frame.timestampMs,
        measuredDeg: shoulderTiltDeg,
        targetDeg: 0,
        affectedJoints: [`${activeSide}_shoulder`, 'left_shoulder', 'right_shoulder'],
        affectedBones: [['left_shoulder', 'right_shoulder']],
      }),
    );
  }

  // First sample initializes anchor
  if (prevTracker.lastBearingDeg === null) {
    const qBit = 1 << (Math.floor(wristBearingDeg / 90) % 4);
    const eqBit = 1 << (Math.floor(elbowBearingDeg / 90) % 4);
    const nextTracker: CircumductionCycleTracker = {
      activeSide,
      direction: 0,
      startBearingDeg: wristBearingDeg,
      lastBearingDeg: wristBearingDeg,
      lastElbowBearingDeg: elbowBearingDeg,
      signedWristSweepDeg: 0,
      signedElbowSweepDeg: 0,
      oppositeSweepDeg: 0,
      quadrantsMask: qBit,
      elbowQuadrantsMask: eqBit,
      minWristX: wx,
      maxWristX: wx,
      minWristY: wy,
      maxWristY: wy,
      minElbowX: ex,
      maxElbowX: ex,
      minElbowY: ey,
      maxElbowY: ey,
      frameCount: 1,
      cycleStartTimestampMs: frame.timestampMs,
      hasCriticalViolation: activeViolations.length > 0,
    };
    return {
      tracker: nextTracker,
      activeSide,
      bearingDeg: wristBearingDeg,
      sweepDeg: 0,
      outcome: 'idle',
      rejectionViolation: null,
      activeViolations,
      circularityRatio: 0,
      radiusNorm: 0,
    };
  }

  // Ignore duplicate or non-advancing timestamps
  const signedWristDelta = normalizeSignedAngleDeltaDeg(
    wristBearingDeg - prevTracker.lastBearingDeg,
  );
  const signedElbowDelta =
    prevTracker.lastElbowBearingDeg !== null
      ? normalizeSignedAngleDeltaDeg(elbowBearingDeg - prevTracker.lastElbowBearingDeg)
      : 0;
  const absDelta = Math.abs(signedWristDelta);

  // Teleport/noise spike (>115° in a single frame) invalidates pending circle
  if (absDelta > 115) {
    const resetTracker = createInitialCircumductionTracker();
    resetTracker.lastBearingDeg = wristBearingDeg;
    resetTracker.lastElbowBearingDeg = elbowBearingDeg;
    resetTracker.startBearingDeg = wristBearingDeg;
    resetTracker.activeSide = activeSide;
    resetTracker.cycleStartTimestampMs = frame.timestampMs;
    return {
      tracker: resetTracker,
      activeSide,
      bearingDeg: wristBearingDeg,
      sweepDeg: 0,
      outcome: 'idle',
      rejectionViolation: null,
      activeViolations,
      circularityRatio: 0,
      radiusNorm: 0,
    };
  }

  // Stationary / resting at side without meaningful sweep: reset small partial drift
  if (absDelta < 2) {
    if (armElevDeg < 18 && prevTracker.signedWristSweepDeg < 60) {
      const resetTracker = createInitialCircumductionTracker();
      resetTracker.lastBearingDeg = wristBearingDeg;
      resetTracker.lastElbowBearingDeg = elbowBearingDeg;
      resetTracker.startBearingDeg = wristBearingDeg;
      resetTracker.activeSide = activeSide;
      resetTracker.cycleStartTimestampMs = frame.timestampMs;
      return {
        tracker: resetTracker,
        activeSide,
        bearingDeg: wristBearingDeg,
        sweepDeg: 0,
        outcome: 'idle',
        rejectionViolation: null,
        activeViolations,
        circularityRatio: 0,
        radiusNorm: 0,
      };
    }
    return {
      tracker: {
        ...prevTracker,
        lastBearingDeg: wristBearingDeg,
        lastElbowBearingDeg: elbowBearingDeg,
      },
      activeSide,
      bearingDeg: wristBearingDeg,
      sweepDeg: prevTracker.signedWristSweepDeg,
      outcome: prevTracker.signedWristSweepDeg >= 30 ? 'in_progress' : 'idle',
      rejectionViolation: null,
      activeViolations,
      circularityRatio: 0,
      radiusNorm: 0,
    };
  }

  // Establish or check consistent rotational direction
  let direction = prevTracker.direction;
  if (direction === 0 && absDelta >= 4 && (armElevDeg >= 15 || wristDistNorm >= 0.35)) {
    direction = signedWristDelta > 0 ? 1 : -1;
  }

  let signedWristSweepDeg = prevTracker.signedWristSweepDeg;
  let signedElbowSweepDeg = prevTracker.signedElbowSweepDeg;
  let oppositeSweepDeg = prevTracker.oppositeSweepDeg;
  let quadrantsMask = prevTracker.quadrantsMask;
  let elbowQuadrantsMask = prevTracker.elbowQuadrantsMask;

  if (direction !== 0) {
    const directionalWristStep = signedWristDelta * direction;
    const directionalElbowStep = signedElbowDelta * direction;

    if (directionalWristStep >= 0) {
      signedWristSweepDeg += directionalWristStep;
      // Decay minor jitter reversal debt smoothly as consistent forward progress continues
      if (directionalWristStep >= 4 && oppositeSweepDeg > 0) {
        oppositeSweepDeg = Math.max(0, oppositeSweepDeg - directionalWristStep * 0.35);
      }
      // Elbow sweep tracks genuine upper-arm rotation in same direction
      if (Math.abs(signedElbowDelta) >= 1.5 && Math.abs(signedElbowDelta) <= 115) {
        signedElbowSweepDeg = Math.max(0, signedElbowSweepDeg + directionalElbowStep);
      }
      quadrantsMask |= 1 << (Math.floor(wristBearingDeg / 90) % 4);
      elbowQuadrantsMask |= 1 << (Math.floor(elbowBearingDeg / 90) % 4);
    } else {
      // Ignore sub-3.5° 30fps landmark jitter; accumulate only genuine opposite movement
      const rev = Math.abs(directionalWristStep);
      if (rev > 3.5) {
        oppositeSweepDeg += rev;
        signedWristSweepDeg = Math.max(0, signedWristSweepDeg - rev);
      }
    }
  }

  const minWristX = Math.min(prevTracker.minWristX, wx);
  const maxWristX = Math.max(prevTracker.maxWristX, wx);
  const minWristY = Math.min(prevTracker.minWristY, wy);
  const maxWristY = Math.max(prevTracker.maxWristY, wy);
  const minElbowX = Math.min(prevTracker.minElbowX, ex);
  const maxElbowX = Math.max(prevTracker.maxElbowX, ex);
  const minElbowY = Math.min(prevTracker.minElbowY, ey);
  const maxElbowY = Math.max(prevTracker.maxElbowY, ey);

  const wristSpanX = Number.isFinite(maxWristX - minWristX) ? maxWristX - minWristX : 0;
  const wristSpanY = Number.isFinite(maxWristY - minWristY) ? maxWristY - minWristY : 0;
  const elbowSpanX = Number.isFinite(maxElbowX - minElbowX) ? maxElbowX - minElbowX : 0;
  const elbowSpanY = Number.isFinite(maxElbowY - minElbowY) ? maxElbowY - minElbowY : 0;

  const radiusNorm = (wristSpanX + wristSpanY) / 4;
  const maxWristSpan = Math.max(wristSpanX, wristSpanY);
  const minWristSpan = Math.min(wristSpanX, wristSpanY);
  const circularityRatio = maxWristSpan > 0.05 ? minWristSpan / maxWristSpan : 0;

  const hasCriticalViolation =
    prevTracker.hasCriticalViolation || activeViolations.length > 0;
  const frameCount = prevTracker.frameCount + 1;
  const cycleStartTs = prevTracker.cycleStartTimestampMs ?? frame.timestampMs;

  // Reject immediately if direction reversed significantly (>= 65° against established direction)
  if (oppositeSweepDeg >= 65) {
    const hadMeaningfulArc = prevTracker.signedWristSweepDeg >= 90;
    const resetTracker: CircumductionCycleTracker = {
      ...createInitialCircumductionTracker(),
      activeSide,
      startBearingDeg: wristBearingDeg,
      lastBearingDeg: wristBearingDeg,
      lastElbowBearingDeg: elbowBearingDeg,
      minWristX: wx,
      maxWristX: wx,
      minWristY: wy,
      maxWristY: wy,
      minElbowX: ex,
      maxElbowX: ex,
      minElbowY: ey,
      maxElbowY: ey,
      quadrantsMask: 1 << (Math.floor(wristBearingDeg / 90) % 4),
      elbowQuadrantsMask: 1 << (Math.floor(elbowBearingDeg / 90) % 4),
      frameCount: 1,
      cycleStartTimestampMs: frame.timestampMs,
    };

    const reversalViolation = hadMeaningfulArc
      ? makeViolation({
          code: 'SC_DIRECTION_REVERSED',
          titleEn: 'Circular direction reversed mid-cycle',
          titleUr: 'دائرہ مکمل ہونے سے پہلے سمت بدل گئی',
          cueEn: 'Complete one full smooth circle in a single direction.',
          cueUr: 'ایک ہی سمت میں مکمل اور ہموار دائرہ بنائیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: prevTracker.signedWristSweepDeg,
          targetDeg: 360,
          affectedJoints: [`${activeSide}_shoulder`, `${activeSide}_elbow`, `${activeSide}_wrist`],
          affectedBones: [
            [`${activeSide}_shoulder`, `${activeSide}_elbow`],
            [`${activeSide}_elbow`, `${activeSide}_wrist`],
          ],
        })
      : null;

    return {
      tracker: resetTracker,
      activeSide,
      bearingDeg: wristBearingDeg,
      sweepDeg: 0,
      outcome: reversalViolation ? 'rejected' : 'idle',
      rejectionViolation: reversalViolation,
      activeViolations,
      circularityRatio,
      radiusNorm,
    };
  }

  // Evaluate cycle completion when full directional angular sweep is reached
  const startBearing = prevTracker.startBearingDeg ?? wristBearingDeg;
  const distToStart = angularDistanceDeg(wristBearingDeg, startBearing);
  const reachedClosure =
    signedWristSweepDeg >= 315 && (distToStart <= 50 || signedWristSweepDeg >= 345);

  if (reachedClosure && !isWithinRepCooldown) {
    const allWristQuadrants = countSetBits(quadrantsMask) === 4;
    const elbowParticipated =
      signedElbowSweepDeg >= 120 &&
      countSetBits(elbowQuadrantsMask) >= 2 &&
      elbowSpanX >= 0.08 &&
      elbowSpanY >= 0.08;
    const validCircleGeometry = radiusNorm >= 0.20 && circularityRatio >= 0.28;
    const validDuration =
      frame.timestampMs - cycleStartTs >= 300 && frameCount >= 6;

    // Anchor fresh tracker at current position so consecutive circles work smoothly
    const freshTracker: CircumductionCycleTracker = {
      ...createInitialCircumductionTracker(),
      activeSide,
      startBearingDeg: wristBearingDeg,
      lastBearingDeg: wristBearingDeg,
      lastElbowBearingDeg: elbowBearingDeg,
      minWristX: wx,
      maxWristX: wx,
      minWristY: wy,
      maxWristY: wy,
      minElbowX: ex,
      maxElbowX: ex,
      minElbowY: ey,
      maxElbowY: ey,
      quadrantsMask: 1 << (Math.floor(wristBearingDeg / 90) % 4),
      elbowQuadrantsMask: 1 << (Math.floor(elbowBearingDeg / 90) % 4),
      frameCount: 1,
      cycleStartTimestampMs: frame.timestampMs,
    };

    if (
      allWristQuadrants &&
      elbowParticipated &&
      validCircleGeometry &&
      validDuration &&
      !hasCriticalViolation
    ) {
      return {
        tracker: freshTracker,
        activeSide,
        bearingDeg: wristBearingDeg,
        sweepDeg: signedWristSweepDeg,
        outcome: 'accepted',
        rejectionViolation: null,
        activeViolations: [],
        circularityRatio,
        radiusNorm,
      };
    }

    // Completed a 360° wrist bearing sweep, but failed shoulder/geometry/form requirements -> REJECT!
    let rejectionViolation: MovementRuleViolation;
    if (!elbowParticipated) {
      rejectionViolation = makeViolation({
        code: 'SC_WRIST_ONLY_CIRCLE',
        titleEn: 'Wrist-only circle without shoulder movement',
        titleUr: 'کندھے کے بجائے صرف کلائی گھمائی گئی',
        cueEn: 'Move your entire arm from the shoulder in a wide circle, not just your wrist.',
        cueUr: 'صرف کلائی نہیں بلکہ پورے بازو کو کندھے سے بڑے دائرے میں گھمائیں۔',
        setNo,
        repNo,
        timestampMs: frame.timestampMs,
        measuredDeg: signedElbowSweepDeg,
        targetDeg: 360,
        affectedJoints: [`${activeSide}_shoulder`, `${activeSide}_elbow`, `${activeSide}_wrist`],
        affectedBones: [
          [`${activeSide}_shoulder`, `${activeSide}_elbow`],
          [`${activeSide}_elbow`, `${activeSide}_wrist`],
        ],
      });
    } else if (!validCircleGeometry || !allWristQuadrants) {
      rejectionViolation = makeViolation({
        code: 'SC_INVALID_CIRCLE_SHAPE',
        titleEn: 'Incomplete or flat circular path',
        titleUr: 'نامکمل یا غیر گول حرکت',
        cueEn: 'Draw a full, wide, even circle around your shoulder.',
        cueUr: 'کندھے کے گرد پورا اور متوازن گول دائرہ بنائیں۔',
        setNo,
        repNo,
        timestampMs: frame.timestampMs,
        measuredDeg: Math.round(circularityRatio * 100),
        targetDeg: 100,
        affectedJoints: [`${activeSide}_shoulder`, `${activeSide}_elbow`, `${activeSide}_wrist`],
        affectedBones: [
          [`${activeSide}_shoulder`, `${activeSide}_elbow`],
          [`${activeSide}_elbow`, `${activeSide}_wrist`],
        ],
      });
    } else if (hasCriticalViolation) {
      rejectionViolation =
        activeViolations[0] ??
        makeViolation({
          code: 'SC_TRUNK_SWAY',
          titleEn: 'Form error during circumduction',
          titleUr: 'گول حرکت کے دوران فارم کی غلطی',
          cueEn: 'Keep your torso steady and shoulder relaxed while circling.',
          cueUr: 'دائرہ بناتے وقت دھڑ سیدھا اور کندھا ڈھیلا رکھیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: trunkLean.angleDeg,
          targetDeg: 0,
          affectedJoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'],
          affectedBones: [['left_shoulder', 'right_shoulder']],
        });
    } else {
      rejectionViolation = makeViolation({
        code: 'SC_TOO_FAST_OR_ERRATIC',
        titleEn: 'Circle moved too quickly',
        titleUr: 'گول حرکت بہت تیز تھی',
        cueEn: 'Slow down and guide your shoulder through a smooth controlled circle.',
        cueUr: 'رفتار کم کریں اور کندھے کو آہستہ اور قابو کے ساتھ گھمائیں۔',
        setNo,
        repNo,
        timestampMs: frame.timestampMs,
        measuredDeg: signedWristSweepDeg,
        targetDeg: 360,
        affectedJoints: [`${activeSide}_shoulder`, `${activeSide}_elbow`, `${activeSide}_wrist`],
        affectedBones: [
          [`${activeSide}_shoulder`, `${activeSide}_elbow`],
          [`${activeSide}_elbow`, `${activeSide}_wrist`],
        ],
      });
    }

    return {
      tracker: freshTracker,
      activeSide,
      bearingDeg: wristBearingDeg,
      sweepDeg: signedWristSweepDeg,
      outcome: 'rejected',
      rejectionViolation,
      activeViolations,
      circularityRatio,
      radiusNorm,
    };
  }

  return {
    tracker: {
      activeSide,
      direction,
      startBearingDeg: startBearing,
      lastBearingDeg: wristBearingDeg,
      lastElbowBearingDeg: elbowBearingDeg,
      signedWristSweepDeg,
      signedElbowSweepDeg,
      oppositeSweepDeg,
      quadrantsMask,
      elbowQuadrantsMask,
      minWristX,
      maxWristX,
      minWristY,
      maxWristY,
      minElbowX,
      maxElbowX,
      minElbowY,
      maxElbowY,
      frameCount,
      cycleStartTimestampMs: cycleStartTs,
      hasCriticalViolation,
    },
    activeSide,
    bearingDeg: wristBearingDeg,
    sweepDeg: signedWristSweepDeg,
    outcome: signedWristSweepDeg >= 30 ? 'in_progress' : 'idle',
    rejectionViolation: null,
    activeViolations,
    circularityRatio,
    radiusNorm,
  };
}

// ============================================================================
// 4. HIP FLEXION (App ID 5, ONNX ID 0) — Required Supine Position
// ============================================================================
export function validateHipFlexionMovement(params: {
  frame: NormalizedPoseFrame;
  analysis: MovementAnalysisResult;
  tracker: CyclicRepTracker;
  setNo: number;
  repNo: number;
  restReturnThreshold: number;
  peakThreshold: number;
  isActiveCycle: boolean;
}): ExerciseFrameValidation {
  const {
    frame,
    analysis,
    tracker,
    setNo,
    repNo,
    restReturnThreshold,
    peakThreshold,
    isActiveCycle,
  } = params;

  const violations: MovementRuleViolation[] = [];
  const side: 'left' | 'right' = analysis.activeSide === 'right' ? 'right' : 'left';
  const sh = frame.joints[`${side}_shoulder`];
  const hip = frame.joints[`${side}_hip`];
  const knee = frame.joints[`${side}_knee`];
  const ankle = frame.joints[`${side}_ankle`];

  const hipFlexionDeg = analysis.primaryAngleDeg ?? 0;
  const trunkInclinationDeg =
    analysis.trunkInclinationDeg ?? computeVerticalInclinationDeg(sh, hip);
  const thighAngleDeg = computeThighElevationAngleDeg(frame, side);
  const isSupine = trunkInclinationDeg >= 55;

  // Required starting position: lying flat supine with leg extended near mat
  const isValidStartPosition = isSupine && hipFlexionDeg <= restReturnThreshold;

  // Reject non-supine execution (e.g., standing hip flexion, standing squat, sitting up)
  if (!isSupine && (isActiveCycle || hipFlexionDeg >= restReturnThreshold)) {
    violations.push(
      makeViolation({
        code: 'HF_NOT_SUPINE',
        titleEn: 'Not in supine lying position',
        titleUr: 'چت لیٹنے کی پوزیشن درست نہیں',
        cueEn: 'Lie flat on your back in side view and lift your leg from the hip.',
        cueUr: 'سائیڈ رخ سیدھے کمر کے بل لیٹیں اور ٹانگ کو کولہے سے اوپر اٹھائیں۔',
        setNo,
        repNo,
        timestampMs: frame.timestampMs,
        measuredDeg: trunkInclinationDeg,
        targetDeg: 90,
        affectedJoints: [`${side}_shoulder`, `${side}_hip`, `${side}_knee`],
        affectedBones: [
          [`${side}_shoulder`, `${side}_hip`],
          [`${side}_hip`, `${side}_knee`],
        ],
      }),
    );
  }

  // Reject sit-up / trunk lift masquerading as Hip Flexion (trunk lifts off mat while thigh stays flat)
  if (isActiveCycle && tracker.startTrunkInclinationDeg !== null) {
    const trunkShiftDeg = Math.abs(trunkInclinationDeg - tracker.startTrunkInclinationDeg);
    const thighDeltaDeg =
      tracker.startThighAngleDeg !== null
        ? thighAngleDeg - tracker.startThighAngleDeg
        : thighAngleDeg;
    if (trunkShiftDeg > 25 && thighDeltaDeg < 20) {
      violations.push(
        makeViolation({
          code: 'HF_TRUNK_LIFT',
          titleEn: 'Trunk lifted instead of flexing hip',
          titleUr: 'ٹانگ اٹھانے کے بجائے دھڑ اوپر اٹھایا گیا',
          cueEn: 'Keep your back flat on the mat and lift your leg upward.',
          cueUr: 'کمر کو چٹائی پر سیدھا رکھیں اور صرف ٹانگ کو اوپر اٹھائیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: trunkShiftDeg,
          targetDeg: 0,
          affectedJoints: [`${side}_shoulder`, `${side}_hip`],
          affectedBones: [[`${side}_shoulder`, `${side}_hip`]],
        }),
      );
    }
  }

  // Reject wrong direction (thigh pushing downward below hip line instead of flexing upward)
  if (isActiveCycle && tracker.startThighAngleDeg !== null) {
    if (thighAngleDeg < tracker.startThighAngleDeg - 15) {
      violations.push(
        makeViolation({
          code: 'HF_WRONG_DIRECTION',
          titleEn: 'Leg moved in wrong direction',
          titleUr: 'ٹانگ غلط سمت میں حرکت کر رہی ہے',
          cueEn: 'Lift your leg upward toward the ceiling from the hip.',
          cueUr: 'ٹانگ کو کولہے سے اوپر کی طرف اٹھائیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: thighAngleDeg,
          targetDeg: 85,
          affectedJoints: [`${side}_hip`, `${side}_knee`, `${side}_ankle`],
          affectedBones: [
            [`${side}_hip`, `${side}_knee`],
            [`${side}_knee`, `${side}_ankle`],
          ],
        }),
      );
    }
  }

  // Peak frame must show genuine upward thigh elevation in supine posture (rejects knee-only / heel-slide / trunk crunch)
  const thighDeltaDeg =
    tracker.startThighAngleDeg !== null
      ? thighAngleDeg - tracker.startThighAngleDeg
      : thighAngleDeg;
  const kneeLiftNorm =
    tracker.startKneeY !== null ? tracker.startKneeY - knee.y : hip.y - knee.y;
  const kneeAngleDeg =
    ankle && !ankle.isMissing ? calculateJointAngleDeg(hip, knee, ankle) : 180;

  const isValidPeakFrame =
    isSupine &&
    hipFlexionDeg >= peakThreshold &&
    thighDeltaDeg >= 25 &&
    kneeLiftNorm >= 0.03 &&
    kneeAngleDeg >= 30 &&
    violations.length === 0;

  return {
    isValidStartPosition,
    isValidPeakFrame,
    startPosture: isSupine ? 'supine' : 'standing',
    trunkInclinationDeg,
    kneeY: knee.y,
    thighAngleDeg,
    violations,
    startGuidanceEn: 'Lie flat on your back in side view with legs extended to start Hip Flexion.',
    startGuidanceUr: 'ہپ فلیکشن شروع کرنے کے لیے سائیڈ رخ کمر کے بل سیدھے لیٹ جائیں۔',
  };
}

// ============================================================================
// 5. LUMBAR FLEXION (App ID 10, ONNX ID 1)
// ============================================================================
export function validateLumbarFlexionMovement(params: {
  frame: NormalizedPoseFrame;
  analysis: MovementAnalysisResult;
  tracker: CyclicRepTracker;
  setNo: number;
  repNo: number;
  restReturnThreshold: number;
  peakThreshold: number;
  isActiveCycle: boolean;
}): ExerciseFrameValidation {
  const {
    frame,
    analysis,
    tracker,
    setNo,
    repNo,
    restReturnThreshold,
    peakThreshold,
    isActiveCycle,
  } = params;

  const violations: MovementRuleViolation[] = [];
  const side: 'left' | 'right' =
    (frame.joints.right_shoulder?.confidence ?? 0) +
      (frame.joints.right_hip?.confidence ?? 0) +
      (frame.joints.right_knee?.confidence ?? 0) >
    (frame.joints.left_shoulder?.confidence ?? 0) +
      (frame.joints.left_hip?.confidence ?? 0) +
      (frame.joints.left_knee?.confidence ?? 0)
      ? 'right'
      : 'left';

  const sh = frame.joints[`${side}_shoulder`];
  const hip = frame.joints[`${side}_hip`];
  const knee = frame.joints[`${side}_knee`];
  const ankle = frame.joints[`${side}_ankle`];

  const lumbarFlexionDeg = analysis.primaryAngleDeg ?? 0;
  const trunkInclinationDeg =
    analysis.trunkInclinationDeg ?? computeVerticalInclinationDeg(sh, hip);
  const kneeAngleDeg =
    analysis.measurements.knee_flexion_angle_deg ??
    (ankle && !ankle.isMissing ? calculateJointAngleDeg(hip, knee, ankle) : null);

  // Supports both existing project definitions:
  // - Standing side-view forward lumbar bend (trunkInclination <= 25° at rest)
  // - Supine MobiPhysio lumbar flexion (trunkInclination >= 55° at rest)
  const isStandingStart =
    trunkInclinationDeg <= 25 &&
    (kneeAngleDeg === null || kneeAngleDeg >= 140);
  const isSupineStart = trunkInclinationDeg >= 55;
  const currentPosture: 'standing' | 'supine' | null = isStandingStart
    ? 'standing'
    : isSupineStart
      ? 'supine'
      : null;

  const isValidStartPosition =
    currentPosture !== null && lumbarFlexionDeg <= restReturnThreshold;

  const cyclePosture = tracker.startPosture ?? currentPosture;

  if (isActiveCycle && cyclePosture === 'standing') {
    // Reject squatting / excessive knee bending instead of lumbar flexion
    if (kneeAngleDeg !== null && kneeAngleDeg < 130) {
      violations.push(
        makeViolation({
          code: 'LF_EXCESSIVE_KNEE_BEND',
          titleEn: 'Excessive knee bending (squatting)',
          titleUr: 'گھٹنے ضرورت سے زیادہ مڑے ہوئے ہیں',
          cueEn: 'Keep only a soft micro-bend in your knees and bend from your waist.',
          cueUr: 'گھٹنے زیادہ نہ موڑیں؛ صرف کمر سے آگے کی طرف جھکیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: kneeAngleDeg,
          targetDeg: 165,
          affectedJoints: [`${side}_hip`, `${side}_knee`, `${side}_ankle`],
          affectedBones: [
            [`${side}_hip`, `${side}_knee`],
            [`${side}_knee`, `${side}_ankle`],
          ],
        }),
      );
    }

    // At peak flexion in standing mode, trunk MUST actually incline forward
    // (rejects standing Hip Flexion / lifting a leg while keeping torso upright!)
    const startTrunk = tracker.startTrunkInclinationDeg ?? 0;
    const trunkDelta = trunkInclinationDeg - startTrunk;
    if (lumbarFlexionDeg >= peakThreshold && trunkDelta < 18) {
      violations.push(
        makeViolation({
          code: 'LF_NO_TRUNK_FLEXION',
          titleEn: 'Leg lifted instead of bending trunk forward',
          titleUr: 'کمر جھکانے کے بجائے ٹانگ اٹھائی گئی',
          cueEn: 'Keep both feet planted and bend your trunk gently forward.',
          cueUr: 'دونوں پاؤں زمین پر رکھیں اور کمر کو آہستہ آگے جھکائیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: trunkDelta,
          targetDeg: 45,
          affectedJoints: [`${side}_shoulder`, `${side}_hip`, `${side}_knee`],
          affectedBones: [
            [`${side}_shoulder`, `${side}_hip`],
            [`${side}_hip`, `${side}_knee`],
          ],
        }),
      );
    }
  } else if (isActiveCycle && cyclePosture === 'supine') {
    // In supine lumbar flexion, reject standing up or pushing legs downward away from chest
    if (trunkInclinationDeg < 35) {
      violations.push(
        makeViolation({
          code: 'LF_POSTURE_LOST',
          titleEn: 'Posture changed mid-repetition',
          titleUr: 'حرکت کے دوران پوزیشن بدل گئی',
          cueEn: 'Maintain a steady starting posture throughout the repetition.',
          cueUr: 'پوری حرکت کے دوران اپنی پوزیشن برقرار رکھیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: trunkInclinationDeg,
          targetDeg: 85,
          affectedJoints: [`${side}_shoulder`, `${side}_hip`],
          affectedBones: [[`${side}_shoulder`, `${side}_hip`]],
        }),
      );
    }
    if (tracker.startKneeY !== null && knee.y > tracker.startKneeY + 0.08) {
      violations.push(
        makeViolation({
          code: 'LF_WRONG_DIRECTION',
          titleEn: 'Movement in wrong direction',
          titleUr: 'غلط سمت میں حرکت',
          cueEn: 'Draw smoothly into lumbar flexion and return with control.',
          cueUr: 'آہستہ سے کمر موڑیں اور قابو کے ساتھ واپس آئیں۔',
          setNo,
          repNo,
          timestampMs: frame.timestampMs,
          measuredDeg: lumbarFlexionDeg,
          targetDeg: 60,
          affectedJoints: [`${side}_shoulder`, `${side}_hip`, `${side}_knee`],
          affectedBones: [
            [`${side}_shoulder`, `${side}_hip`],
            [`${side}_hip`, `${side}_knee`],
          ],
        }),
      );
    }
  }

  let isValidPeakFrame = false;
  if (lumbarFlexionDeg >= peakThreshold && violations.length === 0) {
    if (cyclePosture === 'standing') {
      const startTrunk = tracker.startTrunkInclinationDeg ?? 0;
      const trunkDelta = trunkInclinationDeg - startTrunk;
      isValidPeakFrame =
        trunkDelta >= 18 && (kneeAngleDeg === null || kneeAngleDeg >= 130);
    } else if (cyclePosture === 'supine') {
      const kneeLifted =
        tracker.startKneeY !== null ? tracker.startKneeY - knee.y >= 0.02 : true;
      const trunkCurled =
        tracker.startTrunkInclinationDeg !== null
          ? Math.abs(trunkInclinationDeg - tracker.startTrunkInclinationDeg) >= 15
          : false;
      isValidPeakFrame =
        trunkInclinationDeg >= 35 && (kneeLifted || trunkCurled);
    }
  }

  return {
    isValidStartPosition,
    isValidPeakFrame,
    startPosture: currentPosture,
    trunkInclinationDeg,
    kneeY: knee.y,
    thighAngleDeg: computeThighElevationAngleDeg(frame, side),
    violations,
    startGuidanceEn: 'Start from an upright side-view stance (or flat supine position) with neutral spine.',
    startGuidanceUr: 'کمر کو سیدھا رکھتے ہوئے سائیڈ رخ کھڑے ہو کر (یا چت لیٹ کر) شروع کریں۔',
  };
}
