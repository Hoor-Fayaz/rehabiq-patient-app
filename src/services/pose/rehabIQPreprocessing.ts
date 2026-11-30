import { Joint17Name, NormalizedPoseFrame } from '../../types';
import {
  EXPERIMENT_3_CONFIG,
  MODEL_17_JOINT_ORDER,
  SUPPORTED_EXERCISES_BY_APP_ID,
  SUPPORTED_EXERCISES_BY_ONNX_ID,
} from './rehabIQModelConfig';
import {
  PreparedPoseSequence,
  ReconstructionMetrics,
  SupportedExerciseKey,
} from './rehabIQInferenceTypes';

export interface PreprocessingOptions {
  /**
   * Fourth feature mode:
   * 'visibility': continuous joint tracking confidence/visibility [0.0 - 1.0] (VERIFIED from MobiPhysio training dataset)
   * 'missing_indicator': 0.0 if present, 1.0 if missing
   */
  fourthFeatureMode?: 'visibility' | 'missing_indicator';
  /**
   * If true, throws error on non-finite values (NaN / Inf).
   * If false, replaces non-finite values with 0.0 and marks missing.
   */
  strictFiniteCheck?: boolean;
}

/**
 * Validates an Application Exercise ID (from FIXED_12_EXERCISES) and maps it to
 * the corresponding Experiment 3 ONNX model integer ID (0..4).
 */
export function validateAppExerciseId(appExerciseId: number): {
  isValid: boolean;
  onnxExerciseId: number;
  exerciseKey: SupportedExerciseKey | 'unsupported';
} {
  if (appExerciseId in SUPPORTED_EXERCISES_BY_APP_ID) {
    const mapping = SUPPORTED_EXERCISES_BY_APP_ID[appExerciseId];
    return {
      isValid: true,
      onnxExerciseId: mapping.onnxExerciseId,
      exerciseKey: mapping.exerciseKey,
    };
  }

  return {
    isValid: false,
    onnxExerciseId: -1,
    exerciseKey: 'unsupported',
  };
}

/**
 * Validates an ONNX integer Exercise ID (strictly 0..4).
 */
export function validateOnnxExerciseId(onnxExerciseId: number): {
  isValid: boolean;
  onnxExerciseId: number;
  exerciseKey: SupportedExerciseKey | 'unsupported';
} {
  if (onnxExerciseId in SUPPORTED_EXERCISES_BY_ONNX_ID) {
    const mapping = SUPPORTED_EXERCISES_BY_ONNX_ID[onnxExerciseId];
    return {
      isValid: true,
      onnxExerciseId: mapping.onnxExerciseId,
      exerciseKey: mapping.exerciseKey,
    };
  }

  return {
    isValid: false,
    onnxExerciseId: -1,
    exerciseKey: 'unsupported',
  };
}

/**
 * Validates an exercise ID, accepting either an Application Exercise ID or raw ONNX Exercise ID.
 * When isAppId is true (default), checks Application Exercise IDs first.
 */
export function validateExerciseId(
  exerciseId: number,
  isAppId: boolean = true,
): {
  isValid: boolean;
  onnxExerciseId: number;
  exerciseKey: SupportedExerciseKey | 'unsupported';
} {
  if (isAppId) {
    const appVal = validateAppExerciseId(exerciseId);
    if (appVal.isValid) {
      return appVal;
    }
  }

  // Fallback check against raw ONNX IDs (0..4)
  return validateOnnxExerciseId(exerciseId);
}

/**
 * Full-recording temporal linear interpolation resampling an array of NormalizedPoseFrames
 * into exactly 144 frames of 68 features (17 joints × 4 features), matching Experiment 3.
 *
 * Adheres strictly to Section 5: Full-recording temporal interpolation.
 */
