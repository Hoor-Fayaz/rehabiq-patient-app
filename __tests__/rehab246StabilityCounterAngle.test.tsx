import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { REHAB246_17_JOINT_ORDER } from '../src/services/ai/rehab246ModelConfig';
import {
  applyRehab246EvaluationUpdate,
  computeRehab246RepetitionFormScore,
  computeRehab246AngleOverlayGeometry,
  createInitialRehab246CyclePostureStats,
  createInitialRehab246StabilitySnapshot,
  isRehab246RepetitionAccepted,
  REHAB246_MIN_ACCEPTANCE_FORM_SCORE,
} from '../src/services/ai/rehab246Evaluation';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import { evaluateCaptureQualityGate } from '../src/services/pose/qualityGate';
import { sessionService } from '../src/services/sessions/sessionService';
import { usePoseTracking } from '../src/hooks/usePoseTracking';
import { LiveSkeletonOverlay } from '../src/components/camera/LiveSkeletonOverlay';
import {
  DetectedPersonCandidate,
  ExerciseWithAssignment,
  Joint17Name,
  Joint17Point,
  NormalizedPoseFrame,
} from '../src/types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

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
    Platform: { OS: 'ios' },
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
    Path: createSvgMock('Path'),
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

function makeExercise(
  appId: number,
  therapistTargetRangeDeg?: number,
): ExerciseWithAssignment {
  const def = FIXED_12_EXERCISES.find(e => e.exercise_id === appId)!;
  return {
    ...def,
    isUnlocked: true,
    assignment: {
      assignment_id: `assign-${appId}`,
      patient_id: 'patient-ayesha-01',
      exercise_id: appId,
      target_range: therapistTargetRangeDeg ?? def.default_target_range,
      prescribed_sets: def.default_sets,
      prescribed_reps: def.default_reps,
      status: 'unlocked',
    },
  };
}

function readyGateFor(frame: NormalizedPoseFrame, appId: number) {
  const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === appId)!;
  return evaluateCaptureQualityGate(frame, ex, {
    brightness: 0.78,
    sharpness: 0.86,
    detectedPeopleCount: 1,
    patientSelected: true,
    selectedPersonId: frame.personId,
    consecutiveMissingRequiredFrames: 0,
  });
}

// Labelled pose generators matching REHAB24-6 Ex4, Ex5, Ex6 kinematics
function makeLegAbductionFrame(
  angleDeg: number,
  frameIdx: number,
  timestampMs: number,
  opts?: { bentKnee?: boolean; trunkLean?: boolean },
): NormalizedPoseFrame {
  const rad = (angleDeg * Math.PI) / 180;
  const hipX = 0.55;
  const hipY = 0.52;
  const kneeX = hipX + 0.20 * Math.sin(rad);
  const kneeY = hipY + 0.20 * Math.cos(rad);
  const ankleX = opts?.bentKnee ? kneeX - 0.05 : hipX + 0.38 * Math.sin(rad);
  const ankleY = opts?.bentKnee ? kneeY + 0.15 : hipY + 0.38 * Math.cos(rad);
  const trunkShiftX = opts?.trunkLean ? -0.12 : 0;
  return makeFrame(
    frameIdx,
    {
      left_shoulder: { x: 0.58 + trunkShiftX, y: 0.26 },
      right_shoulder: { x: 0.42 + trunkShiftX, y: 0.26 },
      left_knee: { x: kneeX, y: kneeY },
      left_ankle: { x: ankleX, y: ankleY },
    },
    { timestampMs },
  );
}

