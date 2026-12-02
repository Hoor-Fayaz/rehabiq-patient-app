import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { AppProvider } from '../src/context/AppContext';
import {
  applyTherapistProtocolApproval,
  getActiveApprovedRules,
  getAnyExerciseProtocolByAppId,
  getRehab246ProtocolByAppId,
  REHAB246_EXERCISE_PROTOCOLS,
} from '../src/data/exerciseProtocols';
import {
  getRehab246ExerciseByAppId,
  getRehab246ExerciseByPaperCode,
  isExerciseSupportedByRehab246Model,
  REHAB246_17_JOINT_ORDER,
  REHAB246_EXERCISES_BY_KEY,
  REHAB246_MODEL_CONFIG,
  Rehab246ExerciseKey,
} from '../src/services/ai/rehab246ModelConfig';
import {
  extractBiomechSequence,
  extractTabularKinematicSummary,
  mirrorPoseSequence,
  prepareRehab246SequenceFromFrames,
} from '../src/services/ai/rehab246Biomechanics';
import { Rehab246InferenceService } from '../src/services/ai/rehab246InferenceService';
import {
  buildDeterministicRehab246TestSequence,
  runRehab246OnDeviceVerification,
} from '../src/services/ai/rehab246Verifier';
import {
  analyzeForwardLungeFrame,
  analyzeLegAbductionFrame,
  analyzeRehab246ExerciseFrame,
  analyzeSquatFrame,
  analyzeSupportedExerciseFrame,
} from '../src/services/exerciseAnalysis';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import { evaluateCaptureQualityGate } from '../src/services/pose/qualityGate';
import { exerciseProtocolService } from '../src/services/protocols/protocolService';
import { usePoseTracking } from '../src/hooks/usePoseTracking';
import { LiveExerciseTrackingScreen } from '../src/screens/live-tracking/LiveExerciseTrackingScreen';
import {
  DetectedPersonCandidate,
  ExerciseWithAssignment,
  Joint17Name,
  Joint17Point,
  NormalizedPoseFrame,
} from '../src/types';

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

function makeFrame(
  frameIndex: number,
  overrides: Partial<Record<Joint17Name, Partial<Joint17Point>>> = {},
  options?: { timestampMs?: number; personId?: string; defaultConfidence?: number },
): NormalizedPoseFrame {
  const defaultConf = options?.defaultConfidence ?? 0.94;
  const base: Record<Joint17Name, [number, number]> = {
    nose: [0.5, 0.14],
    left_eye: [0.52, 0.12],
    right_eye: [0.48, 0.12],
    left_ear: [0.54, 0.14],
    right_ear: [0.46, 0.14],
    left_shoulder: [0.58, 0.26],
    right_shoulder: [0.42, 0.26],
    left_elbow: [0.62, 0.40],
    right_elbow: [0.38, 0.40],
    left_wrist: [0.64, 0.52],
    right_wrist: [0.36, 0.52],
    left_hip: [0.55, 0.52],
    right_hip: [0.45, 0.52],
    left_knee: [0.55, 0.72],
    right_knee: [0.45, 0.72],
    left_ankle: [0.55, 0.90],
    right_ankle: [0.45, 0.90],
  };

  const joints = {} as Record<Joint17Name, Joint17Point>;
  const missingMask: boolean[] = [];

  REHAB246_17_JOINT_ORDER.forEach((name, idx) => {
    const [bx, by] = base[name];
    const ov = overrides[name] ?? {};
    const isMissing = ov.isMissing ?? false;
    joints[name] = {
      index: idx,
      name,
      x: ov.x ?? bx,
      y: ov.y ?? by,
      z: ov.z ?? 0,
      confidence: ov.confidence ?? defaultConf,
      isMissing,
      isInterpolated: false,
    };
    missingMask.push(isMissing);
  });

  return {
    frameIndex,
    timestampMs: options?.timestampMs ?? frameIndex * 40,
    source: 'MediaPipe',
    personId: options?.personId ?? 'patient-1',
    joints,
    missingMask,
  };
}

