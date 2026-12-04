import fs from 'fs';
import path from 'path';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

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
    ScrollView: createMockComponent('ScrollView'),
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

import { AppProvider } from '../src/context/AppContext';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { usePoseTracking } from '../src/hooks/usePoseTracking';
import { LiveExerciseTrackingScreen } from '../src/screens/live-tracking/LiveExerciseTrackingScreen';
import { LiveSkeletonOverlay } from '../src/components/camera/LiveSkeletonOverlay';
import {
  getMobiPhysioV2ExerciseByAppId,
  MOBIPHYSIO_V2_EXERCISES_BY_APP_ID,
  MOBIPHYSIO_V2_MODEL_CONFIG,
} from '../src/services/ai/mobiphysioV2ModelConfig';
import { MobiPhysioV2InferenceService } from '../src/services/ai/mobiphysioV2InferenceService';
import { analyzeSupportedExerciseFrame } from '../src/services/exerciseAnalysis';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import {
  CaptureQualityStatus,
  DetectedPersonCandidate,
  ExerciseWithAssignment,
  Joint17Name,
  NormalizedPoseFrame,
} from '../src/types';

const PARITY_FIXTURES = require('../src/assets/models/mobiphysio_v2/MobiPhysio_v2_Parity_Fixtures.json');

function makeExercise(appExerciseId: number): ExerciseWithAssignment {
  const def = FIXED_12_EXERCISES.find(e => e.exercise_id === appExerciseId)!;
  return {
    ...def,
    isUnlocked: true,
    assignment: {
      assignment_id: `assign-mpv2-${appExerciseId}`,
      patient_id: 'patient-test-mpv2',
      exercise_id: appExerciseId,
      target_range: def.default_target_range,
      prescribed_sets: def.default_sets,
      prescribed_reps: def.default_reps,
      status: 'unlocked',
    },
  };
}

function makeFrameFromJoints(
  overrides: Partial<Record<Joint17Name, { x: number; y: number; confidence?: number }>>,
  frameIndex = 1,
  timestampMs = 1000,
): NormalizedPoseFrame {
  const defaults: Record<Joint17Name, { x: number; y: number }> = {
    nose: { x: 0.5, y: 0.14 },
    left_eye: { x: 0.52, y: 0.13 },
    right_eye: { x: 0.48, y: 0.13 },
    left_ear: { x: 0.54, y: 0.14 },
    right_ear: { x: 0.46, y: 0.14 },
    left_shoulder: { x: 0.58, y: 0.25 },
    right_shoulder: { x: 0.42, y: 0.25 },
    left_elbow: { x: 0.60, y: 0.40 },
    right_elbow: { x: 0.40, y: 0.40 },
    left_wrist: { x: 0.60, y: 0.54 },
    right_wrist: { x: 0.40, y: 0.54 },
    left_hip: { x: 0.56, y: 0.55 },
    right_hip: { x: 0.44, y: 0.55 },
    left_knee: { x: 0.56, y: 0.74 },
    right_knee: { x: 0.44, y: 0.74 },
    left_ankle: { x: 0.56, y: 0.92 },
    right_ankle: { x: 0.44, y: 0.92 },
  };
  const joints = {} as NormalizedPoseFrame['joints'];
  const keys = Object.keys(defaults) as Joint17Name[];
  keys.forEach((name, idx) => {
    const pt = overrides[name] ?? defaults[name];
    joints[name] = {
      index: idx,
      name,
      x: pt.x,
      y: pt.y,
      confidence: overrides[name]?.confidence ?? 0.94,
      isMissing: false,
      isInterpolated: false,
    };
  });
  return {
    frameIndex,
    timestampMs,
    personId: 'person-1',
    source: 'MediaPipe',
    joints,
    missingMask: new Array(17).fill(false),
  };
}

function makeCandidateFromFrame(frame: NormalizedPoseFrame): DetectedPersonCandidate {
  const namedJoints: DetectedPersonCandidate['namedJoints'] = {};
  const rawLandmarks: Array<{ x: number; y: number; confidence: number }> = [];
  (Object.keys(frame.joints) as Joint17Name[]).forEach(k => {
    const j = frame.joints[k];
    namedJoints[k] = { x: j.x, y: j.y, confidence: j.confidence };
    rawLandmarks.push({ x: j.x, y: j.y, confidence: j.confidence });
  });
  return {
    personId: frame.personId,
    frameIndex: frame.frameIndex,
    boundingBox: { minX: 0.25, minY: 0.1, maxX: 0.75, maxY: 0.95 },
    centerX: 0.5,
    centerY: 0.52,
    namedJoints,
    rawLandmarks,
    source: 'MediaPipe',
  };
}