function makeSquatFrame(
  kneeExcursionDeg: number,
  frameIdx: number,
  timestampMs: number,
  opts?: { trunkLean?: boolean; kneeValgus?: boolean },
): NormalizedPoseFrame {
  // Exact 2D knee geometry: symmetric thigh & shin of length 0.18 around knee at y=0.72
  // so interior angle(hip, knee, ankle) = 180 - kneeExcursionDeg exactly.
  const clampedExc = Math.min(125, Math.max(0, kneeExcursionDeg));
  const halfBendRad = ((clampedExc / 2) * Math.PI) / 180;
  const seg = 0.18;
  const kx = seg * Math.sin(halfBendRad);
  const segDy = seg * Math.cos(halfBendRad);
  const kneeY = 0.72;
  const hipY = kneeY - segDy;
  const ankleY = kneeY + segDy;
  const shY = hipY - 0.26;
  const trunkShiftX = opts?.trunkLean ? 0.34 : 0.01;
  const lKneeX = opts?.kneeValgus ? 0.51 : 0.56 + kx;
  const rKneeX = opts?.kneeValgus ? 0.49 : 0.44 + kx;

  return makeFrame(
    frameIdx,
    {
      nose: { x: 0.50 + trunkShiftX, y: shY - 0.12 },
      left_shoulder: { x: 0.56 + trunkShiftX, y: shY },
      right_shoulder: { x: 0.44 + trunkShiftX, y: shY },
      left_hip: { x: 0.56, y: hipY },
      right_hip: { x: 0.44, y: hipY },
      left_knee: { x: lKneeX, y: kneeY },
      right_knee: { x: rKneeX, y: kneeY },
      left_ankle: { x: 0.56, y: ankleY },
      right_ankle: { x: 0.44, y: ankleY },
    },
    { timestampMs },
  );
}

function makeForwardLungeFrame(
  depthRatio: number,
  frameIdx: number,
  timestampMs: number,
  opts?: { trunkLean?: boolean; kneePastToes?: boolean },
): NormalizedPoseFrame {
  const trunkShiftX = opts?.trunkLean ? 0.18 : 0.01;
  const hipY = 0.52 + 0.18 * depthRatio;
  const shY = 0.26 + 0.18 * depthRatio;
  const kneeX = 0.52 + (opts?.kneePastToes ? 0.30 : 0.20) * depthRatio;
  const ankleX = 0.52 + 0.18 * depthRatio;
  return makeFrame(
    frameIdx,
    {
      nose: { x: 0.50 + trunkShiftX, y: 0.14 + 0.18 * depthRatio },
      left_shoulder: { x: 0.52 + trunkShiftX, y: shY },
      right_shoulder: { x: 0.48 + trunkShiftX, y: shY },
      left_hip: { x: 0.52, y: hipY },
      right_hip: { x: 0.48, y: hipY },
      left_knee: { x: kneeX, y: 0.70 },
      left_ankle: { x: ankleX, y: 0.90 },
      right_knee: { x: 0.48 - 0.04 * depthRatio, y: 0.72 + 0.12 * depthRatio },
      right_ankle: { x: 0.48 - 0.18 * depthRatio, y: 0.90 },
    },
    { timestampMs },
  );
}