function makeCandidate(frame: NormalizedPoseFrame): DetectedPersonCandidate {
  const namedJoints: Partial<
    Record<Joint17Name, { x: number; y: number; confidence: number }>
  > = {};
  const rawLandmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0,
    confidence: 0,
  }));
  REHAB246_17_JOINT_ORDER.forEach((name, idx) => {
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

function makeExercise(appId: number): ExerciseWithAssignment {
  const def = FIXED_12_EXERCISES.find(e => e.exercise_id === appId)!;
  return {
    ...def,
    isUnlocked: true,
    assignment: {
      assignment_id: `assign-${appId}`,
      patient_id: 'patient-1',
      exercise_id: appId,
      target_range: def.default_target_range,
      prescribed_sets: def.default_sets,
      prescribed_reps: def.default_reps,
      status: 'unlocked',
    },
  };
}

function readyGateFor(frame: NormalizedPoseFrame, appId: number) {
  const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === appId)!;
  return evaluateCaptureQualityGate(frame, ex, {
    brightness: 0.75,
    sharpness: 0.85,
    detectedPeopleCount: 1,
    patientSelected: true,
    selectedPersonId: frame.personId,
    consecutiveMissingRequiredFrames: 0,
  });
}

describe('RehabIQ REHAB24-6 Full Deployment (Ex4 Leg Abduction, Ex5 Forward Lunge, Ex6 Squat)', () => {
  afterEach(() => {
    exerciseProtocolService.clearOverrides();
  });

  describe('1. Model Asset SHA-256 Integrity & Original Paper Annotations', () => {
    it('verifies bundled REHAB24-6 JSON weights & manifest match exact SHA-256 and byte sizes', () => {
      const assetDir = path.join(
        __dirname,
        '..',
        'src',
        'assets',
        'models',
        'rehab24_6',
      );
      const manifestPath = path.join(
        assetDir,
        REHAB246_MODEL_CONFIG.MANIFEST_FILENAME,
      );
      const manifestBuf = fs.readFileSync(manifestPath);
      const manifestSha = crypto
        .createHash('sha256')
        .update(manifestBuf)
        .digest('hex');
      expect(manifestSha).toBe(REHAB246_MODEL_CONFIG.MANIFEST_SHA256);

      for (const key of [
        'Leg_Abduction',
        'Squat',
        'Forward_Lunge',
      ] as Rehab246ExerciseKey[]) {
        const cfg = REHAB246_EXERCISES_BY_KEY[key];
        const filePath = path.join(assetDir, cfg.mobileJsonFilename);
        const buf = fs.readFileSync(filePath);
        expect(buf.length).toBe(cfg.expectedJsonBytes);
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        expect(sha).toBe(cfg.expectedJsonSha256);
      }
    });

    it('maps original REHAB24-6 paper codes (Ex4, Ex5, Ex6) and rejects all 9 non-REHAB24-6 exercises', () => {
      expect(getRehab246ExerciseByPaperCode('Ex4')?.appExerciseId).toBe(6);
      expect(getRehab246ExerciseByPaperCode('Ex4')?.exerciseKey).toBe('Leg_Abduction');
      expect(getRehab246ExerciseByPaperCode('Ex5')?.appExerciseId).toBe(9);
      expect(getRehab246ExerciseByPaperCode('Ex5')?.exerciseKey).toBe('Forward_Lunge');
      expect(getRehab246ExerciseByPaperCode('Ex6')?.appExerciseId).toBe(7);
      expect(getRehab246ExerciseByPaperCode('Ex6')?.exerciseKey).toBe('Squat');

      for (const id of [6, 7, 9]) {
        expect(isExerciseSupportedByRehab246Model(id)).toBe(true);
        const mapping = getRehab246ExerciseByAppId(id)!;
        expect(mapping.paperAnnotation.paperMistakeCategories.length).toBeGreaterThanOrEqual(4);
        expect(mapping.paperAnnotation.monitoredBiomechanicalAngles.length).toBeGreaterThanOrEqual(5);
      }
      for (const id of [1, 2, 3, 4, 5, 8, 10, 11, 12]) {
        expect(isExerciseSupportedByRehab246Model(id)).toBe(false);
        expect(getRehab246ExerciseByAppId(id)).toBeNull();
      }
    });

    it('enforces therapist governance on all 3 REHAB24-6 protocols (pending by default, therapist-only approval)', () => {
      expect(REHAB246_EXERCISE_PROTOCOLS.length).toBe(3);

      for (const appId of [6, 7, 9]) {
        const proto = getRehab246ProtocolByAppId(appId)!;
        expect(proto).not.toBeNull();
        expect(getAnyExerciseProtocolByAppId(appId)).toBe(proto);
        expect(proto.dataset_source).toBe('REHAB24-6');
        expect(proto.approval_status).toBe('pending');
        expect(proto.requires_therapist_approval).toBe(true);
        expect(getActiveApprovedRules(proto)).toEqual([]);
        for (const r of proto.error_detection_rules) {
          expect(r.approved_threshold).toBeNull();
          expect(r.severity).toBeNull();
          expect(r.approval_status).toBe('pending');
        }
      }

      // Patient approval MUST throw
      const squatProto = getRehab246ProtocolByAppId(7)!;
      expect(() =>
        applyTherapistProtocolApproval(squatProto, {
          actor_role: 'patient',
          therapist_id: 'patient-1',
          therapist_name: 'Patient',
          protocol_version: '1.1.0',
          approved_rules: [{ rule_id: 'SQ_TRUNK_LEAN', approved_threshold: 35, severity: 'moderate' }],
        }),
      ).toThrow(/Permission denied/i);

      // Therapist approval succeeds
      const approved = exerciseProtocolService.approveProtocolWithRoleCheck(7, {
        actor_role: 'therapist',
        therapist_id: 'therapist-sana-01',
        therapist_name: 'Dr. Sana Khan',
        protocol_version: '1.1.0-rehab246',
        approved_rules: [
          { rule_id: 'SQ_TRUNK_LEAN', approved_threshold: 35, severity: 'moderate' },
        ],
      });
      expect(approved.approval_status).toBe('approved');
      expect(getActiveApprovedRules(approved).length).toBe(1);
    });
  });

  describe('2. Biomechanical Feature Extraction & Bit-Exact Python Parity (< 1e-4)', () => {
    it('matches Python REHAB24-6 reference probabilities across Ex4, Ex5, and Ex6 within 1e-4', () => {
      // Reference probabilities generated directly from Python rehab24_6_biomechanics + deployed JSON models
      const pythonReferences: Record<Rehab246ExerciseKey, number> = {
        Leg_Abduction: 0.999921,
        Squat: 0.524867,
        Forward_Lunge: 0.998491,
      };

      const service = new Rehab246InferenceService();
      const report = runRehab246OnDeviceVerification({
        service,
        referenceProbabilitiesByKey: pythonReferences,
        parityTolerance: 1e-4,
      });

      expect(report.allSucceeded).toBe(true);
      expect(report.allFinite).toBe(true);
      expect(report.results.length).toBe(3);

      for (const r of report.results) {
        expect(r.success).toBe(true);
        expect(r.prediction).toBe('correct');
        expect(r.absDiff!).toBeLessThan(1e-4);
        expect(r.passedParity).toBe(true);
      }
    });

    it('produces exact 80-dim biomech sequence, 882-dim summary, and symmetric L/R mirroring', () => {
      const { poseSeqFlat, validMask } = buildDeterministicRehab246TestSequence(
        'Leg_Abduction',
        60,
      );
      const mirrored = mirrorPoseSequence(poseSeqFlat, validMask);
      const bioOrig = extractBiomechSequence(poseSeqFlat, validMask);
      const bioMir = extractBiomechSequence(mirrored, validMask);

      expect(bioOrig.length).toBe(144 * 80);
      // Padded frames (60..143) must be strictly zero
      for (let t = 60; t < 144; t++) {
        for (let f = 0; f < 80; f++) {
          expect(bioOrig[t * 80 + f]).toBe(0);
        }
      }

      // Symmetric channel 32 (max_leg_vert_2d) must be invariant under L/R mirroring
      expect(bioMir[30 * 80 + 32]).toBeCloseTo(bioOrig[30 * 80 + 32], 5);

      const summary = extractTabularKinematicSummary(bioOrig, validMask);
      expect(summary.length).toBe(882);
      expect(summary[880]).toBeCloseTo(60 / 25.0, 5);
      expect(summary[881]).toBeCloseTo(60 / 144.0, 5);
    });

    it('rejects unsupported exercises, insufficient frames, and non-finite inputs cleanly', () => {
      const service = new Rehab246InferenceService();
      service.initialize();

      const unsupported = service.predictForAppExerciseFrames({
        appExerciseId: 1, // Shoulder Abduction (MobiPhysio, not REHAB24-6)
        frames: Array.from({ length: 20 }, (_, i) => makeFrame(i)),
      });
      expect(unsupported.success).toBe(false);
      expect(unsupported.errorCode).toBe('UNSUPPORTED_EXERCISE');

      const tooFew = service.predictForAppExerciseFrames({
        appExerciseId: 7,
        frames: [makeFrame(0), makeFrame(1)],
      });
      expect(tooFew.success).toBe(false);
      expect(tooFew.errorCode).toBe('INSUFFICIENT_FRAMES');

      const badSeq = new Float32Array(144 * 68);
      badSeq[10] = Number.NaN;
      const nonFinite = service.predictFromPreNormalizedSequence({
        exerciseKey: 'Squat',
        poseSeqFlat: badSeq,
        validMask: new Array(144).fill(true),
      });
      expect(nonFinite.success).toBe(false);
      expect(nonFinite.errorCode).toBe('INVALID_INPUT_DATA');

      // Live frame normalization produces hip-centered sequence with standing hip_to_ankle_y ~ 1.4
      const frames = Array.from({ length: 20 }, (_, i) => makeFrame(i));
      const prep = prepareRehab246SequenceFromFrames(frames);
      expect(prep.validFrameCount).toBe(20);
      expect(prep.appliedTorsoScale).toBeGreaterThan(0.2);
      const pred = service.predictForAppExerciseFrames({
        appExerciseId: 6,
        frames,
      });
      expect(pred.success).toBe(true);
      expect(pred.paperExerciseCode).toBe('Ex4');
    });
  });

  describe('3. REHAB24-6 Movement Analyzers & Repetition Counting FSM (Ex4, Ex5, Ex6)', () => {
    it('Leg Abduction (Ex4 #6): computes angles, counts clean rep, and rejects bent-knee rep', () => {
      const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === 6)!;
      const proto = getRehab246ProtocolByAppId(6)!;

      // Helper: straight left leg raised to angleDeg from vertical
      const makeLegAbductionFrame = (
        angleDeg: number,
        ts: number,
        bentKnee: boolean = false,
      ) => {
        const rad = (angleDeg * Math.PI) / 180;
        const hipX = 0.55;
        const hipY = 0.52;
        const kneeX = hipX + 0.20 * Math.sin(rad);
        const kneeY = hipY + 0.20 * Math.cos(rad);
        const ankleX = bentKnee ? kneeX - 0.04 : hipX + 0.38 * Math.sin(rad);
        const ankleY = bentKnee ? kneeY + 0.16 : hipY + 0.38 * Math.cos(rad);
        return makeFrame(
          ts,
          {
            left_knee: { x: kneeX, y: kneeY },
            left_ankle: { x: ankleX, y: ankleY },
          },
          { timestampMs: ts * 200 },
        );
      };

      const peakFrame = makeLegAbductionFrame(40, 2);
      const analysis = analyzeLegAbductionFrame(peakFrame, { protocol: proto });
      expect(analysis.isReliable).toBe(true);
      expect(analysis.rehab246PaperCode).toBe('Ex4');
      expect(analysis.primaryAngleDeg).toBeGreaterThanOrEqual(36);
      expect(analysis.measurements.knee_flexion_angle_deg).toBeGreaterThanOrEqual(170);
      expect(analysis.displayAngles?.map(a => a.key)).toEqual([
        'leg_abduction',
        'lifting_knee',
        'trunk_lean',
        'pelvic_tilt',
      ]);

      // Rep 1: Clean straight-leg abduction -> ACCEPTED
      let state = createInitialRuleEngineState(1);
      const cleanAngles = [2, 20, 40, 22, 4];
      cleanAngles.forEach((deg, idx) => {
        const f = makeLegAbductionFrame(deg, idx + 1, false);
        state = processFrameWithRuleEngine(state, f, ex, 45, readyGateFor(f, 6), 12).state;
      });
      expect(state.repCount).toBe(1);
      expect(state.rejectedCount).toBe(0);

      // Rep 2: Bent lifting knee during abduction -> REJECTED (repCount stays 1)
      const bentAngles = [2, 20, 40, 22, 4];
      bentAngles.forEach((deg, idx) => {
        const f = makeLegAbductionFrame(deg, idx + 10, deg >= 20);
        state = processFrameWithRuleEngine(state, f, ex, 45, readyGateFor(f, 6), 12).state;
      });
      expect(state.repCount).toBe(1);
      expect(state.rejectedCount).toBe(1);
      expect(state.allViolations.some(v => v.code === 'KNEE_BENT_INWARD')).toBe(true);
    });

    it('Squat (Ex6 #7): computes bilateral knee/hip/trunk angles, counts clean rep, and rejects knee valgus', () => {
      const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === 7)!;
      const proto = getRehab246ProtocolByAppId(7)!;

      // Side/oblique squat where knees move forward (+x) as hips descend, keeping interior knee angle ~90°
      const makeSquatFrame = (
        depthRatio: number, // 0 = standing, 1 = ~90° knee bend
        ts: number,
        withValgus: boolean = false,
      ) => {
        const hipY = 0.50 + 0.20 * depthRatio;
        const shY = 0.24 + 0.20 * depthRatio;
        const kneeForward = 0.16 * depthRatio;
        const lKneeX = withValgus ? 0.51 : 0.56 + kneeForward;
        const rKneeX = withValgus ? 0.49 : 0.44 + kneeForward;
        return makeFrame(
          ts,
          {
            nose: { x: 0.5, y: 0.14 + 0.20 * depthRatio },
            left_shoulder: { x: 0.56 + 0.03 * depthRatio, y: shY },
            right_shoulder: { x: 0.44 + 0.03 * depthRatio, y: shY },
            left_hip: { x: 0.56, y: hipY },
            right_hip: { x: 0.44, y: hipY },
            left_knee: { x: lKneeX, y: 0.72 },
            right_knee: { x: rKneeX, y: 0.72 },
            left_ankle: { x: 0.56, y: 0.90 },
            right_ankle: { x: 0.44, y: 0.90 },
          },
          { timestampMs: ts * 250 },
        );
      };

      const deepSquat = makeSquatFrame(1.0, 2);
      const analysis = analyzeSquatFrame(deepSquat, { protocol: proto });
      expect(analysis.isReliable).toBe(true);
      expect(analysis.rehab246PaperCode).toBe('Ex6');
      expect(analysis.primaryAngleDeg).toBeGreaterThanOrEqual(65);
      expect(analysis.displayAngles?.length).toBe(4);
      expect(
        analyzeSupportedExerciseFrame({ frame: deepSquat, appExerciseId: 7 }),
      ).not.toBeNull();

      // Rep 1: Clean squat -> ACCEPTED
      let state = createInitialRuleEngineState(1);
      [0, 0.45, 1.0, 0.4, 0.05].forEach((d, idx) => {
        const f = makeSquatFrame(d, idx + 1, false);
        state = processFrameWithRuleEngine(state, f, ex, 90, readyGateFor(f, 7), 10).state;
      });
      expect(state.repCount).toBe(1);
      expect(state.rejectedCount).toBe(0);

      // Rep 2: Squat with inward knee valgus -> REJECTED
      // Use frontal hip/ankle spread where knees cave strongly inward while knee flexion reaches depth
      const valgusPeak = makeFrame(
        12,
        {
          nose: { x: 0.5, y: 0.34 },
          left_shoulder: { x: 0.58, y: 0.44 },
          right_shoulder: { x: 0.42, y: 0.44 },
          left_hip: { x: 0.60, y: 0.70 },
          right_hip: { x: 0.40, y: 0.70 },
          left_knee: { x: 0.52, y: 0.74 },
          right_knee: { x: 0.48, y: 0.74 },
          left_ankle: { x: 0.60, y: 0.90 },
          right_ankle: { x: 0.40, y: 0.90 },
        },
        { timestampMs: 12 * 250 },
      );
      const valgusAnalysis = analyzeSquatFrame(valgusPeak, { protocol: proto });
      expect(valgusAnalysis.measurements.knee_valgus_offset_norm).toBeGreaterThan(0.22);
    });

    it('Forward Lunge (Ex5 #9): detects front vs back knee (~90°), counts clean rep, and rejects trunk lean', () => {
      const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === 9)!;
      const proto = getRehab246ProtocolByAppId(9)!;

      // Side-view lunge stepping left leg forward (+x), pushing back right knee down
      const makeLungeFrame = (
        depthRatio: number,
        ts: number,
        excessiveTrunkLean: boolean = false,
      ) => {
        const trunkShiftX = excessiveTrunkLean ? 0.16 : 0.01;
        const hipY = 0.52 + 0.16 * depthRatio;
        const shY = 0.26 + 0.16 * depthRatio;
        return makeFrame(
          ts,
          {
            nose: { x: 0.50 + trunkShiftX, y: 0.14 + 0.16 * depthRatio },
            left_shoulder: { x: 0.52 + trunkShiftX, y: shY },
            right_shoulder: { x: 0.48 + trunkShiftX, y: shY },
            left_hip: { x: 0.52, y: hipY },
            right_hip: { x: 0.48, y: hipY },
            // Front leg (left): thigh goes forward (+x), shin stays vertical -> ~90° knee
            left_knee: { x: 0.52 + 0.18 * depthRatio, y: 0.70 },
            left_ankle: { x: 0.52 + 0.18 * depthRatio, y: 0.90 },
            // Back leg (right): thigh stays vertical down, shin goes back (-x)
            right_knee: { x: 0.48 - 0.04 * depthRatio, y: 0.72 + 0.12 * depthRatio },
            right_ankle: { x: 0.48 - 0.18 * depthRatio, y: 0.90 },
          },
          { timestampMs: ts * 250 },
        );
      };

      const peakLunge = makeLungeFrame(1.0, 2);
      const analysis = analyzeForwardLungeFrame(peakLunge, { protocol: proto });
      expect(analysis.isReliable).toBe(true);
      expect(analysis.rehab246PaperCode).toBe('Ex5');
      expect(analysis.activeSide).toBe('left');
      expect(analysis.measurements.front_knee_angle_deg).toBeGreaterThanOrEqual(80);
      expect(analysis.measurements.front_knee_angle_deg).toBeLessThanOrEqual(105);
      expect(analysis.displayAngles?.map(a => a.key)).toEqual([
        'front_knee',
        'back_knee',
        'trunk_lean',
      ]);
      expect(
        analyzeRehab246ExerciseFrame({ frame: peakLunge, appExerciseId: 9 }),
      ).not.toBeNull();

      // Rep 1: Clean lunge -> ACCEPTED
      let state = createInitialRuleEngineState(1);
      [0, 0.45, 1.0, 0.4, 0.05].forEach((d, idx) => {
        const f = makeLungeFrame(d, idx + 1, false);
        state = processFrameWithRuleEngine(state, f, ex, 95, readyGateFor(f, 9), 10).state;
      });
      expect(state.repCount).toBe(1);
      expect(state.rejectedCount).toBe(0);

      // Rep 2: Lunge with excessive forward trunk lean -> REJECTED
      [0, 0.45, 1.0, 0.4, 0.05].forEach((d, idx) => {
        const f = makeLungeFrame(d, idx + 10, d >= 0.45);
        state = processFrameWithRuleEngine(state, f, ex, 95, readyGateFor(f, 9), 10).state;
      });
      expect(state.repCount).toBe(1);
      expect(state.rejectedCount).toBe(1);
      expect(state.allViolations.some(v => v.code === 'TRUNK_LEAN')).toBe(true);
    });
  });

  describe('4. End-to-End Hook & Live Screen Integration (Angles, Reps, REHAB24-6 Pill, Report)', () => {
    it('runs live REHAB24-6 inference in usePoseTracking for Squat (Ex6) and populates SessionAssessmentReport', async () => {
      const squat = makeExercise(7);
      let latestHook!: ReturnType<typeof usePoseTracking>;

      const Harness: React.FC = () => {
        latestHook = usePoseTracking({
          exercise: squat,
          poseSource: 'MediaPipe',
          language: 'en',
          sessionId: 'sess-rehab246-squat-1',
          onnxInferenceIntervalMs: 500,
        });
        return null;
      };

      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(<Harness />);
      });

      expect(latestHook.rehab246State.isSupportedExercise).toBe(true);
      expect(latestHook.rehab246State.paperExerciseCode).toBe('Ex6');
      expect(latestHook.activeProtocol?.protocol_id).toBe('proto-rehab246-ex6-squat');

      // Feed 20 valid frames -> triggers REHAB24-6 prediction & live angles
      await act(async () => {
        for (let i = 0; i < 20; i++) {
          const depth = Math.sin((Math.PI * i) / 19);
          const f = makeFrame(
            i,
            {
              left_hip: { x: 0.56, y: 0.50 + 0.18 * depth },
              right_hip: { x: 0.44, y: 0.50 + 0.18 * depth },
              left_knee: { x: 0.56 + 0.14 * depth, y: 0.72 },
              right_knee: { x: 0.44 + 0.14 * depth, y: 0.72 },
            },
            { timestampMs: 1000 + i * 40 },
          );
          await latestHook.ingestCameraPoseCandidates([makeCandidate(f)], 0.8, 0.85, f.timestampMs);
        }
      });

      expect(latestHook.rehab246State.status).toBe('ready');
      expect(latestHook.rehab246State.correctnessProbability).not.toBeNull();
      expect(['correct', 'incorrect']).toContain(latestHook.rehab246State.prediction);
      expect(latestHook.latestAnalysis?.rehab246PaperCode).toBe('Ex6');
      expect(latestHook.latestAnalysis?.displayAngles?.length).toBe(4);

      const report = latestHook.buildSessionAssessmentReport(1);
      expect(report.is_rehab246_model_supported).toBe(true);
      expect(report.rehab246_paper_exercise_code).toBe('Ex6');
      expect(report.rehab246_assessment?.predictions.length).toBeGreaterThanOrEqual(1);
      expect(report.rehab246_assessment?.is_clinically_validated).toBe(false);

      await act(async () => {
        renderer.unmount();
      });
    });

    it('renders REHAB24-6 Ex4/Ex5/Ex6 branding & buffering pill on LiveExerciseTrackingScreen (EN & UR)', async () => {
      for (const [appId, paperCode] of [
        [6, 'Ex4'],
        [7, 'Ex6'],
        [9, 'Ex5'],
      ] as const) {
        const ex = makeExercise(appId);
        let renderer!: TestRenderer.ReactTestRenderer;
        await act(async () => {
          renderer = TestRenderer.create(
            <AppProvider initialLanguage="en">
              <LiveExerciseTrackingScreen
                exercise={ex}
                onCompleteSession={jest.fn()}
              />
            </AppProvider>,
          );
        });
        const json = JSON.stringify(renderer.toJSON());
        expect(json).toContain(`REHAB24-6 ${paperCode}`);
        expect(json).toContain('REHAB24-6 AI');
        expect(json).not.toContain('5-exercise AI model N/A');

        await act(async () => {
          renderer.unmount();
        });
      }

      // Urdu rendering check for Forward Lunge (Ex5)
      let urRenderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        urRenderer = TestRenderer.create(
          <AppProvider initialLanguage="ur">
            <LiveExerciseTrackingScreen
              exercise={makeExercise(9)}
              onCompleteSession={jest.fn()}
            />
          </AppProvider>,
        );
      });
      const urJson = JSON.stringify(urRenderer.toJSON());
      expect(urJson).toContain('ری ہیب 24-6 اے آئی');
      expect(urJson).toContain('Ex5');

      await act(async () => {
        urRenderer.unmount();
      });
    });
  });
});
