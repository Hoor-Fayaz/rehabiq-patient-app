import {
  EXPERIMENT_3_CONFIG,
  MODEL_17_JOINT_ORDER,
  SUPPORTED_EXERCISES_BY_APP_ID,
  SUPPORTED_EXERCISES_BY_ONNX_ID,
  getOnnxExerciseIdFromAppId,
  isExerciseSupportedByExperiment3,
} from '../src/services/pose/rehabIQModelConfig';
import {
  calculateReconstructionMetrics,
  preparePoseSequenceFromFrames,
  validateExerciseId,
} from '../src/services/pose/rehabIQPreprocessing';
import {
  rehabIQOnnxService,
  RehabIQOnnxService,
} from '../src/services/pose/rehabIQOnnxService';
import { Joint17Name, Joint17Point, NormalizedPoseFrame } from '../src/types';

function createMockFrame(
  frameIndex: number,
  perturbation: number = 0,
  hasMissing: boolean = false,
  nonFiniteVal?: number,
): NormalizedPoseFrame {
  const joints: Record<Joint17Name, Joint17Point> = {} as any;
  const missingMask: boolean[] = [];

  MODEL_17_JOINT_ORDER.forEach((jointName, idx) => {
    const isMissing = hasMissing && idx === 9; // e.g. left wrist missing
    const xVal =
      nonFiniteVal !== undefined && idx === 0
        ? nonFiniteVal
        : 0.5 + idx * 0.02 + perturbation * 0.01;
    const yVal = 0.4 + idx * 0.03 + perturbation * 0.01;

    joints[jointName] = {
      index: idx,
      name: jointName,
      x: Math.max(0, Math.min(1, xVal)),
      y: Math.max(0, Math.min(1, yVal)),
      z: 0,
      confidence: isMissing ? 0.2 : 0.95,
      isMissing,
      isInterpolated: false,
    };
    missingMask.push(isMissing);
  });

  return {
    frameIndex,
    timestampMs: frameIndex * 33.33,
    source: 'MediaPipe',
    personId: 'patient-primary',
    joints,
    missingMask,
  };
}