describe('REHAB24-6 Fixes: Score Stability, 90%+ Rep Counter, & Therapist Angle Overlay (Ex 6, 7, 9)', () => {
  describe('1. Model Score Stability & Anti-Overwrite Synchronization', () => {
    it('rejects stale generations, out-of-order sequences, older timestamps, and rolling previews once a rep is locked', () => {
      let snap = createInitialRehab246StabilitySnapshot(2);

      // Lock Rep 1 at t = 2000ms
      const rep1 = applyRehab246EvaluationUpdate(snap, {
        generation: 2,
        expectedGeneration: 2,
        evaluationSeq: 1,
        evaluatedRepIndex: 1,
        source: 'rep_locked',
        evaluatedTimestampMs: 2000,
        evaluatedFrameStartMs: 1100,
        evaluatedFrameEndMs: 2000,
        correctnessProbability: 0.96,
        correctnessPercent: 96.0,
        prediction: 'correct',
        lockedFormScore: 95,
        lastAccepted: true,
        lastLatencyMs: 2,
      });
      expect(rep1.applied).toBe(true);
      snap = rep1.next;

      // Delayed rolling preview arriving 2 seconds later MUST NOT overwrite locked Rep 1
      const rollingOverwrite = applyRehab246EvaluationUpdate(snap, {
        generation: 2,
        expectedGeneration: 2,
        evaluationSeq: 2,
        evaluatedRepIndex: null,
        source: 'live_preview',
        evaluatedTimestampMs: 4200,
        evaluatedFrameStartMs: 2200,
        evaluatedFrameEndMs: 4200,
        correctnessProbability: 0.21,
        correctnessPercent: 21.0,
        prediction: 'incorrect',
        lockedFormScore: null,
        lastAccepted: null,
        lastLatencyMs: 2,
      });
      expect(rollingOverwrite.applied).toBe(false);
      expect(rollingOverwrite.rejectReason).toBe('LOCKED_REP_IMMUTABLE');
      expect(rollingOverwrite.next.prediction).toBe('correct');
      expect(rollingOverwrite.next.lockedFormScore).toBe(95);

      // Delayed older timestamp rep evaluation MUST be discarded
      const staleTs = applyRehab246EvaluationUpdate(snap, {
        generation: 2,
        expectedGeneration: 2,
        evaluationSeq: 3,
        evaluatedRepIndex: 2,
        source: 'rep_locked',
        evaluatedTimestampMs: 1800,
        evaluatedFrameStartMs: 1000,
        evaluatedFrameEndMs: 1800,
        correctnessProbability: 0.15,
        correctnessPercent: 15.0,
        prediction: 'incorrect',
        lockedFormScore: 60,
        lastAccepted: false,
        lastLatencyMs: 3,
      });
      expect(staleTs.applied).toBe(false);
      expect(staleTs.rejectReason).toBe('STALE_TIMESTAMP');

      // Stale generation (previous exercise/session) MUST be discarded
      const staleGen = applyRehab246EvaluationUpdate(snap, {
        generation: 1,
        expectedGeneration: 2,
        evaluationSeq: 4,
        evaluatedRepIndex: 2,
        source: 'rep_locked',
        evaluatedTimestampMs: 5000,
        evaluatedFrameStartMs: 4000,
        evaluatedFrameEndMs: 5000,
        correctnessProbability: 0.1,
        correctnessPercent: 10.0,
        prediction: 'incorrect',
        lockedFormScore: 50,
        lastAccepted: false,
        lastLatencyMs: 2,
      });
      expect(staleGen.applied).toBe(false);
      expect(staleGen.rejectReason).toBe('STALE_GENERATION');

      // Duplicate attempt index for Rep 1 MUST be discarded
      const duplicateRep = applyRehab246EvaluationUpdate(snap, {
        generation: 2,
        expectedGeneration: 2,
        evaluationSeq: 5,
        evaluatedRepIndex: 1,
        source: 'rep_locked',
        evaluatedTimestampMs: 5100,
        evaluatedFrameStartMs: 1100,
        evaluatedFrameEndMs: 2000,
        correctnessProbability: 0.3,
        correctnessPercent: 30.0,
        prediction: 'incorrect',
        lockedFormScore: 70,
        lastAccepted: false,
        lastLatencyMs: 2,
      });
      expect(duplicateRep.applied).toBe(false);
      expect(duplicateRep.rejectReason).toBe('DUPLICATE_OR_OLDER_REP');

      // Strictly newer Rep 2 at t = 6000ms applies cleanly
      const rep2 = applyRehab246EvaluationUpdate(snap, {
        generation: 2,
        expectedGeneration: 2,
        evaluationSeq: 6,
        evaluatedRepIndex: 2,
        source: 'rep_locked',
        evaluatedTimestampMs: 6000,
        evaluatedFrameStartMs: 4800,
        evaluatedFrameEndMs: 6000,
        correctnessProbability: 0.92,
        correctnessPercent: 92.0,
        prediction: 'correct',
        lockedFormScore: 98,
        lastAccepted: true,
        lastLatencyMs: 1,
      });
      expect(rep2.applied).toBe(true);
      expect(rep2.next.evaluatedRepIndex).toBe(2);
      expect(rep2.next.lockedFormScore).toBe(98);
    });

    it('keeps completed Leg Abduction (Ex4) evaluation immutable across 6+ seconds of subsequent rest frames and never flashes incorrect mid-rep', async () => {
      const legAbd = makeExercise(6, 50);
      let latestHook!: ReturnType<typeof usePoseTracking>;

      const Harness: React.FC = () => {
        latestHook = usePoseTracking({
          exercise: legAbd,
          poseSource: 'MediaPipe',
          language: 'en',
          sessionId: 'sess-stability-ex4',
          onnxInferenceIntervalMs: 500,
          selectedWorkingSide: 'left',
          workingSideConfirmed: true,
        });
        return null;
      };

      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(<Harness />);
      });

      const observedMidRepLiveScores: number[] = [];
      let midRepPredictions: Array<string | null> = [];

      // Feed 25 frames of a clean Leg Abduction rep reaching 50° target (flushing state per frame)
      for (let i = 0; i < 25; i++) {
        const deg = Math.round(52 * Math.sin((Math.PI * i) / 24));
        const ts = 1000 + i * 50;
        const f = makeLegAbductionFrame(deg, i, ts);
        await act(async () => {
          await latestHook.ingestCameraPoseCandidates(
            [makeCandidate(f)],
            0.82,
            0.88,
            ts,
          );
        });
        if (i >= 4 && i <= 20) {
          if (latestHook.rehab246State.liveFormScore !== null) {
            observedMidRepLiveScores.push(latestHook.rehab246State.liveFormScore);
          }
          midRepPredictions.push(latestHook.rehab246State.prediction);
        }
      }

      // Clean rep MUST NOT temporarily flash incorrect mid-rep
      expect(midRepPredictions.every(p => p !== 'incorrect')).toBe(true);
      expect(observedMidRepLiveScores.length).toBeGreaterThan(0);
      expect(Math.min(...observedMidRepLiveScores)).toBeGreaterThanOrEqual(90);

      // Immediately after rep completion: accepted once and locked
      expect(latestHook.ruleState.repCount).toBe(1);
      expect(latestHook.ruleState.rejectedCount).toBe(0);
      expect(latestHook.rehab246State.isRepResultLocked).toBe(true);
      expect(latestHook.rehab246State.evaluatedRepIndex).toBe(1);
      expect(latestHook.rehab246State.lockedFormScore).toBeGreaterThanOrEqual(90);
      const lockedSnapshot = {
        prob: latestHook.rehab246State.correctnessProbability,
        pct: latestHook.rehab246State.correctnessPercent,
        pred: latestHook.rehab246State.prediction,
        score: latestHook.rehab246State.lockedFormScore,
        displayed: latestHook.rehab246State.displayedFormScore,
        evalSeq: latestHook.rehab246State.evaluationSeq,
        updatedAt: latestHook.rehab246State.lastUpdatedAtMs,
      };
      expect(lockedSnapshot.prob).not.toBeNull();

      // Feed 150 idle standing frames spanning 6 full seconds (12x onnxInferenceIntervalMs!)
      await act(async () => {
        for (let i = 0; i < 150; i++) {
          const ts = 3000 + i * 40;
          const restFrame = makeLegAbductionFrame(2, 100 + i, ts);
          await latestHook.ingestCameraPoseCandidates(
            [makeCandidate(restFrame)],
            0.82,
            0.88,
            ts,
          );
        }
      });

      // ZERO retrospective mutation allowed after 6 seconds!
      expect(latestHook.rehab246State.correctnessProbability).toBe(lockedSnapshot.prob);
      expect(latestHook.rehab246State.correctnessPercent).toBe(lockedSnapshot.pct);
      expect(latestHook.rehab246State.prediction).toBe(lockedSnapshot.pred);
      expect(latestHook.rehab246State.lockedFormScore).toBe(lockedSnapshot.score);
      expect(latestHook.rehab246State.displayedFormScore).toBe(lockedSnapshot.displayed);
      expect(latestHook.rehab246State.evaluationSeq).toBe(lockedSnapshot.evalSeq);
      expect(latestHook.rehab246State.lastUpdatedAtMs).toBe(lockedSnapshot.updatedAt);
      expect(latestHook.ruleState.repCount).toBe(1);
      expect(latestHook.repetitionMetrics.length).toBe(1);
      expect(latestHook.repetitionMetrics[0].is_accepted).toBe(true);

      await act(async () => {
        renderer.unmount();
      });
    });
  });

  describe('2. Strict 90-100% Acceptance Counter & Separate Retry Counter (Ex 6, 7, 9)', () => {
    it('enforces exact 90% acceptance threshold (89% rejected; 90% and 100% accepted; violations always rejected)', () => {
      expect(REHAB246_MIN_ACCEPTANCE_FORM_SCORE).toBe(90);

      expect(
        isRehab246RepetitionAccepted({
          formScore: 89,
          violations: [],
          validPeakObserved: true,
        }),
      ).toBe(false);

      expect(
        isRehab246RepetitionAccepted({
          formScore: 90,
          violations: [],
          validPeakObserved: true,
        }),
      ).toBe(true);

      expect(
        isRehab246RepetitionAccepted({
          formScore: 100,
          violations: [],
          validPeakObserved: true,
        }),
      ).toBe(true);

      // Shallow ROM (70% of therapist target) scores < 90% and is NEVER artificially boosted to 90%
      const shallowScore = computeRehab246RepetitionFormScore({
        exerciseId: 7,
        peakAngleDeg: 63,
        targetAngleDeg: 90,
        postureStats: createInitialRehab246CyclePostureStats(),
        violations: [],
        validPeakObserved: true,
        directionReversals: 0,
      });
      expect(shallowScore).toBeLessThan(90);
      expect(
        isRehab246RepetitionAccepted({
          formScore: shallowScore,
          violations: [],
          validPeakObserved: true,
        }),
      ).toBe(false);

      // Full ROM + clean posture scores 100%
      const cleanScore = computeRehab246RepetitionFormScore({
        exerciseId: 7,
        peakAngleDeg: 90,
        targetAngleDeg: 90,
        postureStats: createInitialRehab246CyclePostureStats(),
        violations: [],
        validPeakObserved: true,
        directionReversals: 0,
      });
      expect(cleanScore).toBe(100);
    });

    it('Leg Abduction (Ex4 #6): accepts 90-100% clean rep once; rejects shallow (<90%) & bent-knee reps into separate retry counter', () => {
      const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === 6)!;
      const therapistTarget = 50;
      let state = createInitialRuleEngineState(1, 6);

      // Attempt 1 (Labelled INCORRECT - shallow 35° / 50° -> 70% ROM -> score < 90%): REJECTED
      const shallowAngles = [2, 18, 35, 18, 3];
      let completed1: ReturnType<typeof processFrameWithRuleEngine>['completedRepetition'] = null;
      shallowAngles.forEach((deg, idx) => {
        const f = makeLegAbductionFrame(deg, idx + 1, (idx + 1) * 200);
        const out = processFrameWithRuleEngine(state, f, ex, therapistTarget, readyGateFor(f, 6), 12, { workingSide: 'left' });
        state = out.state;
        if (out.completedRepetition) completed1 = out.completedRepetition;
      });
      expect(completed1).not.toBeNull();
      expect(completed1!.isAccepted).toBe(false);
      expect(completed1!.ruleFormScore).toBeLessThan(90);
      expect(state.repCount).toBe(0);
      expect(state.rejectedCount).toBe(1);

      // Attempt 2 (Labelled INCORRECT - bent knee at 48°): REJECTED
      const bentAngles = [2, 24, 48, 24, 3];
      bentAngles.forEach((deg, idx) => {
        const f = makeLegAbductionFrame(deg, idx + 20, (idx + 20) * 200, {
          bentKnee: deg >= 24,
        });
        state = processFrameWithRuleEngine(state, f, ex, therapistTarget, readyGateFor(f, 6), 12, { workingSide: 'left' }).state;
      });
      expect(state.repCount).toBe(0);
      expect(state.rejectedCount).toBe(2);

      // Attempt 3 (Labelled CORRECT - straight leg reaching 50° therapist target): ACCEPTED ONCE
      const cleanAngles = [2, 26, 50, 26, 3];
      let acceptedCompletions = 0;
      let lastCompleted: ReturnType<typeof processFrameWithRuleEngine>['completedRepetition'] = null;
      cleanAngles.forEach((deg, idx) => {
        const f = makeLegAbductionFrame(deg, idx + 40, (idx + 40) * 200);
        const out = processFrameWithRuleEngine(state, f, ex, therapistTarget, readyGateFor(f, 6), 12, { workingSide: 'left' });
        state = out.state;
        if (out.completedRepetition?.isAccepted) {
          acceptedCompletions += 1;
          lastCompleted = out.completedRepetition;
        }
      });
      expect(acceptedCompletions).toBe(1);
      expect(lastCompleted!.ruleFormScore).toBeGreaterThanOrEqual(90);
      expect(lastCompleted!.ruleFormScore).toBeLessThanOrEqual(100);
      expect(state.repCount).toBe(1);
      expect(state.rejectedCount).toBe(2);
    });

    it('Squat (Ex6 #7): rejects shallow (<90%) & trunk-lean squats; counts clean 90° squat exactly once', () => {
      const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === 7)!;
      const therapistTarget = 90;
      let state = createInitialRuleEngineState(1, 7);

      // Attempt 1 (Labelled INCORRECT - shallow 64° / 90° -> < 90% form score): REJECTED
      [0, 35, 64, 32, 4].forEach((deg, idx) => {
        const f = makeSquatFrame(deg, idx + 1, (idx + 1) * 250);
        state = processFrameWithRuleEngine(state, f, ex, therapistTarget, readyGateFor(f, 7), 10).state;
      });
      expect(state.repCount).toBe(0);
      expect(state.rejectedCount).toBe(1);

      // Attempt 2 (Labelled INCORRECT - excessive trunk lean at 90°): REJECTED
      [0, 45, 92, 45, 4].forEach((deg, idx) => {
        const f = makeSquatFrame(deg, idx + 20, (idx + 20) * 250, {
          trunkLean: deg >= 45,
        });
        state = processFrameWithRuleEngine(state, f, ex, therapistTarget, readyGateFor(f, 7), 10).state;
      });
      expect(state.repCount).toBe(0);
      expect(state.rejectedCount).toBe(2);

      // Attempt 3 (Labelled CORRECT - clean 92° squat): ACCEPTED ONCE
      let completed: ReturnType<typeof processFrameWithRuleEngine>['completedRepetition'] = null;
      for (const [idx, deg] of [0, 45, 92, 45, 4].entries()) {
        const f = makeSquatFrame(deg, idx + 40, (idx + 40) * 250);
        const out = processFrameWithRuleEngine(state, f, ex, therapistTarget, readyGateFor(f, 7), 10);
        state = out.state;
        if (out.completedRepetition) completed = out.completedRepetition;
      }
      expect(completed).not.toBeNull();
      expect(completed!.isAccepted).toBe(true);
      expect(completed!.ruleFormScore).toBeGreaterThanOrEqual(90);
      expect(state.repCount).toBe(1);
      expect(state.rejectedCount).toBe(2);
    });

    it('Forward Lunge (Ex5 #9): rejects shallow (<90%) & trunk-lean lunges; counts clean lunge once; session summary keeps accepted reps separate from retries', async () => {
      const lungeEx = makeExercise(9, 95);
      let latestHook!: ReturnType<typeof usePoseTracking>;

      const Harness: React.FC = () => {
        latestHook = usePoseTracking({
          exercise: lungeEx,
          poseSource: 'MediaPipe',
          language: 'en',
          sessionId: 'sess-lunge-counter',
          onnxInferenceIntervalMs: 500,
          selectedWorkingSide: 'left',
          workingSideConfirmed: true,
        });
        return null;
      };

      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(<Harness />);
      });

      // Attempt 1 (Labelled INCORRECT - excessive trunk lean): REJECTED
      await act(async () => {
        for (const [idx, d] of [0, 0.45, 1.0, 0.45, 0.02].entries()) {
          const ts = 1000 + idx * 250;
          const f = makeForwardLungeFrame(d, idx + 1, ts, { trunkLean: d >= 0.45 });
          await latestHook.ingestCameraPoseCandidates([makeCandidate(f)], 0.85, 0.9, ts);
        }
      });
      expect(latestHook.ruleState.repCount).toBe(0);
      expect(latestHook.ruleState.rejectedCount).toBe(1);

      // Attempt 2 (Labelled CORRECT - clean 90° front-knee lunge): ACCEPTED
      await act(async () => {
        for (const [idx, d] of [0, 0.45, 1.0, 0.45, 0.02].entries()) {
          const ts = 3000 + idx * 250;
          const f = makeForwardLungeFrame(d, idx + 20, ts, { trunkLean: false });
          await latestHook.ingestCameraPoseCandidates([makeCandidate(f)], 0.85, 0.9, ts);
        }
      });
      expect(latestHook.ruleState.repCount).toBe(1);
      expect(latestHook.ruleState.rejectedCount).toBe(1);
      expect(latestHook.rehab246State.lockedFormScore).toBeGreaterThanOrEqual(90);

      // Session summary must report ONLY accepted reps (1), NOT total attempts (2)
      const report = latestHook.buildSessionAssessmentReport(1);
      expect(report.completed_reps).toBe(1);
      expect(report.incomplete_reps).toBe(1);
      const summary = sessionService.buildLocalSessionSummary({
        sessionId: 'sess-lunge-counter',
        exercise: lungeEx,
        startedAt: new Date(1000).toISOString(),
        completedAt: new Date(5000).toISOString(),
        setsCompleted: 1,
        postSessionPain: 1,
        repetitionMetrics: latestHook.repetitionMetrics,
        detectedViolations: latestHook.ruleState.allViolations,
        assessmentReport: report,
      });
      expect(summary.rep_count).toBe(1);

      await act(async () => {
        renderer.unmount();
      });
    });
  });

  describe('3. Physiotherapist-Defined Angle Visualization on LiveSkeletonOverlay (Ex 6, 7, 9 Only)', () => {
    it('renders arc, connecting lines, joint markers, and therapist target angle for Ex 6, 7, 9 and highlights target reached', async () => {
      // Case A: Leg Abduction (Ex 6) with custom therapist target = 50°
      // Sub-target frame (30° < 50°): cyan progressing state
      const legSubFrame = makeLegAbductionFrame(30, 1, 1000);
      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(
          <LiveSkeletonOverlay
            frame={legSubFrame}
            containerWidth={390}
            containerHeight={844}
            bypassFilter={true}
            angleOverlayConfig={{
              exerciseId: 6,
              targetAngleDeg: 50,
              preferredSide: 'left',
              language: 'en',
            }}
          />,
        );
      });
      let root = renderer.root;
      expect(root.findByProps({ testID: 'rehab246-angle-arc' }).props.stroke).toBe('#38BDF8');
      expect(root.findByProps({ testID: 'rehab246-angle-ray-a' })).toBeTruthy();
      expect(root.findByProps({ testID: 'rehab246-angle-ray-b' })).toBeTruthy();
      expect(root.findByProps({ testID: 'rehab246-angle-target-guide' })).toBeTruthy();
      expect(root.findByProps({ testID: 'rehab246-angle-vertex-marker' })).toBeTruthy();
      expect(
        String(root.findByProps({ testID: 'rehab246-angle-label-value' }).props.children),
      ).toContain('/ 50°');
      expect(
        String(root.findByProps({ testID: 'rehab246-angle-label-status' }).props.children),
      ).toBe('Target 50°');

      // Target-reached frame (52° >= 50°): emerald green Target Reached state!
      const legReachedFrame = makeLegAbductionFrame(52, 2, 1040);
      await act(async () => {
        renderer.update(
          <LiveSkeletonOverlay
            frame={legReachedFrame}
            containerWidth={390}
            containerHeight={844}
            bypassFilter={true}
            angleOverlayConfig={{
              exerciseId: 6,
              targetAngleDeg: 50,
              preferredSide: 'left',
              language: 'en',
            }}
          />,
        );
      });
      root = renderer.root;
      expect(root.findByProps({ testID: 'rehab246-angle-arc' }).props.stroke).toBe('#10B981');
      expect(
        String(root.findByProps({ testID: 'rehab246-angle-label-value' }).props.children),
      ).toContain('✓');
      expect(
        String(root.findByProps({ testID: 'rehab246-angle-label-status' }).props.children),
      ).toBe('Target Reached ✓');

      await act(async () => {
        renderer.unmount();
      });

      // Case B: Squat (Ex 7) with custom therapist target = 85° (target reached at 90°)
      const squatFrame = makeSquatFrame(90, 3, 1080);
      await act(async () => {
        renderer = TestRenderer.create(
          <LiveSkeletonOverlay
            frame={squatFrame}
            containerWidth={390}
            containerHeight={844}
            bypassFilter={true}
            angleOverlayConfig={{
              exerciseId: 7,
              targetAngleDeg: 85,
              preferredSide: 'bilateral',
              language: 'en',
            }}
          />,
        );
      });
      root = renderer.root;
      expect(root.findByProps({ testID: 'rehab246-angle-arc' }).props.stroke).toBe('#10B981');
      expect(
        String(root.findByProps({ testID: 'rehab246-angle-label-value' }).props.children),
      ).toContain('/ 85°');
      await act(async () => {
        renderer.unmount();
      });

      // Case C: Forward Lunge (Ex 9) with custom therapist target = 90° in Urdu
      const lungeFrame = makeForwardLungeFrame(1.0, 4, 1120);
      await act(async () => {
        renderer = TestRenderer.create(
          <LiveSkeletonOverlay
            frame={lungeFrame}
            containerWidth={390}
            containerHeight={844}
            bypassFilter={true}
            angleOverlayConfig={{
              exerciseId: 9,
              targetAngleDeg: 80,
              preferredSide: 'left',
              language: 'ur',
            }}
          />,
        );
      });
      root = renderer.root;
      expect(root.findByProps({ testID: 'rehab246-angle-arc' }).props.stroke).toBe('#10B981');
      expect(
        String(root.findByProps({ testID: 'rehab246-angle-label-status' }).props.children),
      ).toBe('ہدف مکمل ✓');
      await act(async () => {
        renderer.unmount();
      });
    });

    it('calculates 3D joint angles when MediaPipe z-depth landmarks are present and returns null for all 9 non-REHAB24-6 exercises', () => {
      // 3D frontal squat where x,y look straight vertically but knee moves forward in -z
      const squat3d = makeFrame(1, {
        left_hip: { x: 0.55, y: 0.52, z: 0.0 },
        left_knee: { x: 0.55, y: 0.72, z: -0.22 },
        left_ankle: { x: 0.55, y: 0.90, z: 0.0 },
        right_hip: { x: 0.45, y: 0.52, z: 0.0 },
        right_knee: { x: 0.45, y: 0.72, z: -0.22 },
        right_ankle: { x: 0.45, y: 0.90, z: 0.0 },
      });
      const smoothed = Object.fromEntries(
        REHAB246_17_JOINT_ORDER.map(j => [
          j,
          {
            x: squat3d.joints[j].x,
            y: squat3d.joints[j].y,
            confidence: squat3d.joints[j].confidence,
            isMissing: false,
            isInterpolated: false,
          },
        ]),
      ) as Record<Joint17Name, { x: number; y: number; confidence: number; isMissing: boolean; isInterpolated: boolean }>;
      const screenPts = Object.fromEntries(
        REHAB246_17_JOINT_ORDER.map(j => [
          j,
          { x: squat3d.joints[j].x * 390, y: squat3d.joints[j].y * 844 },
        ]),
      ) as Record<Joint17Name, { x: number; y: number }>;

      const geom3d = computeRehab246AngleOverlayGeometry({
        exerciseId: 7,
        frame: squat3d,
        smoothedJoints: smoothed,
        screenPoints: screenPts,
        targetAngleDeg: 90,
        viewportWidth: 390,
        viewportHeight: 844,
      });
      expect(geom3d).not.toBeNull();
      // With z = -0.22 forward knee projection, 3D flexion excursion must be > 75° (whereas 2D would be 0°!)
      expect(geom3d!.currentAngleDeg).toBeGreaterThanOrEqual(75);

      // All 9 non-REHAB24-6 exercises MUST strictly return null (untouched)
      for (const nonRehab246Id of [1, 2, 3, 4, 5, 8, 10, 11, 12]) {
        const res = computeRehab246AngleOverlayGeometry({
          exerciseId: nonRehab246Id,
          frame: squat3d,
          smoothedJoints: smoothed,
          screenPoints: screenPts,
          targetAngleDeg: 90,
          viewportWidth: 390,
          viewportHeight: 844,
        });
        expect(res).toBeNull();
      }
    });
  });
});
