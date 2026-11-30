import { COMMON_17_JOINTS } from '../../constants/pose';
import {
  ExerciseWithAssignment,
  Joint17Name,
  NormalizedPoseFrame,
  SupportedLanguage,
} from '../../types';

export type CalibrationWorkflowState =
  | 'SEARCHING_FOR_CORRECT_POSITION'
  | 'POSITION_STABLE'
  | 'POSITION_AUTOMATICALLY_SAVED'
  | 'GHOST_REFERENCE_DISPLAYED'
  | 'START_BUTTON_ENABLED'
  | 'PATIENT_PRESSES_START'
  | 'WAITING_FOR_SAVED_POSITION'
  | 'GUIDING_PATIENT'
  | 'POSITION_MATCHED'
  | 'EXERCISE_READY'
  | 'EXERCISING'
  | 'CALIBRATING'
  | 'POSITION_SAVED'
  | 'WAITING_FOR_RETURN'
  | 'MATCHED';

export interface CalibratedPoseReference {
  exerciseId: number;
  personId: string;
  calibratedAtMs: number;
  joints: Record<Joint17Name, { x: number; y: number; confidence: number; isMissing: boolean }>;
  boundingBox: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
  centerX: number;
  centerY: number;
  bodyHeight: number;
  bodyWidth: number;
  aspectRatio: number;
  cameraPosition: 'front' | 'back';
  viewportWidth: number;
  viewportHeight: number;
  stanceWidth: number; // Inter-ankle distance
  confidenceAvg: number;
}

export interface PositionMatchingMetrics {
  isMatched: boolean;
  matchScore: number; // 0.0 to 1.0
  horizontalDisplacement: number; // liveCx - refCx (signed)
  verticalDisplacement: number; // liveCy - refCy (signed)
  relativeBodyScale: number; // liveHeight / refHeight
  bodyCenterDistance: number; // Euclidean distance
  relevantJointAlignment: number; // 0.0 to 1.0
  landmarkConfidence: number; // average confidence of relevant joints
  temporalStability: number; // 0.0 to 1.0
  guidanceCueEn: string;
  guidanceCueUr: string;
  feedbackEn: string;
  feedbackUr: string;
}

export type PoseMatchResult = PositionMatchingMetrics;

/**
 * Creates an immutable CalibratedPoseReference when RehabIQ automatically approves the starting position.
 * Does NOT store biometric identifiers or raw video frames.
 */