export function preparePoseSequenceFromFrames(
  frames: NormalizedPoseFrame[],
  exerciseId: number,
  options: PreprocessingOptions = {},
): PreparedPoseSequence {
  const { fourthFeatureMode = 'visibility', strictFiniteCheck = true } =
    options;

  const validation = validateExerciseId(exerciseId);
  if (!validation.isValid) {
    throw new Error(
      `Unsupported exercise ID: ${exerciseId}. Experiment 3 only supports: ` +
        Object.values(SUPPORTED_EXERCISES_BY_ONNX_ID)
          .map(m => `${m.displayName} (ONNX ID: ${m.onnxExerciseId})`)
          .join(', '),
    );
  }

  const targetLength = EXPERIMENT_3_CONFIG.SEQUENCE_LENGTH; // 144
  const featureDim = EXPERIMENT_3_CONFIG.INPUT_FEATURES; // 68
  const totalElements = targetLength * featureDim; // 9792
  const tensorData = new Float32Array(totalElements);

  if (!frames || frames.length === 0) {
    return {
      data: tensorData,
      dims: [1, targetLength, featureDim],
      exerciseId: validation.onnxExerciseId,
      frameCount: 0,
      hasMissingJoints: true,
      missingFrameCount: targetLength,
    };
  }

  const srcLen = frames.length;
  let missingFrameCount = 0;

  for (let t = 0; t < targetLength; t++) {
    // Continuous sampling point in original recording: [0, srcLen - 1]
    const continuousIndex = (t * (srcLen - 1)) / (targetLength - 1);
    const i0 = Math.floor(continuousIndex);
    const i1 = Math.min(srcLen - 1, Math.ceil(continuousIndex));
    const alpha = continuousIndex - i0;

    const frame0 = frames[i0];
    const frame1 = frames[i1];

    const hasMissingInFrame =
      frame0.missingMask.some(Boolean) || frame1.missingMask.some(Boolean);
    if (hasMissingInFrame) {
      missingFrameCount += 1;
    }

    MODEL_17_JOINT_ORDER.forEach((jointName, jIdx) => {
      const j0 = frame0.joints[jointName];
      const j1 = frame1.joints[jointName];

      let x: number;
      let y: number;
      let z: number;
      let conf: number;
      let fourth: number;

      if (!j0 || !j1 || j0.isMissing || j1.isMissing) {
        // Missing joint handling
        const validJoint = j0 && !j0.isMissing ? j0 : j1 && !j1.isMissing ? j1 : null;
        x = validJoint ? validJoint.x : 0.0;
        y = validJoint ? validJoint.y : 0.0;
        z = validJoint ? (validJoint.z ?? 0.0) : 0.0;
        conf = validJoint ? validJoint.confidence : 0.0;
        fourth = fourthFeatureMode === 'missing_indicator' ? 1.0 : conf;
      } else {
        // Linear interpolation between the two adjacent normalized frames
        x = j0.x + alpha * (j1.x - j0.x);
        y = j0.y + alpha * (j1.y - j0.y);
        z = (j0.z ?? 0.0) + alpha * ((j1.z ?? 0.0) - (j0.z ?? 0.0));
        conf = j0.confidence + alpha * (j1.confidence - j0.confidence);
        fourth = fourthFeatureMode === 'missing_indicator' ? 0.0 : conf;
      }

      // Check finite numerical stability
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(fourth)) {
        if (strictFiniteCheck) {
          throw new Error(
            `Non-finite landmark detected at frame index ${t}, joint '${jointName}': ` +
              `[x=${x}, y=${y}, z=${z}, fourth=${fourth}]`,
          );
        } else {
          x = 0.0;
          y = 0.0;
          z = 0.0;
          fourth = fourthFeatureMode === 'missing_indicator' ? 1.0 : 0.0;
        }
      }

      const baseOffset = t * featureDim + jIdx * 4;
      tensorData[baseOffset] = x;
      tensorData[baseOffset + 1] = y;
      tensorData[baseOffset + 2] = z;
      tensorData[baseOffset + 3] = fourth;
    });
  }

  return {
    data: tensorData,
    dims: [1, targetLength, featureDim],
    exerciseId: validation.onnxExerciseId,
    frameCount: srcLen,
    hasMissingJoints: missingFrameCount > 0,
    missingFrameCount,
  };
}

/**
 * Calculates Reconstruction Metrics comparing original prepared input sequence
 * against the ONNX model reconstruction output.
 *
 * Output is STRICTLY labeled as Experimental Reconstruction Error.
 */
export function calculateReconstructionMetrics(
  inputSequence: Float32Array,
  reconstructedSequence: Float32Array,
): ReconstructionMetrics {
  const targetLength = EXPERIMENT_3_CONFIG.SEQUENCE_LENGTH; // 144
  const numJoints = EXPERIMENT_3_CONFIG.NUM_JOINTS; // 17
  const featuresPerJoint = EXPERIMENT_3_CONFIG.FEATURES_PER_JOINT; // 4
  const featureDim = EXPERIMENT_3_CONFIG.INPUT_FEATURES; // 68

  if (
    inputSequence.length !== reconstructedSequence.length ||
    inputSequence.length !== targetLength * featureDim
  ) {
    throw new Error(
      `Shape mismatch in reconstruction metrics: input length ${inputSequence.length} vs reconstruction ${reconstructedSequence.length}`,
    );
  }

  const perJointMseSum: Record<Joint17Name, number> = {} as any;
  MODEL_17_JOINT_ORDER.forEach(j => {
    perJointMseSum[j] = 0;
  });

  let totalSquaredDiff = 0;
  const numTotalValues = inputSequence.length;

  for (let t = 0; t < targetLength; t++) {
    for (let j = 0; j < numJoints; j++) {
      const jointName = MODEL_17_JOINT_ORDER[j];
      const offset = t * featureDim + j * featuresPerJoint;

      let jointSqDiff = 0;
      for (let f = 0; f < featuresPerJoint; f++) {
        const diff = inputSequence[offset + f] - reconstructedSequence[offset + f];
        const sq = diff * diff;
        jointSqDiff += sq;
        totalSquaredDiff += sq;
      }
      perJointMseSum[jointName] += jointSqDiff / featuresPerJoint;
    }
  }

  const perJointMse: Record<Joint17Name, number> = {} as any;
  let maxJoint: Joint17Name = MODEL_17_JOINT_ORDER[0];
  let maxMse = -1;

  MODEL_17_JOINT_ORDER.forEach(j => {
    const mse = perJointMseSum[j] / targetLength;
    perJointMse[j] = Number(mse.toFixed(6));
    if (mse > maxMse) {
      maxMse = mse;
      maxJoint = j;
    }
  });

  const overallMse = Number((totalSquaredDiff / numTotalValues).toFixed(6));

  return {
    overallMse,
    perJointMse,
    maxJointError: {
      joint: maxJoint,
      mse: Number(maxMse.toFixed(6)),
    },
    experimentalReconstructionError: overallMse,
  };
}