describe('RehabIQ Experiment 3 ONNX Integration Suite', () => {
  beforeEach(async () => {
    await rehabIQOnnxService.dispose();
  });

  describe('1. Model Architecture & Configuration Verification', () => {
    it('verifies exact model architecture constants', () => {
      expect(EXPERIMENT_3_CONFIG.INPUT_FEATURES).toBe(68);
      expect(EXPERIMENT_3_CONFIG.SEQUENCE_LENGTH).toBe(144);
      expect(EXPERIMENT_3_CONFIG.NUM_JOINTS).toBe(17);
      expect(EXPERIMENT_3_CONFIG.FEATURES_PER_JOINT).toBe(4);
      expect(EXPERIMENT_3_CONFIG.EXERCISE_EMBEDDING_DIM).toBe(8);
      expect(EXPERIMENT_3_CONFIG.ENCODER_LAYERS).toBe(2);
      expect(EXPERIMENT_3_CONFIG.ENCODER_HIDDEN_SIZE).toBe(128);
      expect(EXPERIMENT_3_CONFIG.LATENT_DIM).toBe(64);
      expect(EXPERIMENT_3_CONFIG.DECODER_LAYERS).toBe(2);
      expect(EXPERIMENT_3_CONFIG.DECODER_HIDDEN_SIZE).toBe(128);
      expect(EXPERIMENT_3_CONFIG.INPUT_POSE_NAME).toBe('pose_sequence');
      expect(EXPERIMENT_3_CONFIG.INPUT_EXERCISE_ID_NAME).toBe('exercise_id');
      expect(EXPERIMENT_3_CONFIG.OUTPUT_RECONSTRUCTION_NAME).toBe('reconstruction');
    });

    it('verifies 17-joint ordering matches Section 5 strictly', () => {
      expect(MODEL_17_JOINT_ORDER).toEqual([
        'nose',
        'left_eye',
        'right_eye',
        'left_ear',
        'right_ear',
        'left_shoulder',
        'right_shoulder',
        'left_elbow',
        'right_elbow',
        'left_wrist',
        'right_wrist',
        'left_hip',
        'right_hip',
        'left_knee',
        'right_knee',
        'left_ankle',
        'right_ankle',
      ]);
      expect(MODEL_17_JOINT_ORDER.length).toBe(17);
    });
  });

  describe('2. Exercise ID Mappings & Validation', () => {
    it('verifies all 5 supported exercise IDs map correctly', () => {
      // 0 = Hip_Flexion
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[0].exerciseKey).toBe('Hip_Flexion');
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[0].appExerciseId).toBe(5);

      // 1 = Lumbar_Flexion
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[1].exerciseKey).toBe('Lumbar_Flexion');
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[1].appExerciseId).toBe(10);

      // 2 = Shoulder_Abduction
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[2].exerciseKey).toBe('Shoulder_Abduction');
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[2].appExerciseId).toBe(1);

      // 3 = Shoulder_Circumduction
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[3].exerciseKey).toBe('Shoulder_Circumduction');
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[3].appExerciseId).toBe(3);

      // 4 = Shoulder_External_Rotation
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[4].exerciseKey).toBe('Shoulder_External_Rotation');
      expect(SUPPORTED_EXERCISES_BY_ONNX_ID[4].appExerciseId).toBe(2);
    });

    it('validates exercise IDs via validateExerciseId for both ONNX and App IDs', () => {
      // Validating raw ONNX IDs (0..4)
      [0, 1, 2, 3, 4].forEach(id => {
        const v = validateExerciseId(id, false);
        expect(v.isValid).toBe(true);
        expect(v.onnxExerciseId).toBe(id);
      });

      // Validating via App exercise IDs (1, 2, 3, 5, 10)
      expect(validateExerciseId(5, true).onnxExerciseId).toBe(0); // Hip Flexion
      expect(validateExerciseId(10, true).onnxExerciseId).toBe(1); // Lumbar Flexion
      expect(validateExerciseId(1, true).onnxExerciseId).toBe(2); // Shoulder Abduction
      expect(validateExerciseId(3, true).onnxExerciseId).toBe(3); // Shoulder Circumduction
      expect(validateExerciseId(2, true).onnxExerciseId).toBe(4); // Shoulder External Rotation
    });

    it('rejects unsupported exercise IDs cleanly', () => {
      const unsupportedIds = [99, 4, 7, 8, 9, 11, 12, -1];
      // 4 is valid (Shoulder External Rotation), let's test strictly unsupported app IDs
      [6, 7, 8, 9, 11, 12, 999, -5].forEach(badId => {
        const v = validateExerciseId(badId);
        expect(v.isValid).toBe(false);
        expect(v.onnxExerciseId).toBe(-1);
        expect(v.exerciseKey).toBe('unsupported');
      });
    });

    it('checks helper functions getOnnxExerciseIdFromAppId and isExerciseSupportedByExperiment3', () => {
      expect(isExerciseSupportedByExperiment3(1)).toBe(true);
      expect(getOnnxExerciseIdFromAppId(1)).toBe(2);

      expect(isExerciseSupportedByExperiment3(7)).toBe(false); // Squat is rule-based only
      expect(getOnnxExerciseIdFromAppId(7)).toBeNull();
    });
  });

  describe('3. Temporal Resampling & Input Tensor Preparation', () => {
    it('resamples a 60-frame recording to exactly 144 frames of 68 features', () => {
      const rawFrames: NormalizedPoseFrame[] = [];
      for (let i = 0; i < 60; i++) {
        rawFrames.push(createMockFrame(i, Math.sin(i / 10)));
      }

      const prepared = preparePoseSequenceFromFrames(rawFrames, 0); // Hip Flexion
      expect(prepared.dims).toEqual([1, 144, 68]);
      expect(prepared.data.length).toBe(144 * 68);
      expect(prepared.exerciseId).toBe(0);
      expect(prepared.frameCount).toBe(60);
    });

    it('resamples a 250-frame recording down to exactly 144 frames of 68 features', () => {
      const rawFrames: NormalizedPoseFrame[] = [];
      for (let i = 0; i < 250; i++) {
        rawFrames.push(createMockFrame(i, Math.cos(i / 20)));
      }

      const prepared = preparePoseSequenceFromFrames(rawFrames, 1); // Shoulder Abduction (App ID 1 -> ONNX ID 2)
      expect(prepared.dims).toEqual([1, 144, 68]);
      expect(prepared.data.length).toBe(9792);
      expect(prepared.exerciseId).toBe(2);
    });

    it('handles empty input frames gracefully', () => {
      const prepared = preparePoseSequenceFromFrames([], 1);
      expect(prepared.dims).toEqual([1, 144, 68]);
      expect(prepared.data.length).toBe(9792);
      expect(prepared.hasMissingJoints).toBe(true);
      expect(prepared.missingFrameCount).toBe(144);
    });

    it('verifies fourth feature semantics (missing_indicator vs visibility)', () => {
      const framesWithMissing = [
        createMockFrame(0, 0, false),
        createMockFrame(1, 0, true), // left_wrist is missing
      ];

      // Default mode: missing_indicator (0.0 present, 1.0 missing)
      const prepMissing = preparePoseSequenceFromFrames(framesWithMissing, 0, {
        fourthFeatureMode: 'missing_indicator',
      });
      // Joint index 9 is left_wrist, offset = 9 * 4 + 3 = 39
      const wristMissingVal = prepMissing.data[39];
      expect(wristMissingVal).toBe(0.0); // frame 0 is present

      // Visibility mode
      const prepVis = preparePoseSequenceFromFrames(framesWithMissing, 0, {
        fourthFeatureMode: 'visibility',
      });
      expect(prepVis.data[39]).toBeGreaterThan(0.5); // confidence ~0.95
    });

    it('throws error when non-finite values are detected under strict check', () => {
      const corruptFrames = [
        createMockFrame(0, 0, false, NaN),
        createMockFrame(1, 0, false),
      ];

      expect(() => {
        preparePoseSequenceFromFrames(corruptFrames, 0, { strictFiniteCheck: true });
      }).toThrow(/Non-finite landmark detected/);
    });

    it('sanitizes non-finite values safely when strict check is disabled', () => {
      const corruptFrames = [
        createMockFrame(0, 0, false, Infinity),
        createMockFrame(1, 0, false),
      ];

      const prep = preparePoseSequenceFromFrames(corruptFrames, 0, {
        strictFiniteCheck: false,
      });
      expect(prep.dims).toEqual([1, 144, 68]);
      expect(Number.isFinite(prep.data[0])).toBe(true);
    });
  });

  describe('4. Reconstruction Metrics & Experimental Error Calculation', () => {
    it('computes MSE accurately between identical sequences (MSE = 0)', () => {
      const data = new Float32Array(144 * 68).fill(0.5);
      const metrics = calculateReconstructionMetrics(data, data);
      expect(metrics.overallMse).toBe(0);
      expect(metrics.experimentalReconstructionError).toBe(0);
      expect(metrics.maxJointError.mse).toBe(0);
    });

    it('computes MSE with per-joint breakdown on perturbed sequence', () => {
      const input = new Float32Array(144 * 68).fill(0.5);
      const recon = new Float32Array(144 * 68).fill(0.5);

      // Perturb nose (joint 0) across all 144 frames by +0.1 in all 4 features
      for (let t = 0; t < 144; t++) {
        for (let f = 0; f < 4; f++) {
          recon[t * 68 + f] = 0.6; // diff = 0.1, diff^2 = 0.01
        }
      }

      const metrics = calculateReconstructionMetrics(input, recon);
      expect(metrics.perJointMse['nose']).toBeCloseTo(0.01, 4);
      expect(metrics.perJointMse['left_wrist']).toBe(0);
      expect(metrics.maxJointError.joint).toBe('nose');
      expect(metrics.experimentalReconstructionError).toBeGreaterThan(0);
    });
  });

  describe('5. RehabIQ ONNX Inference Service Integration', () => {
    it('reports session status correctly when model is not yet loaded', async () => {
      const status = rehabIQOnnxService.getStatus();
      expect(status.isLoaded).toBe(false);
      expect(rehabIQOnnxService.isModelLoaded()).toBe(false);
    });

    it('gracefully handles inference when ONNX model is unbundled without crashing', async () => {
      const rawFrames = [createMockFrame(0), createMockFrame(1)];
      const result = await rehabIQOnnxService.runInferenceOnFrames(rawFrames, 0); // Hip Flexion

      expect(result.isModelLoaded).toBe(false);
      expect(result.inferenceAvailable).toBe(false);
      expect(result.exerciseKey).toBe('Hip_Flexion');
      expect(result.onnxExerciseId).toBe(0);
      expect(result.statusMessage).toContain('is not loaded on device');
    });

    it('rejects unsupported exercises before running inference', async () => {
      const rawFrames = [createMockFrame(0), createMockFrame(1)];
      const result = await rehabIQOnnxService.runInferenceOnFrames(rawFrames, 7); // Squat (App ID 7)

      expect(result.inferenceAvailable).toBe(false);
      expect(result.exerciseKey).toBe('unsupported');
      expect(result.onnxExerciseId).toBeNull();
      expect(result.statusMessage).toContain('not supported by Experiment 3 model');
    });

    it('tests all 5 supported exercises route with correct ONNX exercise IDs', async () => {
      const rawFrames = [createMockFrame(0), createMockFrame(1)];

      const expectedMappings = [
        { appId: 5, expectedOnnxId: 0, expectedKey: 'Hip_Flexion' },
        { appId: 10, expectedOnnxId: 1, expectedKey: 'Lumbar_Flexion' },
        { appId: 1, expectedOnnxId: 2, expectedKey: 'Shoulder_Abduction' },
        { appId: 3, expectedOnnxId: 3, expectedKey: 'Shoulder_Circumduction' },
        { appId: 2, expectedOnnxId: 4, expectedKey: 'Shoulder_External_Rotation' },
      ];

      for (const mapping of expectedMappings) {
        const result = await rehabIQOnnxService.runInferenceOnFrames(rawFrames, mapping.appId);
        expect(result.exerciseKey).toBe(mapping.expectedKey);
        expect(result.onnxExerciseId).toBe(mapping.expectedOnnxId);
      }
    });

    it('supports session cleanup and dispose cleanly', async () => {
      await rehabIQOnnxService.dispose();
      expect(rehabIQOnnxService.isModelLoaded()).toBe(false);
    });
  });

  describe('6. Model Packaging & Asset Integrity Verification', () => {
    const fs = require('fs');
    const crypto = require('crypto');

    const expectedSha256 =
      '95ec4ad540e4240c290495f56fa1a461b44fd756b6edd3d4c448df2dc607d1cc';
    const expectedSizeBytes = 2111112;

    const locations = [
      'model/RehabIQ_Experiment3_Reconstruction.onnx',
      'src/assets/models/RehabIQ_Experiment3_Reconstruction.onnx',
      'ios/RehabIQ/Models/RehabIQ_Experiment3_Reconstruction.onnx',
      'android/app/src/main/assets/models/RehabIQ_Experiment3_Reconstruction.onnx',
    ];

    locations.forEach(loc => {
      it(`verifies existence, size, and SHA-256 for ${loc}`, () => {
        expect(fs.existsSync(loc)).toBe(true);
        const stat = fs.statSync(loc);
        expect(stat.size).toBe(expectedSizeBytes);

        const content = fs.readFileSync(loc);
        const hash = crypto.createHash('sha256').update(content).digest('hex');
        expect(hash).toBe(expectedSha256);
      });
    });

    it('resolves default model path correctly', () => {
      const defaultPath = rehabIQOnnxService.getDefaultModelPath();
      expect(defaultPath).toBeTruthy();
    });
  });

  describe('7. Real Held-Out Test Data Parity Verification for All 5 Exercises', () => {
    const fixtures = require('../src/assets/models/Five_Exercise_Real_Test_Fixtures.json');

    const referenceExpectedMetrics = [
      {
        exercise: 'Hip_Flexion',
        exerciseId: 0,
        expectedMse: 0.014291,
      },
      {
        exercise: 'Lumbar_Flexion',
        exerciseId: 1,
        expectedMse: 0.023123,
      },
      {
        exercise: 'Shoulder_Abduction',
        exerciseId: 2,
        expectedMse: 0.008421,
      },
      {
        exercise: 'Shoulder_Circumduction',
        exerciseId: 3,
        expectedMse: 0.016025,
      },
      {
        exercise: 'Shoulder_External_Rotation',
        exerciseId: 4,
        expectedMse: 0.003431,
      },
    ];

    referenceExpectedMetrics.forEach(ref => {
      it(`validates real held-out data & reference MSE for ${ref.exercise} (ID ${ref.exerciseId})`, () => {
        const fixture = fixtures[ref.exercise];
        expect(fixture).toBeDefined();
        expect(fixture.exercise_id).toBe(ref.exerciseId);

        // Flatten 144x68 to 1D Float32Array
        const inputFlat = new Float32Array(fixture.input.flat());
        const reconFlat = new Float32Array(fixture.reconstruction.flat());

        expect(inputFlat.length).toBe(144 * 68);
        expect(reconFlat.length).toBe(144 * 68);

        // Verify finite values
        for (let i = 0; i < inputFlat.length; i++) {
          expect(Number.isFinite(inputFlat[i])).toBe(true);
          expect(Number.isFinite(reconFlat[i])).toBe(true);
        }

        // Calculate reconstruction metrics
        const metrics = calculateReconstructionMetrics(inputFlat, reconFlat);
        expect(metrics.overallMse).toBeCloseTo(ref.expectedMse, 4);
        expect(metrics.experimentalReconstructionError).toBeCloseTo(ref.expectedMse, 4);

        // Ensure per-joint errors are finite and computed for all 17 joints
        MODEL_17_JOINT_ORDER.forEach(j => {
          expect(metrics.perJointMse[j]).toBeDefined();
          expect(metrics.perJointMse[j]).toBeGreaterThanOrEqual(0);
        });
      });
    });
  });
});