export function createCalibratedReference(
  frame: NormalizedPoseFrame,
  exercise: ExerciseWithAssignment,
  cameraPosition: 'front' | 'back',
  viewportWidth: number = 390,
  viewportHeight: number = 844,
): CalibratedPoseReference | null {
  if (!frame || !frame.joints) {
    return null;
  }

  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  let validCount = 0;
  let confSum = 0;

  const refJoints = {} as Record<Joint17Name, { x: number; y: number; confidence: number; isMissing: boolean }>;

  for (const name of COMMON_17_JOINTS) {
    const pt = frame.joints[name];
    if (pt && !pt.isMissing && pt.confidence >= 0.15) {
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
      validCount++;
      confSum += pt.confidence;
      refJoints[name] = {
        x: pt.x,
        y: pt.y,
        confidence: pt.confidence,
        isMissing: false,
      };
    } else {
      refJoints[name] = {
        x: pt?.x ?? 0.5,
        y: pt?.y ?? 0.5,
        confidence: 0,
        isMissing: true,
      };
    }
  }

  if (validCount < 6 || maxX <= minX || maxY <= minY) {
    return null;
  }

  const bw = Math.max(0.05, maxX - minX);
  const bh = Math.max(0.10, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  // Stance width (inter-ankle distance)
  let stanceWidth = 0.18;
  const la = refJoints['left_ankle'];
  const ra = refJoints['right_ankle'];
  if (la && !la.isMissing && ra && !ra.isMissing) {
    stanceWidth = Math.abs(ra.x - la.x);
  }

  return {
    exerciseId: exercise.exercise_id,
    personId: frame.personId,
    calibratedAtMs: Date.now(),
    joints: refJoints,
    boundingBox: { minX, minY, maxX, maxY },
    centerX: cx,
    centerY: cy,
    bodyHeight: bh,
    bodyWidth: bw,
    aspectRatio: bw / bh,
    cameraPosition,
    viewportWidth,
    viewportHeight,
    stanceWidth,
    confidenceAvg: validCount > 0 ? confSum / validCount : 0,
  };
}

/**
 * Compares live pose with saved calibration reference and calculates:
 * - Horizontal displacement (signed)
 * - Vertical displacement (signed)
 * - Relative body scale (scale ratio)
 * - Body centre distance
 * - Relevant joint alignment (exercise-specific)
 * - Landmark confidence
 * Generates directional voice guidance cues in English and Urdu.
 */
export function matchLivePoseToCalibration(
  liveFrame: NormalizedPoseFrame | null,
  reference: CalibratedPoseReference | null,
  exercise: ExerciseWithAssignment,
  isFrontCamera: boolean = true,
): PositionMatchingMetrics {
  if (!reference) {
    return {
      isMatched: false,
      matchScore: 0,
      horizontalDisplacement: 0,
      verticalDisplacement: 0,
      relativeBodyScale: 0,
      bodyCenterDistance: 1.0,
      relevantJointAlignment: 0,
      landmarkConfidence: 0,
      temporalStability: 0,
      guidanceCueEn: 'No saved position reference.',
      guidanceCueUr: 'کوئی محفوظ پوزیشن نہیں ملی۔',
      feedbackEn: 'No saved position reference.',
      feedbackUr: 'کوئی محفوظ پوزیشن نہیں ملی۔',
    };
  }

  if (!liveFrame || !liveFrame.joints) {
    return {
      isMatched: false,
      matchScore: 0,
      horizontalDisplacement: 0,
      verticalDisplacement: 0,
      relativeBodyScale: 0,
      bodyCenterDistance: 1.0,
      relevantJointAlignment: 0,
      landmarkConfidence: 0,
      temporalStability: 0,
      guidanceCueEn: 'Return to your marked position.',
      guidanceCueUr: 'اپنے نشان زدہ پوزیشن پر واپس آئیں۔',
      feedbackEn: 'Return to your marked position.',
      feedbackUr: 'اپنے نشان زدہ پوزیشن پر واپس آئیں۔',
    };
  }

  // Calculate live bounding box and center
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  let liveValidCount = 0;
  let liveConfSum = 0;

  for (const name of COMMON_17_JOINTS) {
    const pt = liveFrame.joints[name];
    if (pt && !pt.isMissing && pt.confidence >= 0.15) {
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
      liveValidCount++;
      liveConfSum += pt.confidence;
    }
  }

  if (liveValidCount < 5 || maxX <= minX || maxY <= minY) {
    return {
      isMatched: false,
      matchScore: 0,
      horizontalDisplacement: 0,
      verticalDisplacement: 0,
      relativeBodyScale: 0,
      bodyCenterDistance: 1.0,
      relevantJointAlignment: 0,
      landmarkConfidence: 0,
      temporalStability: 0,
      guidanceCueEn: 'Return to your marked position.',
      guidanceCueUr: 'اپنے نشان زدہ پوزیشن پر واپس آئیں۔',
      feedbackEn: 'Return to your marked position.',
      feedbackUr: 'اپنے نشان زدہ پوزیشن پر واپس آئیں۔',
    };
  }

  const liveHeight = maxY - minY;
  const liveCx = (minX + maxX) / 2;
  const liveCy = (minY + maxY) / 2;

  // 1. Displacements
  const dx = liveCx - reference.centerX; // positive = to screen right of reference
  const dy = liveCy - reference.centerY; // positive = lower on screen
  const centerDist = Math.hypot(dx, dy);

  // 2. Relative body scale
  const scaleRatio = liveHeight / Math.max(1e-4, reference.bodyHeight);

  // 3. Exercise-specific relevant joints
  // Standing Hip Abduction: pelvis, hips, knees, ankles, feet
  const relevantJoints: Joint17Name[] = exercise.exercise_id === 6 || exercise.name.toLowerCase().includes('hip')
    ? ['left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle']
    : (exercise.required_joints.length > 0 ? exercise.required_joints : ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', 'left_knee', 'right_knee']);

  let jointDistSum = 0;
  let evaluatedJoints = 0;
  let relevantConfSum = 0;
  let missingRelevantCount = 0;

  for (const jName of relevantJoints) {
    const liveJ = liveFrame.joints[jName];
    const refJ = reference.joints[jName];

    if (!liveJ || liveJ.isMissing) {
      missingRelevantCount++;
      continue;
    }

    relevantConfSum += liveJ.confidence;
    if (refJ && !refJ.isMissing) {
      jointDistSum += Math.hypot(liveJ.x - refJ.x, liveJ.y - refJ.y);
      evaluatedJoints++;
    }
  }

  const avgJointDist = evaluatedJoints > 0 ? jointDistSum / evaluatedJoints : 0.4;
  const jointScore = Math.max(0, 1.0 - (avgJointDist / 0.18));
  const avgLandmarkConf = relevantJoints.length > 0 ? relevantConfSum / relevantJoints.length : 0.7;

  // Stance consistency
  let stanceScore = 1.0;
  const liveLa = liveFrame.joints['left_ankle'];
  const liveRa = liveFrame.joints['right_ankle'];
  if (liveLa && !liveLa.isMissing && liveRa && !liveRa.isMissing && reference.stanceWidth > 0.05) {
    const liveStance = Math.abs(liveRa.x - liveLa.x);
    const stanceDiff = Math.abs(liveStance - reference.stanceWidth);
    stanceScore = Math.max(0, 1.0 - (stanceDiff / 0.15));
  }

  // Scoring
  const centerScore = Math.max(0, 1.0 - (centerDist / 0.22));
  const scaleScore = Math.max(0, 1.0 - (Math.abs(scaleRatio - 1.0) / 0.30));
  const totalScore = 0.35 * centerScore + 0.25 * scaleScore + 0.25 * jointScore + 0.15 * stanceScore;

  // Match criteria:
  // - totalScore >= 0.70
  // - centerDist <= 0.18
  // - scaleRatio between 0.74 and 1.32
  // - no more than 1 relevant joint missing
  const isMatched =
    totalScore >= 0.70 &&
    centerDist <= 0.18 &&
    scaleRatio >= 0.74 &&
    scaleRatio <= 1.32 &&
    missingRelevantCount <= 1;

  // Directional Voice Guidance Cues
  let guidanceCueEn = 'Position matched. Let\'s begin.';
  let guidanceCueUr = 'پوزیشن درست ہے۔ آئیے شروع کرتے ہیں۔';

  if (!isMatched) {
    if (scaleRatio > 1.28) {
      guidanceCueEn = 'Move back a little (Step back).';
      guidanceCueUr = 'تھوڑا پیچھے ہٹیں۔';
    } else if (scaleRatio < 0.72) {
      guidanceCueEn = 'Move forward a little.';
      guidanceCueUr = 'تھوڑا آگے آئیں۔';
    } else if (Math.abs(dx) > 0.08) {
      // In front camera mirror mode, patient sees self as in a mirror.
      // dx = liveCx - refCx > 0 means live image is to the right of ghost.
      // In mirror view, to move left on screen towards ghost, patient moves to their physical left.
      if (isFrontCamera) {
        if (dx > 0) {
          guidanceCueEn = 'Move slightly to your left.';
          guidanceCueUr = 'تھوڑا بائیں جانب آئیں۔';
        } else {
          guidanceCueEn = 'Move slightly to your right.';
          guidanceCueUr = 'تھوڑا دائیں جانب آئیں۔';
        }
      } else {
        // Rear camera (direct observer perspective)
        if (dx > 0) {
          guidanceCueEn = 'Move slightly to your right.';
          guidanceCueUr = 'تھوڑا دائیں جانب آئیں۔';
        } else {
          guidanceCueEn = 'Move slightly to your left.';
          guidanceCueUr = 'تھوڑا بائیں جانب آئیں۔';
        }
      }
    } else if (centerDist > 0.15) {
      guidanceCueEn = 'Move towards the centre.';
      guidanceCueUr = 'درمیان کی طرف آئیں۔';
    } else if (missingRelevantCount > 1) {
      guidanceCueEn = 'Stand at the marked position.';
      guidanceCueUr = 'نشان زدہ پوزیشن پر کھڑے ہوں۔';
    } else {
      guidanceCueEn = 'Stand at the marked position.';
      guidanceCueUr = 'نشان زدہ پوزیشن پر کھڑے ہوں۔';
    }
  } else {
    guidanceCueEn = 'Position matched. Let\'s begin.';
    guidanceCueUr = 'پوزیشن درست ہے۔ آئیے شروع کرتے ہیں۔';
  }

  return {
    isMatched,
    matchScore: Number(totalScore.toFixed(3)),
    horizontalDisplacement: Number(dx.toFixed(3)),
    verticalDisplacement: Number(dy.toFixed(3)),
    relativeBodyScale: Number(scaleRatio.toFixed(3)),
    bodyCenterDistance: Number(centerDist.toFixed(3)),
    relevantJointAlignment: Number(jointScore.toFixed(3)),
    landmarkConfidence: Number(avgLandmarkConf.toFixed(3)),
    temporalStability: Number(centerScore.toFixed(3)),
    guidanceCueEn,
    guidanceCueUr,
    feedbackEn: guidanceCueEn,
    feedbackUr: guidanceCueUr,
  };
}

/**
 * Manages stability over consecutive matching frames.
 * Requires sustained matching across ~30 frames (~1.0 sec) before triggering automatic exercise launch.
 */
export class CalibrationStabilityTracker {
  private consecutiveMatchCount: number = 0;
  private requiredStableFrames: number;

  constructor(requiredStableFrames: number = 25) {
    this.requiredStableFrames = requiredStableFrames;
  }

  public update(isMatched: boolean): {
    matchStreak: number;
    matchProgress: number; // 0.0 to 1.0
    isStable: boolean;
  } {
    if (isMatched) {
      this.consecutiveMatchCount++;
    } else {
      this.consecutiveMatchCount = Math.max(0, this.consecutiveMatchCount - 2);
    }

    const progress = Math.min(1.0, this.consecutiveMatchCount / this.requiredStableFrames);
    const isStable = this.consecutiveMatchCount >= this.requiredStableFrames;

    return {
      matchStreak: this.consecutiveMatchCount,
      matchProgress: Number(progress.toFixed(2)),
      isStable,
    };
  }

  public reset(): void {
    this.consecutiveMatchCount = 0;
  }
}