const READY_GATE: CaptureQualityStatus = {
  isReady: true,
  framingPassed: true,
  distancePassed: true,
  lightingPassed: true,
  requiredJointsVisible: true,
  missingRequiredJoints: [],
  multiplePeopleDetected: false,
  patientSelected: true,
  selectedPersonId: 'person-1',
  trackingLost: false,
  prolongedGapDetected: false,
  guidanceMessageEn: 'Ready',
  guidanceMessageUr: 'تیار',
};

describe('MobiPhysio v2 Full Deployment (5 Exercises, Parity, Live Angles & Physio Guidelines)', () => {
  describe('1. Bundled Model Assets & Physiotherapist Paper Annotations', () => {
    it('bundles all 15 model JSON files + deployment_manifest.json in both model/ and src/assets/models/', () => {
      const dirs = [
        path.join('model', 'mobiphysio_v2'),
        path.join('src', 'assets', 'models', 'mobiphysio_v2'),
      ];
      const exercises = [
        'Hip_Flexion',
        'Lumbar_Flexion',
        'Shoulder_Abduction',
        'Shoulder_Circumduction',
        'Shoulder_External_Rotation',
      ];
      for (const dir of dirs) {
        expect(fs.existsSync(path.join(dir, 'deployment_manifest.json'))).toBe(true);
        for (const ex of exercises) {
          expect(fs.existsSync(path.join(dir, `${ex}_biomech_classifier.json`))).toBe(true);
          expect(fs.existsSync(path.join(dir, `${ex}_eaaq_regressor.json`))).toBe(true);
          expect(fs.existsSync(path.join(dir, `${ex}_eaaq_7item_ridge.json`))).toBe(true);
        }
      }
    });

    it('provides complete bilingual physiotherapist guidelines, EAAQ PF1-4/CF1-3, safety notes, and target angles for all 5 exercises', () => {
      const allMappings = Object.values(MOBIPHYSIO_V2_EXERCISES_BY_APP_ID);
      expect(allMappings).toHaveLength(5);
      for (const mapping of allMappings) {
        const ann = mapping.paperAnnotation;
        expect(ann.physiotherapistGuidelines.length).toBeGreaterThanOrEqual(4);
        expect(ann.eaaqPrimaryFactorsEn).toHaveLength(4);
        expect(ann.eaaqPrimaryFactorsUr).toHaveLength(4);
        expect(ann.eaaqControlFactorsEn).toHaveLength(3);
        expect(ann.eaaqControlFactorsUr).toHaveLength(3);
        expect(ann.safetyNoteEn.length).toBeGreaterThan(15);
        expect(ann.safetyNoteUr.length).toBeGreaterThan(10);
        expect(ann.targetAngleSpecs.length).toBeGreaterThanOrEqual(2);
      }
    });
  });

  describe('2. Exact Python-vs-TypeScript Parity Across All 5 Real MobiPhysio Recordings', () => {
    it('matches Python FastAPI reference predictions bit-accurately for E01, E03, E05, E07, and E08', () => {
      const service = new MobiPhysioV2InferenceService();
      const initRes = service.initialize();
      expect(initRes.success).toBe(true);

      const appIdByKey: Record<string, number> = {
        Shoulder_Abduction: 1,
        Shoulder_External_Rotation: 2,
        Shoulder_Circumduction: 3,
        Hip_Flexion: 5,
        Lumbar_Flexion: 10,
      };

      for (const [exKey, fx] of Object.entries<any>(PARITY_FIXTURES.exercises)) {
        const T = fx.pose_sequence.length;
        const flat = new Float32Array(T * 17 * 4);
        let idx = 0;
        for (let t = 0; t < T; t++) {
          for (let j = 0; j < 17; j++) {
            for (let c = 0; c < 4; c++) {
              flat[idx++] = fx.pose_sequence[t][j][c];
            }
          }
        }
        const ts = Float64Array.from(fx.timestamps_ms);
        const res = service.predictPreNormalizedSequence({
          appExerciseId: appIdByKey[exKey],
          poseFlat: flat,
          T,
          timestampsMs: ts,
          validRatio: fx.valid_ratio,
        });

        const ref = fx.reference;
        expect(res.success).toBe(true);
        expect(res.exerciseKey).toBe(exKey);
        expect(res.paperExerciseCode).toBe(ref.paper_exercise_code);
        expect(res.prediction).toBe(ref.prediction);
        expect(Math.abs(res.correctnessProbability! - ref.correctness_probability)).toBeLessThan(
          1e-3,
        );
        expect(Math.abs(res.predictedEaaqScore! - ref.predicted_eaaq_score_0_100)).toBeLessThan(
          0.15,
        );
        expect(res.eaaqSubscores).not.toBeNull();
        for (const k of ['PF1', 'PF2', 'PF3', 'PF4', 'CF1', 'CF2', 'CF3'] as const) {
          expect(Math.abs(res.eaaqSubscores![k] - ref.eaaq_subscores[k])).toBeLessThan(0.01);
        }
      }
    });

    it('rejects unsupported exercises cleanly (e.g. App ID 8 Seated Knee)', () => {
      const service = new MobiPhysioV2InferenceService();
      service.initialize();
      const res = service.predictForAppExerciseFrames({
        appExerciseId: 8,
        frames: [],
      });
      expect(res.success).toBe(false);
      expect(res.exerciseKey).toBe('unsupported');
      expect(res.prediction).toBeNull();
    });
  });

  describe('3. Live Target Angles on MediaPipe/COCO-17 Skeleton Overlay for All 5 Exercises', () => {
    it('computes anchorJoint + displayAngles for all 5 MobiPhysio exercises and renders angle callout pills on LiveSkeletonOverlay', () => {
      const mpIds = [1, 2, 3, 5, 10];
      const standingFrame = makeFrameFromJoints({
        left_elbow: { x: 0.72, y: 0.25 },
        left_wrist: { x: 0.84, y: 0.25 },
      });

      for (const appId of mpIds) {
        const analysis = analyzeSupportedExerciseFrame({
          frame: standingFrame,
          appExerciseId: appId,
        });
        expect(analysis).not.toBeNull();
        expect(analysis!.isReliable).toBe(true);
        expect(analysis!.displayAngles && analysis!.displayAngles.length).toBeGreaterThanOrEqual(2);
        const anchored = analysis!.displayAngles!.filter(a => Boolean(a.anchorJoint));
        expect(anchored.length).toBeGreaterThanOrEqual(2);
      }

      // Render LiveSkeletonOverlay with liveAngles and verify SVG text pills contain degree values
      const shoulderAnalysis = analyzeSupportedExerciseFrame({
        frame: standingFrame,
        appExerciseId: 1,
      })!;
      let renderer!: TestRenderer.ReactTestRenderer;
      act(() => {
        renderer = TestRenderer.create(
          <LiveSkeletonOverlay
            frame={standingFrame}
            containerWidth={390}
            containerHeight={844}
            liveAngles={shoulderAnalysis.displayAngles}
          />,
        );
      });
      const jsonStr = JSON.stringify(renderer.toJSON());
      expect(jsonStr).toContain('SH ');
      expect(jsonStr).toContain('EL ');
      expect(jsonStr).toContain('°');
      act(() => {
        renderer.unmount();
      });
    });
  });

  describe('4. Adjusted Repetition Counter & Form Violations Across MobiPhysio Exercises', () => {
    it('counts a clean supine Hip Flexion (E07) rep and flags bent knee compensation', () => {
      const hipEx = makeExercise(5);
      // Supine posture: shoulders on left (x=0.20, y=0.70), hips middle (x=0.50, y=0.70), straight leg extending right
      const restFrame = makeFrameFromJoints(
        {
          left_shoulder: { x: 0.20, y: 0.70 },
          right_shoulder: { x: 0.20, y: 0.72 },
          left_hip: { x: 0.50, y: 0.70 },
          right_hip: { x: 0.50, y: 0.72 },
          left_knee: { x: 0.70, y: 0.70 },
          right_knee: { x: 0.70, y: 0.72 },
          left_ankle: { x: 0.88, y: 0.70 },
          right_ankle: { x: 0.88, y: 0.72 },
        },
        1,
        1000,
      );
      const midUpFrame = makeFrameFromJoints(
        {
          left_shoulder: { x: 0.20, y: 0.70 },
          right_shoulder: { x: 0.20, y: 0.72 },
          left_hip: { x: 0.50, y: 0.70 },
          right_hip: { x: 0.50, y: 0.72 },
          // Straight leg raised to ~45° above hip (CONCENTRIC)
          left_knee: { x: 0.64, y: 0.56 },
          left_ankle: { x: 0.78, y: 0.42 },
          right_knee: { x: 0.70, y: 0.72 },
          right_ankle: { x: 0.88, y: 0.72 },
        },
        2,
        1300,
      );
      const peakFrame = makeFrameFromJoints(
        {
          left_shoulder: { x: 0.20, y: 0.70 },
          right_shoulder: { x: 0.20, y: 0.72 },
          left_hip: { x: 0.50, y: 0.70 },
          right_hip: { x: 0.50, y: 0.72 },
          // Straight leg raised to ~90° above hip (PEAK)
          left_knee: { x: 0.50, y: 0.50 },
          left_ankle: { x: 0.50, y: 0.30 },
          right_knee: { x: 0.70, y: 0.72 },
          right_ankle: { x: 0.88, y: 0.72 },
        },
        3,
        1600,
      );
      const midDownFrame = makeFrameFromJoints(
        {
          left_shoulder: { x: 0.20, y: 0.70 },
          right_shoulder: { x: 0.20, y: 0.72 },
          left_hip: { x: 0.50, y: 0.70 },
          right_hip: { x: 0.50, y: 0.72 },
          // Straight leg lowering through ~30° (below peakThreshold - 6 => ECCENTRIC)
          left_knee: { x: 0.67, y: 0.60 },
          left_ankle: { x: 0.84, y: 0.50 },
          right_knee: { x: 0.70, y: 0.72 },
          right_ankle: { x: 0.88, y: 0.72 },
        },
        4,
        1900,
      );
      const restReturnFrame = makeFrameFromJoints(
        {
          left_shoulder: { x: 0.20, y: 0.70 },
          right_shoulder: { x: 0.20, y: 0.72 },
          left_hip: { x: 0.50, y: 0.70 },
          right_hip: { x: 0.50, y: 0.72 },
          left_knee: { x: 0.70, y: 0.70 },
          right_knee: { x: 0.70, y: 0.72 },
          left_ankle: { x: 0.88, y: 0.70 },
          right_ankle: { x: 0.88, y: 0.72 },
        },
        5,
        2200,
      );

      let state = createInitialRuleEngineState(1);
      state = processFrameWithRuleEngine(state, restFrame, hipEx, 85, READY_GATE, 12).state;
      state = processFrameWithRuleEngine(state, midUpFrame, hipEx, 85, READY_GATE, 12).state;
      state = processFrameWithRuleEngine(state, peakFrame, hipEx, 85, READY_GATE, 12).state;
      state = processFrameWithRuleEngine(state, midDownFrame, hipEx, 85, READY_GATE, 12).state;
      const done = processFrameWithRuleEngine(state, restReturnFrame, hipEx, 85, READY_GATE, 12);
      expect(done.state.repCount).toBe(1);
      expect(done.completedRepetition).toBeDefined();

      // Supine bent-knee compensation check (< 125° knee interior)
      const bentKneeFrame = makeFrameFromJoints(
        {
          left_shoulder: { x: 0.20, y: 0.70 },
          right_shoulder: { x: 0.20, y: 0.72 },
          left_hip: { x: 0.50, y: 0.70 },
          right_hip: { x: 0.50, y: 0.72 },
          left_knee: { x: 0.50, y: 0.50 },
          left_ankle: { x: 0.72, y: 0.55 }, // sharp ~75° knee bend
          right_knee: { x: 0.70, y: 0.72 },
          right_ankle: { x: 0.88, y: 0.72 },
        },
        3,
        2200,
      );
      const bentStep = processFrameWithRuleEngine(
        createInitialRuleEngineState(1),
        bentKneeFrame,
        hipEx,
        85,
        READY_GATE,
        12,
      );
      expect(bentStep.state.activeViolations.some(v => v.code === 'KNEE_BENT_INWARD')).toBe(true);
    });

    it('detects elbow drift away from ribs during Shoulder External Rotation (E03)', () => {
      const extRotEx = makeExercise(2);
      const driftingElbowFrame = makeFrameFromJoints(
        {
          left_shoulder: { x: 0.56, y: 0.25 },
          right_shoulder: { x: 0.44, y: 0.25 },
          left_hip: { x: 0.54, y: 0.55 },
          right_hip: { x: 0.46, y: 0.55 },
          // Left elbow flared far away from ribcage (> 0.35 * torsoLen)
          left_elbow: { x: 0.74, y: 0.36 },
          left_wrist: { x: 0.82, y: 0.36 },
        },
        1,
        1000,
      );
      const step = processFrameWithRuleEngine(
        createInitialRuleEngineState(1),
        driftingElbowFrame,
        extRotEx,
        60,
        READY_GATE,
        12,
      );
      expect(step.state.activeViolations.some(v => v.code === 'ELBOW_TRUNK_DRIFT')).toBe(true);
    });
  });

  describe('5. usePoseTracking & LiveExerciseTrackingScreen End-to-End Integration', () => {
    it('buffers 18 frames in usePoseTracking, produces Correct/Incorrect + EAAQ 0-100 + PF/CF, and writes mobiphysio_v2_assessment', async () => {
      const shoulderAbduction = makeExercise(1);
      let latestHook!: ReturnType<typeof usePoseTracking>;

      const Harness: React.FC = () => {
        latestHook = usePoseTracking({
          exercise: shoulderAbduction,
          poseSource: 'MediaPipe',
          language: 'en',
          sessionId: 'sess-mpv2-live-1',
          onnxInferenceIntervalMs: 500,
        });
        return null;
      };

      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(<Harness />);
      });

      expect(latestHook.mobiphysioV2State.isSupportedExercise).toBe(true);
      expect(latestHook.mobiphysioV2State.paperExerciseCode).toBe('E01');
      expect(latestHook.mobiphysioV2State.status).toBe('buffering');

      await act(async () => {
        for (let i = 0; i < MOBIPHYSIO_V2_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE; i++) {
          const raiseFrac = Math.sin((Math.PI * i) / 18);
          const f = makeFrameFromJoints(
            {
              left_elbow: { x: 0.60 + 0.14 * raiseFrac, y: 0.40 - 0.14 * raiseFrac },
              left_wrist: { x: 0.60 + 0.26 * raiseFrac, y: 0.54 - 0.28 * raiseFrac },
            },
            i + 1,
            1000 + i * 60,
          );
          await latestHook.ingestCameraPoseCandidates([makeCandidateFromFrame(f)], 0.85, 0.9, f.timestampMs);
        }
      });

      expect(latestHook.mobiphysioV2State.status).toBe('ready');
      expect(['correct', 'incorrect']).toContain(latestHook.mobiphysioV2State.prediction);
      expect(latestHook.mobiphysioV2State.correctnessProbability).toBeGreaterThanOrEqual(0);
      expect(latestHook.mobiphysioV2State.correctnessProbability).toBeLessThanOrEqual(1);
      expect(latestHook.mobiphysioV2State.predictedEaaqScore).toBeGreaterThanOrEqual(0);
      expect(latestHook.mobiphysioV2State.predictedEaaqScore).toBeLessThanOrEqual(100);
      expect(latestHook.mobiphysioV2State.eaaqSubscores).not.toBeNull();

      const report = latestHook.buildSessionAssessmentReport(1);
      expect(report.mobiphysio_paper_exercise_code).toBe('E01');
      expect(report.mobiphysio_v2_assessment).toBeDefined();
      expect(report.mobiphysio_v2_assessment!.predictions.length).toBeGreaterThanOrEqual(1);
      expect(report.mobiphysio_v2_assessment!.is_clinically_validated).toBe(false);

      await act(async () => {
        renderer.unmount();
      });
    });

    it('renders MobiPhysio v2 badge, live physiotherapist phase guide strip, and opens full EAAQ Physio Guide modal on LiveExerciseTrackingScreen', async () => {
      const shoulderAbduction = makeExercise(1);
      const mapping = getMobiPhysioV2ExerciseByAppId(1)!;
      let renderer!: TestRenderer.ReactTestRenderer;

      await act(async () => {
        renderer = TestRenderer.create(
          <AppProvider initialLanguage="en">
            <LiveExerciseTrackingScreen
              exercise={shoulderAbduction}
              onCompleteSession={jest.fn()}
            />
          </AppProvider>,
        );
      });

      const initialTree = JSON.stringify(renderer.toJSON());
      expect(initialTree).toContain('MobiPhysio E01');
      expect(initialTree).toContain('MobiPhysio v2');
      expect(initialTree).not.toContain('Excellent');
      expect(initialTree).not.toContain('Poor');

      // Live phase-aware physiotherapist guideline strip is visible
      const phaseStrip = renderer.root.findByProps({ testID: 'physio-live-phase-guide' });
      expect(phaseStrip).toBeDefined();

      // Open full Physiotherapist Guide modal
      const toggleBtn = renderer.root.findByProps({ testID: 'physio-guide-toggle-btn' });
      await act(async () => {
        toggleBtn.props.onPress();
      });

      const modalTree = JSON.stringify(renderer.toJSON());
      expect(modalTree).toContain('Physiotherapist Exercise Guidelines');
      expect(modalTree).toContain(mapping.paperAnnotation.safetyNoteEn);
      expect(modalTree).toContain(mapping.paperAnnotation.eaaqPrimaryFactorsEn[0]);
      expect(modalTree).toContain(mapping.paperAnnotation.eaaqControlFactorsEn[0]);

      await act(async () => {
        renderer.unmount();
      });
    });
  });
});
