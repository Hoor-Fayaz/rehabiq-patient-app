import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { AppProvider } from '../src/context/AppContext';
import {
  getMobiPhysioExerciseByAppId,
  getMobiPhysioExerciseByOnnxId,
  getMobiPhysioOnnxIdFromAppId,
  isExerciseSupportedByQualityModel,
  MOBIPHYSIO_17_JOINT_ORDER,
  MOBIPHYSIO_EXERCISES_BY_ONNX_ID,
  MOBIPHYSIO_QUALITY_MODEL_CONFIG,
} from '../src/services/ai/mobiphysioModelConfig';
import {
  buildPoseSequenceTensorFromFrames,
  packPreNormalizedSequenceToTensor,
  PoseSequenceBuffer,
  validatePoseFrameForOnnx,
} from '../src/services/ai/poseSequenceBuffer';
import {
  OnnxRuntimeModuleLike,
  OnnxRuntimeTensorLike,
  RehabIQQualityOnnxService,
  validatePoseSequenceInput,
} from '../src/services/ai/rehabiqOnnxService';
import {
  LiveOnnxQualityState,
  usePoseTracking,
} from '../src/hooks/usePoseTracking';
import { LiveExerciseTrackingScreen } from '../src/screens/live-tracking/LiveExerciseTrackingScreen';
import {
  DetectedPersonCandidate,
  ExerciseWithAssignment,
  Joint17Name,
  Joint17Point,
  NormalizedPoseFrame,
} from '../src/types';

// Configure React 19 act() environment flag for headless rendering tests
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native-vision-camera', () => {
  const ReactLib = require('react');
  const MockCamera = (props: Record<string, unknown>) =>
    ReactLib.createElement('Camera', props, props.children);
  return {
    Camera: MockCamera,
    useCameraDevice: () => ({ id: 'mock-camera-id' }),
    useCameraFormat: () => null,
    useFrameProcessor: () => jest.fn(),
    useCameraPermission: () => ({ hasPermission: true }),
    VisionCameraProxy: { initFrameProcessorPlugin: jest.fn() },
  };
});

jest.mock('react-native-worklets-core', () => ({
  useRunOnJS: (fn: (...args: unknown[]) => unknown) => fn,
  Worklets: {
    createRunOnJS: (fn: (...args: unknown[]) => unknown) => fn,
    defaultContext: { runAsync: jest.fn() },
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('react-native', () => {
  const ReactLib = require('react');
  const createMockComponent = (name: string) => {
    const Comp = (props: Record<string, unknown>) =>
      ReactLib.createElement(name, props, props.children);
    Comp.displayName = name;
    return Comp;
  };
  return {
    View: createMockComponent('View'),
    Text: createMockComponent('Text'),
    TouchableOpacity: createMockComponent('TouchableOpacity'),
    Platform: { OS: 'android' },
    NativeModules: {},
    I18nManager: { isRTL: false, allowRTL: jest.fn() },
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
    StyleSheet: {
      create: (styles: Record<string, unknown>) => styles,
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
      absoluteFillObject: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    },
  };
});

jest.mock('react-native-svg', () => {
  const ReactLib = require('react');
  const createSvgMock = (name: string) => (props: Record<string, unknown>) =>
    ReactLib.createElement(name, props, props.children);
  return {
    __esModule: true,
    default: createSvgMock('Svg'),
    Svg: createSvgMock('Svg'),
    Circle: createSvgMock('Circle'),
    Line: createSvgMock('Line'),
    Rect: createSvgMock('Rect'),
    Text: createSvgMock('SvgText'),
  };
});

class MockOrtTensor implements OnnxRuntimeTensorLike {
  constructor(
    public type: string,
    public data: Float32Array | BigInt64Array,
    public dims: readonly number[],
  ) {}
}

function createMockOrt(options?: {
  predictedScore?: number;
  runImpl?: (
    feeds: Record<string, OnnxRuntimeTensorLike>,
  ) => Promise<Record<string, OnnxRuntimeTensorLike>>;
  createError?: Error;
}) {
  const releaseMock = jest.fn(async () => undefined);
  const runMock = jest.fn(
    options?.runImpl ??
      (async (_feeds: Record<string, OnnxRuntimeTensorLike>) => ({
        predicted_quality_score: new MockOrtTensor(
          'float32',
          new Float32Array([options?.predictedScore ?? 86.42]),
          [1],
        ),
      })),
  );

  const createMock = jest.fn(async (_path: string | Uint8Array, _opts?: { executionProviders?: string[] }) => {
    if (options?.createError) {
      throw options.createError;
    }
    return {
      inputNames: ['pose_sequence', 'exercise_id'],
      outputNames: ['predicted_quality_score'],
      run: runMock,
      release: releaseMock,
    };
  });

  const ortModule: OnnxRuntimeModuleLike = {
    InferenceSession: { create: createMock },
    Tensor: MockOrtTensor,
  };

  return { ortModule, createMock, runMock, releaseMock };
}

function createValidPoseFrame(
  frameIndex: number,
  options?: {
    personId?: string;
    timestampMs?: number;
    missingJoint?: Joint17Name;
    nonFiniteJoint?: Joint17Name;
    armLift?: number;
    zValue?: number;
  },
): NormalizedPoseFrame {
  const armLift = options?.armLift ?? 0;
  const zVal = options?.zValue ?? 0;

  const baseCoords: Record<Joint17Name, [number, number]> = {
    nose: [0.5, 0.16],
    left_eye: [0.52, 0.14],
    right_eye: [0.48, 0.14],
    left_ear: [0.54, 0.16],
    right_ear: [0.46, 0.16],
    left_shoulder: [0.58, 0.28],
    right_shoulder: [0.42, 0.28],
    left_elbow: [0.64 + armLift * 0.06, 0.42 - armLift * 0.12],
    right_elbow: [0.36, 0.42],
    left_wrist: [0.68 + armLift * 0.1, 0.54 - armLift * 0.24],
    right_wrist: [0.32, 0.54],
    left_hip: [0.55, 0.56],
    right_hip: [0.45, 0.56],
    left_knee: [0.55, 0.74],
    right_knee: [0.45, 0.74],
    left_ankle: [0.55, 0.90],
    right_ankle: [0.45, 0.90],
  };

  const joints = {} as Record<Joint17Name, Joint17Point>;
  const missingMask: boolean[] = [];

  MOBIPHYSIO_17_JOINT_ORDER.forEach((name, idx) => {
    const [bx, by] = baseCoords[name];
    const isMissing = options?.missingJoint === name;
    const x = options?.nonFiniteJoint === name ? Number.NaN : bx;
    joints[name] = {
      index: idx,
      name,
      x,
      y: by,
      z: zVal,
      confidence: isMissing ? 0.05 : 0.94,
      isMissing,
      isInterpolated: false,
    };
    missingMask.push(isMissing);
  });

  return {
    frameIndex,
    timestampMs: options?.timestampMs ?? frameIndex * 33,
    source: 'MediaPipe',
    personId: options?.personId ?? 'patient-1',
    joints,
    missingMask,
  };
}

function createValidCandidateFromFrame(frame: NormalizedPoseFrame): DetectedPersonCandidate {
  const namedJoints: Partial<Record<Joint17Name, { x: number; y: number; confidence: number }>> = {};
  const rawLandmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0,
    confidence: 0,
  }));

  MOBIPHYSIO_17_JOINT_ORDER.forEach((name, idx) => {
    const pt = frame.joints[name];
    namedJoints[name] = { x: pt.x, y: pt.y, confidence: pt.confidence };
    rawLandmarks[idx] = {
      x: pt.x,
      y: pt.y,
      z: pt.z ?? 0,
      visibility: pt.confidence,
      confidence: pt.confidence,
    };
  });

  return {
    personId: frame.personId,
    frameIndex: frame.frameIndex,
    boundingBox: { minX: 0.25, minY: 0.1, maxX: 0.75, maxY: 0.94 },
    centerX: 0.5,
    centerY: 0.52,
    namedJoints,
    rawLandmarks,
    source: 'MediaPipe',
  };
}

function makeExerciseWithAssignment(appExerciseId: number): ExerciseWithAssignment {
  const def = FIXED_12_EXERCISES.find(e => e.exercise_id === appExerciseId)!;
  return {
    ...def,
    isUnlocked: true,
    assignment: {
      assignment_id: `assign-${appExerciseId}`,
      patient_id: 'patient-test-1',
      exercise_id: appExerciseId,
      target_range: def.default_target_range,
      prescribed_sets: def.default_sets,
      prescribed_reps: def.default_reps,
      status: 'unlocked',
    },
  };
}

describe('RehabIQ MobiPhysio Quality Regressor ONNX Integration', () => {
  describe('1. Model Initialization & Lifecycle', () => {
    it('initializes ONNX Runtime CPU session once and reuses it across calls', async () => {
      const { ortModule, createMock, releaseMock } = createMockOrt();
      const service = new RehabIQQualityOnnxService({
        ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });

      expect(service.isInitialized()).toBe(false);

      const firstInit = await service.initialize();
      expect(firstInit.success).toBe(true);
      expect(firstInit.alreadyInitialized).toBe(false);
      expect(service.isInitialized()).toBe(true);
      expect(createMock).toHaveBeenCalledTimes(1);
      expect(createMock).toHaveBeenCalledWith(
        'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
        { executionProviders: ['cpu'] },
      );

      // Re-calling initialize reuses the active session without recreating it
      const secondInit = await service.initialize();
      expect(secondInit.success).toBe(true);
      expect(secondInit.alreadyInitialized).toBe(true);
      expect(createMock).toHaveBeenCalledTimes(1);

      await service.dispose();
      expect(releaseMock).toHaveBeenCalledTimes(1);
      expect(service.isInitialized()).toBe(false);
    });

    it('coalesces concurrent initialize() calls into a single session creation', async () => {
      const { ortModule, createMock } = createMockOrt();
      const service = new RehabIQQualityOnnxService({
        ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });

      const [r1, r2, r3] = await Promise.all([
        service.initialize(),
        service.initialize(),
        service.initialize(),
      ]);

      expect(r1.success).toBe(true);
      expect(r2.success).toBe(true);
      expect(r3.success).toBe(true);
      expect(createMock).toHaveBeenCalledTimes(1);
      await service.dispose();
    });
  });

  describe('2. Bundled Model Asset & Metadata Integrity', () => {
    const assetLocations = [
      'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      'model/Mobiphysio_Final_ONNX_Deployment/rehabiq_mobiphysio_quality_v1.onnx',
      'src/assets/models/rehabiq_mobiphysio_quality_v1.onnx',
      'android/app/src/main/assets/models/rehabiq_mobiphysio_quality_v1.onnx',
      'ios/RehabIQ/Models/rehabiq_mobiphysio_quality_v1.onnx',
    ];

    assetLocations.forEach(loc => {
      it(`verifies exact byte size and SHA-256 for ${loc}`, () => {
        expect(fs.existsSync(loc)).toBe(true);
        const stat = fs.statSync(loc);
        expect(stat.size).toBe(MOBIPHYSIO_QUALITY_MODEL_CONFIG.EXPECTED_SIZE_BYTES);
        const hash = crypto
          .createHash('sha256')
          .update(fs.readFileSync(loc))
          .digest('hex');
        expect(hash).toBe(MOBIPHYSIO_QUALITY_MODEL_CONFIG.EXPECTED_SHA256);
      });
    });

    it('verifies model_metadata.json and onnx_parity_report.json align with runtime config', () => {
      const metadata = JSON.parse(
        fs.readFileSync('model/onnx/model_metadata.json', 'utf8'),
      );
      const parity = JSON.parse(
        fs.readFileSync('model/onnx/onnx_parity_report.json', 'utf8'),
      );

      expect(metadata.input.name).toBe(MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_POSE_NAME);
      expect(metadata.input.dtype).toBe('float32');
      expect(metadata.input.shape).toEqual(['batch_size', 144, 17, 4]);
      expect(metadata.input.channels).toEqual(['x', 'y', 'z', 'confidence']);
      expect(metadata.input.second_input.name).toBe(
        MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_EXERCISE_ID_NAME,
      );
      expect(metadata.input.second_input.dtype).toBe('int64');
      expect(metadata.output.name).toBe(MOBIPHYSIO_QUALITY_MODEL_CONFIG.OUTPUT_SCORE_NAME);
      expect(metadata.output.output_clamping).toBe(false);
      expect(metadata.preprocessing.featurewise_normalization).toBe(false);

      expect(parity.onnx_parity.passed).toBe(true);
      expect(parity.onnx_parity.all_predictions_finite).toBe(true);
      expect(parity.onnx_parity.max_absolute_difference).toBeLessThan(1e-5);
    });
  });

  describe('3. Exact Five-Exercise ID Mapping & 7 Unsupported Exercises', () => {
    it('maps the exact 5 MobiPhysio exercises to ONNX IDs 0..4', () => {
      expect(MOBIPHYSIO_EXERCISES_BY_ONNX_ID[0]).toMatchObject({
        onnxExerciseId: 0,
        exerciseKey: 'Hip_Flexion',
        appExerciseId: 5,
      });
      expect(MOBIPHYSIO_EXERCISES_BY_ONNX_ID[1]).toMatchObject({
        onnxExerciseId: 1,
        exerciseKey: 'Lumbar_Flexion',
        appExerciseId: 10,
      });
      expect(MOBIPHYSIO_EXERCISES_BY_ONNX_ID[2]).toMatchObject({
        onnxExerciseId: 2,
        exerciseKey: 'Shoulder_Abduction',
        appExerciseId: 1,
      });
      expect(MOBIPHYSIO_EXERCISES_BY_ONNX_ID[3]).toMatchObject({
        onnxExerciseId: 3,
        exerciseKey: 'Shoulder_Circumduction',
        appExerciseId: 3,
      });
      expect(MOBIPHYSIO_EXERCISES_BY_ONNX_ID[4]).toMatchObject({
        onnxExerciseId: 4,
        exerciseKey: 'Shoulder_External_Rotation',
        appExerciseId: 2,
      });

      expect(getMobiPhysioOnnxIdFromAppId(5)).toBe(0);
      expect(getMobiPhysioOnnxIdFromAppId(10)).toBe(1);
      expect(getMobiPhysioOnnxIdFromAppId(1)).toBe(2);
      expect(getMobiPhysioOnnxIdFromAppId(3)).toBe(3);
      expect(getMobiPhysioOnnxIdFromAppId(2)).toBe(4);
    });

    it('rejects all 7 unsupported RehabIQ exercises (including App ID 4 Arm Raising) without invoking ONNX', async () => {
      const unsupportedAppIds = [4, 6, 7, 8, 9, 11, 12];
      const { ortModule, runMock } = createMockOrt();
      const service = new RehabIQQualityOnnxService({
        ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });
      await service.initialize();

      const validPose = new Float32Array(144 * 17 * 4).fill(0.25);

      for (const appId of unsupportedAppIds) {
        expect(isExerciseSupportedByQualityModel(appId)).toBe(false);
        expect(getMobiPhysioExerciseByAppId(appId)).toBeNull();
        expect(getMobiPhysioOnnxIdFromAppId(appId)).toBeNull();

        const res = await service.predictForAppExercise({
          poseSequence: validPose,
          dims: [1, 144, 17, 4],
          appExerciseId: appId,
        });
        expect(res.success).toBe(false);
        expect(res.errorCode).toBe('UNSUPPORTED_EXERCISE');
        expect(res.predictedQualityScore).toBeNull();
        expect(res.exerciseKey).toBe('unsupported');
      }

      expect(runMock).not.toHaveBeenCalled();
      await service.dispose();
    });
  });

  describe('4 & 5. Input Shape Validation & Invalid Input Rejection', () => {
    it('accepts exact [1, 144, 17, 4] float32 input and rejects mismatched shapes or non-finite values', async () => {
      const valid = new Float32Array(144 * 17 * 4).fill(0.1);
      expect(validatePoseSequenceInput(valid, [1, 144, 17, 4]).valid).toBe(true);

      // Flattened [1, 144, 68] must be rejected (model expects [1, 144, 17, 4])
      expect(validatePoseSequenceInput(valid, [1, 144, 68]).code).toBe(
        'INVALID_INPUT_SHAPE',
      );
      // Single frame [1, 1, 17, 4] rejected
      expect(
        validatePoseSequenceInput(new Float32Array(17 * 4), [1, 1, 17, 4]).code,
      ).toBe('INVALID_INPUT_SHAPE');
      // Wrong typed array rejected
      expect(validatePoseSequenceInput(new Array(9792).fill(0), [1, 144, 17, 4]).code).toBe(
        'INVALID_INPUT_DATA',
      );

      // Non-finite NaN / Infinity rejected
      const nanBuf = new Float32Array(144 * 17 * 4).fill(0.1);
      nanBuf[500] = Number.NaN;
      expect(validatePoseSequenceInput(nanBuf, [1, 144, 17, 4]).code).toBe(
        'INVALID_INPUT_DATA',
      );

      const infBuf = new Float32Array(144 * 17 * 4).fill(0.1);
      infBuf[10] = Number.POSITIVE_INFINITY;
      expect(validatePoseSequenceInput(infBuf, [1, 144, 17, 4]).code).toBe(
        'INVALID_INPUT_DATA',
      );

      // Invalid ONNX exercise IDs rejected before calling runtime
      const { ortModule, runMock } = createMockOrt();
      const service = new RehabIQQualityOnnxService({
        ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });
      await service.initialize();

      for (const badId of [-1, 5, 1.5, Number.NaN]) {
        expect(getMobiPhysioExerciseByOnnxId(badId)).toBeNull();
        const res = await service.predictQualityScore({
          poseSequence: valid,
          dims: [1, 144, 17, 4],
          onnxExerciseId: badId,
        });
        expect(res.success).toBe(false);
        expect(res.errorCode).toBe('INVALID_EXERCISE_ID');
      }
      expect(runMock).not.toHaveBeenCalled();
      await service.dispose();
    });
  });

  describe('6, 7 & 8. Rolling 144-Frame Buffer, Missing Landmarks & Session Resets', () => {
    it('requires exactly 144 valid frames before ready and rolls smoothly on subsequent frames', () => {
      const buffer = new PoseSequenceBuffer();

      for (let i = 0; i < 143; i++) {
        const res = buffer.push(createValidPoseFrame(i), 1); // App ID 1 = Shoulder Abduction
        expect(res.accepted).toBe(true);
        expect(res.bufferedFrames).toBe(i + 1);
        expect(res.isReady).toBe(false);
        expect(buffer.buildTensor()).toBeNull();
      }

      const res144 = buffer.push(createValidPoseFrame(143), 1);
      expect(res144.accepted).toBe(true);
      expect(res144.bufferedFrames).toBe(144);
      expect(res144.isReady).toBe(true);

      const built = buffer.buildTensor();
      expect(built).not.toBeNull();
      expect(built!.dims).toEqual([1, 144, 17, 4]);
      expect(built!.data.length).toBe(9792);
      expect(built!.onnxExerciseId).toBe(2); // Shoulder Abduction -> ONNX ID 2

      // Verify mid-hip centering (mid-hip == (0,0,0)), torso scaling (~1.0), and unaltered confidence (0.94)
      const lhOffset = 11 * 4;
      const rhOffset = 12 * 4;
      expect((built!.data[lhOffset] + built!.data[rhOffset]) / 2).toBeCloseTo(0, 5);
      expect((built!.data[lhOffset + 1] + built!.data[rhOffset + 1]) / 2).toBeCloseTo(0, 5);
      expect(built!.data[lhOffset + 3]).toBeCloseTo(0.94, 5); // Confidence strictly unaltered

      // Frame 145 maintains exact length 144
      const res145 = buffer.push(createValidPoseFrame(144), 1);
      expect(res145.bufferedFrames).toBe(144);
      expect(res145.isReady).toBe(true);
    });

    it('explicitly rejects missing landmarks without filling arbitrary values and clears stale history', () => {
      const buffer = new PoseSequenceBuffer({ maxConsecutiveInvalidFrames: 3 });

      buffer.push(createValidPoseFrame(0), 1);
      buffer.push(createValidPoseFrame(1), 1);
      expect(buffer.length).toBe(2);

      const missingFrame = createValidPoseFrame(2, { missingJoint: 'left_wrist' });
      expect(validatePoseFrameForOnnx(missingFrame).valid).toBe(false);

      const r1 = buffer.push(missingFrame, 1);
      expect(r1.accepted).toBe(false);
      expect(r1.rejectionReason).toBe('missing_landmarks');
      expect(r1.missingJoints).toContain('left_wrist');
      expect(buffer.length).toBe(2); // Not fabricated or pushed

      // 3rd consecutive invalid frame clears stale buffer
      buffer.push(missingFrame, 1);
      const r3 = buffer.push(missingFrame, 1);
      expect(r3.didReset).toBe(true);
      expect(r3.resetReason).toBe('consecutive_invalid_exceeded');
      expect(buffer.length).toBe(0);
    });

    it('resets buffer on exercise switch, person switch, timestamp gap, and tracking loss', () => {
      const buffer = new PoseSequenceBuffer({ maxFrameGapMs: 500 });

      for (let i = 0; i < 10; i++) {
        buffer.push(createValidPoseFrame(i, { personId: 'patient-A', timestampMs: i * 33 }), 1);
      }
      expect(buffer.length).toBe(10);

      // Switch exercise (Shoulder Abduction -> Hip Flexion): buffer resets, never mixes exercises
      const exSwitch = buffer.push(
        createValidPoseFrame(10, { personId: 'patient-A', timestampMs: 330 }),
        5,
      );
      expect(exSwitch.didReset).toBe(true);
      expect(exSwitch.resetReason).toBe('exercise_changed');
      expect(buffer.length).toBe(1);

      // Switch person: buffer resets, never mixes two people
      const personSwitch = buffer.push(
        createValidPoseFrame(11, { personId: 'patient-B', timestampMs: 363 }),
        5,
      );
      expect(personSwitch.didReset).toBe(true);
      expect(personSwitch.resetReason).toBe('person_changed');
      expect(buffer.length).toBe(1);

      // Large time gap (> 500 ms): clears stale frames
      const gapReset = buffer.push(
        createValidPoseFrame(12, { personId: 'patient-B', timestampMs: 2000 }),
        5,
      );
      expect(gapReset.didReset).toBe(true);
      expect(gapReset.resetReason).toBe('frame_gap_exceeded');
      expect(buffer.length).toBe(1);

      // Tracking lost (user leaves camera frame)
      buffer.markTrackingLost();
      expect(buffer.length).toBe(0);
    });

    it('packs pre-normalized MobiPhysio sequences with zero extra transformation', () => {
      const preNormFrames = Array.from({ length: 144 }, (_, t) =>
        createValidPoseFrame(t, { zValue: -0.18 }),
      );
      const built = buildPoseSequenceTensorFromFrames(preNormFrames, 5, {
        coordinateSpace: 'mobiphysio_normalized_v3',
      });
      expect(built.dims).toEqual([1, 144, 17, 4]);
      expect(built.onnxExerciseId).toBe(0); // Hip Flexion
      expect(built.hasNonZeroDepthZ).toBe(true);
      expect(built.appliedTorsoScale).toBe(1.0);
      // Joint 0 (nose) exact copy of x, y, z, confidence
      expect(built.data[0]).toBeCloseTo(0.5, 6);
      expect(built.data[1]).toBeCloseTo(0.16, 6);
      expect(built.data[2]).toBeCloseTo(-0.18, 6);
      expect(built.data[3]).toBeCloseTo(0.94, 6);

      const packed = packPreNormalizedSequenceToTensor(built.data);
      expect(packed.dims).toEqual([1, 144, 17, 4]);
      expect(packed.data[2]).toBeCloseTo(-0.18, 6);
    });
  });

  describe('9, 10 & 12. Output Validation, Error Handling & Non-Overlapping Inference', () => {
    it('passes exact float32 [1, 144, 17, 4] and int64 [1] tensors and preserves raw un-clamped score', async () => {
      const { ortModule, runMock } = createMockOrt({ predictedScore: 101.75 });
      const service = new RehabIQQualityOnnxService({
        ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });
      await service.initialize();

      const pose = new Float32Array(144 * 17 * 4).fill(0.12);
      const res = await service.predictForAppExercise({
        poseSequence: pose,
        dims: [1, 144, 17, 4],
        appExerciseId: 2, // Shoulder External Rotation -> ONNX ID 4
      });

      expect(res.success).toBe(true);
      expect(res.onnxExerciseId).toBe(4);
      expect(res.exerciseKey).toBe('Shoulder_External_Rotation');
      // Raw score MUST NOT be clamped to 100
      expect(res.predictedQualityScore).toBeCloseTo(101.75, 4);

      expect(runMock).toHaveBeenCalledTimes(1);
      const feeds = runMock.mock.calls[0][0];
      expect(feeds.pose_sequence.type).toBe('float32');
      expect(feeds.pose_sequence.dims).toEqual([1, 144, 17, 4]);
      expect(feeds.exercise_id.type).toBe('int64');
      expect(feeds.exercise_id.dims).toEqual([1]);
      expect(Array.from(feeds.exercise_id.data as BigInt64Array)).toEqual([4n]);

      await service.dispose();
    });

    it('rejects non-finite model output and handles initialization/runtime failures cleanly', async () => {
      // 1) Initialization failure
      const failingInitOrt = createMockOrt({
        createError: new Error('Corrupt model file'),
      });
      const failService = new RehabIQQualityOnnxService({
        ortModule: failingInitOrt.ortModule,
        resolveModelPath: () => 'broken.onnx',
      });
      const initRes = await failService.initialize();
      expect(initRes.success).toBe(false);
      expect(initRes.errorMessage).toContain('Corrupt model file');

      // 2) Non-finite output tensor
      const nanOutputOrt = createMockOrt({ predictedScore: Number.NaN });
      const nanService = new RehabIQQualityOnnxService({
        ortModule: nanOutputOrt.ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });
      await nanService.initialize();
      const pose = new Float32Array(144 * 17 * 4).fill(0.1);
      const nanRes = await nanService.predictQualityScore({
        poseSequence: pose,
        onnxExerciseId: 0,
      });
      expect(nanRes.success).toBe(false);
      expect(nanRes.errorCode).toBe('INVALID_OUTPUT');
      expect(nanRes.predictedQualityScore).toBeNull();
      await nanService.dispose();

      // 3) Runtime exception during session.run()
      const errOrt = createMockOrt({
        runImpl: async () => {
          throw new Error('ORT runtime execution error');
        },
      });
      const errService = new RehabIQQualityOnnxService({
        ortModule: errOrt.ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });
      await errService.initialize();
      const errRes = await errService.predictQualityScore({
        poseSequence: pose,
        onnxExerciseId: 1,
      });
      expect(errRes.success).toBe(false);
      expect(errRes.errorCode).toBe('RUNTIME_ERROR');
      expect(errRes.errorMessage).toContain('ORT runtime execution error');
      expect(errService.isInferenceBusy()).toBe(false);
      await errService.dispose();
    });

    it('prevents overlapping concurrent inference requests', async () => {
      let resolveFirstRun!: (val: Record<string, OnnxRuntimeTensorLike>) => void;
      const firstRunPromise = new Promise<Record<string, OnnxRuntimeTensorLike>>(
        resolve => {
          resolveFirstRun = resolve;
        },
      );

      let callCount = 0;
      const { ortModule, runMock } = createMockOrt({
        runImpl: async () => {
          callCount += 1;
          if (callCount === 1) {
            return firstRunPromise;
          }
          return {
            predicted_quality_score: new MockOrtTensor(
              'float32',
              new Float32Array([91.25]),
              [1],
            ),
          };
        },
      });

      const service = new RehabIQQualityOnnxService({
        ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });
      await service.initialize();

      const pose = new Float32Array(144 * 17 * 4).fill(0.2);

      // Start first request (stays pending)
      const p1 = service.predictQualityScore({ poseSequence: pose, onnxExerciseId: 2 });
      expect(service.isInferenceBusy()).toBe(true);

      // Overlapping second request MUST be rejected immediately without invoking session.run
      const res2 = await service.predictQualityScore({
        poseSequence: pose,
        onnxExerciseId: 2,
      });
      expect(res2.success).toBe(false);
      expect(res2.errorCode).toBe('INFERENCE_IN_PROGRESS');
      expect(runMock).toHaveBeenCalledTimes(1);

      // Finish first request
      resolveFirstRun({
        predicted_quality_score: new MockOrtTensor(
          'float32',
          new Float32Array([84.5]),
          [1],
        ),
      });
      const res1 = await p1;
      expect(res1.success).toBe(true);
      expect(res1.predictedQualityScore).toBeCloseTo(84.5, 4);
      expect(service.isInferenceBusy()).toBe(false);

      // Subsequent non-overlapping request succeeds
      const res3 = await service.predictQualityScore({
        poseSequence: pose,
        onnxExerciseId: 2,
      });
      expect(res3.success).toBe(true);
      expect(res3.predictedQualityScore).toBeCloseTo(91.25, 4);
      expect(runMock).toHaveBeenCalledTimes(2);
      await service.dispose();
    });
  });

  describe('13. Live Hook & Screen Integration (Cadence, Last Score Persistence, Unsupported State)', () => {
    it('buffers 144 frames in usePoseTracking, runs ONNX at cadence, and keeps last score visible', async () => {
      const { ortModule, runMock } = createMockOrt({ predictedScore: 88.35 });
      const mockService = new RehabIQQualityOnnxService({
        ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });

      const shoulderAbduction = makeExerciseWithAssignment(1); // App ID 1 -> ONNX ID 2
      let latestHook!: ReturnType<typeof usePoseTracking>;

      const Harness: React.FC = () => {
        latestHook = usePoseTracking({
          exercise: shoulderAbduction,
          poseSource: 'MediaPipe',
          language: 'en',
          sessionId: 'sess-onnx-live-1',
          onnxService: mockService,
          onnxInferenceIntervalMs: 1000,
        });
        return null;
      };

      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(<Harness />);
      });

      expect(mockService.isInitialized()).toBe(true);
      expect(latestHook.onnxQualityState.isSupportedExercise).toBe(true);
      expect(latestHook.onnxQualityState.onnxExerciseId).toBe(2);
      expect(latestHook.onnxQualityState.status).toBe('buffering');

      // Feed 144 valid frames
      await act(async () => {
        for (let i = 0; i < 144; i++) {
          const frame = createValidPoseFrame(i, { timestampMs: 1000 + i * 33 });
          const candidate = createValidCandidateFromFrame(frame);
          await latestHook.ingestCameraPoseCandidates([candidate], 0.8, 0.85, frame.timestampMs);
        }
      });

      expect(runMock).toHaveBeenCalledTimes(1);
      expect(latestHook.onnxQualityState.status).toBe('ready');
      expect(latestHook.onnxQualityState.rawPredictedScore).toBeCloseTo(88.35, 2);

      // Feed another frame within 1000ms cadence -> should NOT trigger redundant inference
      await act(async () => {
        const frame = createValidPoseFrame(144, { timestampMs: 1000 + 144 * 33 });
        await latestHook.ingestCameraPoseCandidates(
          [createValidCandidateFromFrame(frame)],
          0.8,
          0.85,
          frame.timestampMs,
        );
      });
      expect(runMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        renderer.unmount();
      });
      await mockService.dispose();
    });

    it('renders unsupported model state cleanly on LiveExerciseTrackingScreen for non-MobiPhysio / non-REHAB24-6 exercise (Seated Knee Flexion/Extension)', async () => {
      const seatedKnee = makeExerciseWithAssignment(8); // App ID 8 = Seated Knee (rule-based only)
      let renderer!: TestRenderer.ReactTestRenderer;

      await act(async () => {
        renderer = TestRenderer.create(
          <AppProvider initialLanguage="en">
            <LiveExerciseTrackingScreen
              exercise={seatedKnee}
              onCompleteSession={jest.fn()}
            />
          </AppProvider>,
        );
      });

      const treeText = JSON.stringify(renderer.toJSON());
      expect(treeText).toContain('Rule-based tracking (5-exercise AI model N/A)');
      // Must never display invented clinical/quality labels
      expect(treeText).not.toContain('Excellent');
      expect(treeText).not.toContain('Poor');

      await act(async () => {
        renderer.unmount();
      });
    });
  });

  describe('14. Fixed-Sequence & 5-Exercise Reference Parity Verification', () => {
    it('verifies fixed reference predictions for all 5 real MobiPhysio test fixtures with zero extra normalization', async () => {
      const realFixtures = require('../src/assets/models/Five_Exercise_Real_Test_Fixtures.json');
      const refBundle = require('../src/assets/models/MobiPhysio_Quality_Reference_Fixtures.json');

      expect(refBundle.model_sha256).toBe(MOBIPHYSIO_QUALITY_MODEL_CONFIG.EXPECTED_SHA256);

      const expectedByExercise: Array<{
        key:
          | 'Hip_Flexion'
          | 'Lumbar_Flexion'
          | 'Shoulder_Abduction'
          | 'Shoulder_Circumduction'
          | 'Shoulder_External_Rotation';
        onnxId: 0 | 1 | 2 | 3 | 4;
        appId: number;
        expectedScore: number;
      }> = [
        { key: 'Hip_Flexion', onnxId: 0, appId: 5, expectedScore: 86.87833404541016 },
        { key: 'Lumbar_Flexion', onnxId: 1, appId: 10, expectedScore: 95.49700164794922 },
        { key: 'Shoulder_Abduction', onnxId: 2, appId: 1, expectedScore: 84.50749206542969 },
        { key: 'Shoulder_Circumduction', onnxId: 3, appId: 3, expectedScore: 85.49315643310547 },
        {
          key: 'Shoulder_External_Rotation',
          onnxId: 4,
          appId: 2,
          expectedScore: 80.87701416015625,
        },
      ];

      // Verify exact tensor packing (no Z-score, no clamping, exact [1, 144, 17, 4] shape)
      const scoreById: Record<number, number> = {};
      expectedByExercise.forEach(item => {
        scoreById[item.onnxId] = item.expectedScore;
        expect(refBundle.reference_predictions[item.key].predicted_quality_score).toBeCloseTo(
          item.expectedScore,
          5,
        );
      });

      const { ortModule, runMock } = createMockOrt({
        runImpl: async feeds => {
          const exId = Number((feeds.exercise_id.data as BigInt64Array)[0]);
          expect(feeds.pose_sequence.dims).toEqual([1, 144, 17, 4]);
          expect(feeds.pose_sequence.type).toBe('float32');
          expect(feeds.exercise_id.dims).toEqual([1]);
          expect(feeds.exercise_id.type).toBe('int64');
          return {
            predicted_quality_score: new MockOrtTensor(
              'float32',
              new Float32Array([scoreById[exId]]),
              [1],
            ),
          };
        },
      });

      const service = new RehabIQQualityOnnxService({
        ortModule,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });
      await service.initialize();

      for (const item of expectedByExercise) {
        const fx = realFixtures[item.key];
        const rawFlat = new Float32Array(144 * 17 * 4);
        let idx = 0;
        for (let t = 0; t < 144; t++) {
          for (let k = 0; k < 68; k++) {
            rawFlat[idx++] = fx.input[t][k];
          }
        }
        const packed = packPreNormalizedSequenceToTensor(rawFlat);
        // Ensure zero mutation of input tensor values
        expect(packed.data[0]).toBe(rawFlat[0]);
        expect(packed.data[9791]).toBe(rawFlat[9791]);

        const res = await service.predictForAppExercise({
          poseSequence: packed.data,
          dims: packed.dims,
          appExerciseId: item.appId,
        });

        expect(res.success).toBe(true);
        expect(res.onnxExerciseId).toBe(item.onnxId);
        expect(res.predictedQualityScore).toBeCloseTo(item.expectedScore, 5);
        expect(Number.isFinite(res.predictedQualityScore!)).toBe(true);
      }

      expect(runMock).toHaveBeenCalledTimes(5);
      await service.dispose();
    });
  });
});
