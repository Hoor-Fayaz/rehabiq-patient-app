import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { REHAB246_17_JOINT_ORDER } from '../src/services/ai/rehab246ModelConfig';
import {
  applyRehab246EvaluationUpdate,
  createInitialRehab246CyclePostureStats,
  createInitialRehab246StabilitySnapshot,
  evaluateRehab246AttemptDecision,
} from '../src/services/ai/rehab246Evaluation';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import { evaluateCaptureQualityGate } from '../src/services/pose/qualityGate';
import { sessionService } from '../src/services/sessions/sessionService';
import { usePoseTracking } from '../src/hooks/usePoseTracking';
import {
  CaptureQualityStatus,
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
    },
  };
});

function makeFrame(
  frameIndex: number,
  overrides: Partial<Record<Joint17Name, Partial<Joint17Point>>> = {},
  options?: { timestampMs?: number; personId?: string; defaultConfidence?: number },
): NormalizedPoseFrame {
  const defaultConf = options?.defaultConfidence ?? 0.92;
  const base: Record<Joint17Name, [number, number]> = {
    nose: [0.5, 0.14],
    left_eye: [0.52, 0.12],
    right_eye: [0.48, 0.12],
    left_ear: [0.54, 0.14],
    right_ear: [0.46, 0.14],
    left_shoulder: [0.56, 0.26],
    right_shoulder: [0.44, 0.26],
    left_elbow: [0.60, 0.40],
    right_elbow: [0.40, 0.40],
    left_wrist: [0.62, 0.52],
    right_wrist: [0.38, 0.52],
    left_hip: [0.54, 0.52],
    right_hip: [0.46, 0.52],
    left_knee: [0.54, 0.72],
    right_knee: [0.46, 0.72],
    left_ankle: [0.54, 0.90],
    right_ankle: [0.46, 0.90],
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
    timestampMs: options?.timestampMs ?? frameIndex * 33,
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
  appId: 6 | 7 | 9,
  therapistTargetDeg: number,
  prescribedReps: number = 12,
): ExerciseWithAssignment {
  const def = FIXED_12_EXERCISES.find(e => e.exercise_id === appId)!;
  return {
    ...def,
    isUnlocked: true,
    assignment: {
      assignment_id: `assign-test-${appId}`,
      patient_id: 'patient-ayesha-01',
      exercise_id: appId,
      target_range: therapistTargetDeg,
      prescribed_sets: 3,
      prescribed_reps: prescribedReps,
      status: 'unlocked',
    },
  };
}

function readyGate(frame: NormalizedPoseFrame, appId: number): CaptureQualityStatus {
  const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === appId)!;
  return evaluateCaptureQualityGate(frame, ex, {
    brightness: 0.8,
    sharpness: 0.88,
    detectedPeopleCount: 1,
    patientSelected: true,
    selectedPersonId: frame.personId,
    consecutiveMissingRequiredFrames: 0,
  });
}

function unavailableGate(): CaptureQualityStatus {
  return {
    isReady: false,
    framingPassed: false,
    distancePassed: false,
    lightingPassed: true,
    requiredJointsVisible: false,
    missingRequiredJoints: ['left_ankle'],
    multiplePeopleDetected: false,
    patientSelected: true,
    selectedPersonId: 'patient-1',
    trackingLost: true,
    prolongedGapDetected: true,
    guidanceMessageEn: 'Your feet are outside the frame — step back so your feet are visible.',
    guidanceMessageUr: 'آپ کے پاؤں فریم سے باہر ہیں — پیچھے ہٹیں۔',
  };
}

// Screenshot-accurate pose generators for the 3 REHAB24-6 exercises
function squatFrame(
  kneeExcursionDeg: number,
  idx: number,
  ts: number,
  opts?: { trunkDeg?: number; sideProfile?: boolean },
): NormalizedPoseFrame {
  const clamped = Math.min(135, Math.max(0, kneeExcursionDeg));
  const halfRad = ((clamped / 2) * Math.PI) / 180;
  const seg = 0.18;
  const kx = seg * Math.sin(halfRad);
  const segDy = seg * Math.cos(halfRad);
  const kneeY = 0.72;
  const hipY = kneeY - segDy;
  const ankleY = kneeY + segDy;
  const trunkRad = ((opts?.trunkDeg ?? 10) * Math.PI) / 180;
  const torsoLen = 0.26;
  const shDx = torsoLen * Math.sin(trunkRad);
  const shDy = torsoLen * Math.cos(trunkRad);
  const hipHalfW = opts?.sideProfile ? 0.02 : 0.05;

  return makeFrame(
    idx,
    {
      nose: { x: 0.50 + shDx, y: hipY - shDy - 0.10 },
      left_shoulder: { x: 0.50 + hipHalfW + shDx, y: hipY - shDy },
      right_shoulder: { x: 0.50 - hipHalfW + shDx, y: hipY - shDy },
      left_hip: { x: 0.50 + hipHalfW, y: hipY },
      right_hip: { x: 0.50 - hipHalfW, y: hipY },
      left_knee: { x: 0.50 + hipHalfW + kx, y: kneeY },
      right_knee: { x: 0.50 - hipHalfW + kx, y: kneeY },
      left_ankle: { x: 0.50 + hipHalfW, y: ankleY },
      right_ankle: { x: 0.50 - hipHalfW, y: ankleY },
    },
    { timestampMs: ts },
  );
}

function legAbductionFrame(
  abductionDeg: number,
  idx: number,
  ts: number,
  opts?: { trunkDeg?: number; bentKnee?: boolean },
): NormalizedPoseFrame {
  const rad = (abductionDeg * Math.PI) / 180;
  const hipX = 0.55;
  const hipY = 0.52;
  const kneeX = hipX + 0.20 * Math.sin(rad);
  const kneeY = hipY + 0.20 * Math.cos(rad);
  const ankleX = opts?.bentKnee ? kneeX - 0.06 : hipX + 0.38 * Math.sin(rad);
  const ankleY = opts?.bentKnee ? kneeY + 0.16 : hipY + 0.38 * Math.cos(rad);
  const trunkRad = ((opts?.trunkDeg ?? 4) * Math.PI) / 180;
  const shShift = -0.26 * Math.sin(trunkRad);

  return makeFrame(
    idx,
    {
      nose: { x: 0.50 + shShift, y: 0.14 },
      left_shoulder: { x: 0.56 + shShift, y: 0.26 },
      right_shoulder: { x: 0.44 + shShift, y: 0.26 },
      left_hip: { x: hipX, y: hipY },
      right_hip: { x: 0.45, y: hipY },
      left_knee: { x: kneeX, y: kneeY },
      left_ankle: { x: ankleX, y: ankleY },
    },
    { timestampMs: ts },
  );
}

function lungeFrame(
  frontExcursionDeg: number,
  idx: number,
  ts: number,
  opts?: { trunkDeg?: number; kneePastToesFactor?: number },
): NormalizedPoseFrame {
  const clamped = Math.min(120, Math.max(0, frontExcursionDeg));
  const depth = clamped / 95;
  const rad = ((180 - clamped) * Math.PI) / 180;
  const kneeX = 0.52 + (opts?.kneePastToesFactor ?? 0.18) * depth;
  const kneeY = 0.70;
  const ankleX = 0.52 + 0.16 * depth;
  const ankleY = 0.90;
  // Place left_hip so angle(left_hip, left_knee, left_ankle) = 180 - clamped
  const shinAngle = Math.atan2(ankleY - kneeY, ankleX - kneeX);
  const thighAngle = shinAngle - rad;
  const thighLen = 0.20;
  const hipX = kneeX + thighLen * Math.cos(thighAngle);
  const hipY = kneeY + thighLen * Math.sin(thighAngle);
  const trunkRad = ((opts?.trunkDeg ?? 6) * Math.PI) / 180;
  const shX = hipX + 0.26 * Math.sin(trunkRad);
  const shY = hipY - 0.26 * Math.cos(trunkRad);

  return makeFrame(
    idx,
    {
      nose: { x: shX, y: shY - 0.10 },
      left_shoulder: { x: shX + 0.02, y: shY },
      right_shoulder: { x: shX - 0.02, y: shY },
      left_hip: { x: hipX, y: hipY },
      right_hip: { x: hipX - 0.04, y: hipY },
      left_knee: { x: kneeX, y: kneeY },
      left_ankle: { x: ankleX, y: ankleY },
      right_knee: { x: hipX - 0.04 - 0.02 * depth, y: hipY + 0.20 },
      right_ankle: { x: hipX - 0.04 - 0.16 * depth, y: 0.90 },
    },
    { timestampMs: ts },
  );
}

describe('REHAB24-6 Repetition State Machine — Comprehensive 12-Scenario Regression Suite', () => {
  it('Scenario 1 & 2: Screenshot-replayed full correct cycles (Squat 131°/90° w/ 41° trunk, Forward Lunge 107°/95° w/ 8° trunk, Standing Hip Abduction 9°->59°->9° w/ 20° counterbalance) all accept with 98-100% score and +1 rep each', () => {
    // A. Squat (Ex6 #7, target 90°): mirrors Screenshot 3 (side profile, deep 131° squat, 41° natural trunk lean)
    const sqEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 7)!;
    let sqState = createInitialRuleEngineState(1, 7);
    const sqAngles = [3, 10, 35, 72, 110, 131, 118, 82, 42, 16, 4];
    let sqCompleted: ReturnType<typeof processFrameWithRuleEngine>['completedRepetition'] = null;
    sqAngles.forEach((deg, i) => {
      const f = squatFrame(deg, i + 1, 1000 + i * 100, {
        trunkDeg: deg >= 90 ? 41 : Math.round((deg / 90) * 30),
        sideProfile: true,
      });
      const out = processFrameWithRuleEngine(sqState, f, sqEx, 90, readyGate(f, 7), 12);
      sqState = out.state;
      if (out.completedRepetition) sqCompleted = out.completedRepetition;
    });
    expect(sqCompleted).not.toBeNull();
    expect(sqCompleted!.isAccepted).toBe(true);
    expect(sqCompleted!.ruleFormScore).toBeGreaterThanOrEqual(98);
    expect(sqState.repCount).toBe(1);
    expect(sqState.rejectedCount).toBe(0);
    expect(sqState.debugTelemetry?.rehab246?.decision).toBe('ACCEPTED');
    expect(sqState.debugTelemetry?.rehab246?.targetReached).toBe(true);
    expect(sqState.debugTelemetry?.rehab246?.returnDetected).toBe(true);
    expect(sqState.debugTelemetry?.rehab246?.cycleCompleted).toBe(true);

    // B. Forward Lunge (Ex5 #9, target 95°): mirrors Screenshot 11 (107° peak, 8° upright trunk, knee over midfoot)
    const flEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 9)!;
    let flState = createInitialRuleEngineState(1, 9);
    const flAngles = [5, 14, 38, 72, 107, 94, 60, 28, 12];
    let flCompleted: ReturnType<typeof processFrameWithRuleEngine>['completedRepetition'] = null;
    flAngles.forEach((deg, i) => {
      const f = lungeFrame(deg, i + 1, 2000 + i * 120, { trunkDeg: 8 });
      const out = processFrameWithRuleEngine(flState, f, flEx, 95, readyGate(f, 9), 12, { workingSide: 'left' });
      flState = out.state;
      if (out.completedRepetition) flCompleted = out.completedRepetition;
    });
    expect(flCompleted).not.toBeNull();
    expect(flCompleted!.isAccepted).toBe(true);
    expect(flCompleted!.ruleFormScore).toBeGreaterThanOrEqual(98);
    expect(flState.repCount).toBe(1);
    expect(flState.rejectedCount).toBe(0);

    // C. Standing Hip Abduction (Ex4 #6, target 50°): mirrors Screenshot 8 & 9 (9° -> 59° -> 9° w/ 20° counterbalance)
    const laEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 6)!;
    let laState = createInitialRuleEngineState(1, 6);
    const laAngles = [9, 10, 22, 40, 59, 46, 28, 12, 9];
    let laCompleted: ReturnType<typeof processFrameWithRuleEngine>['completedRepetition'] = null;
    laAngles.forEach((deg, i) => {
      const f = legAbductionFrame(deg, i + 1, 3000 + i * 120, {
        trunkDeg: deg >= 45 ? 20 : 6,
      });
      const out = processFrameWithRuleEngine(laState, f, laEx, 50, readyGate(f, 6), 15, { workingSide: 'left' });
      laState = out.state;
      if (out.completedRepetition) laCompleted = out.completedRepetition;
    });
    expect(laCompleted).not.toBeNull();
    expect(laCompleted!.isAccepted).toBe(true);
    expect(laCompleted!.ruleFormScore).toBeGreaterThanOrEqual(96);
    expect(laState.repCount).toBe(1);
    expect(laState.rejectedCount).toBe(0);
  });

  it('Scenario 3: Complete movement cycle scoring 89% is REJECTED (rejectedCount +1, acceptedCount unchanged)', () => {
    const decision89 = evaluateRehab246AttemptDecision({
      exerciseId: 7,
      cycleCompleted: true,
      targetReached: true,
      landmarksReliable: true,
      peakAngleDeg: 90,
      targetAngleDeg: 90,
      postureStats: createInitialRehab246CyclePostureStats(),
      violations: [],
      directionReversals: 0,
      formScoreOverride: 89,
    });
    expect(decision89.decision).toBe('REJECTED');
    expect(decision89.meetsMinScore).toBe(false);
    expect(decision89.formScore).toBe(89);

    // End-to-end shallow squat (64° / 90°) completes cycle with < 90% score -> rejected only
    const sqEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 7)!;
    let state = createInitialRuleEngineState(1, 7);
    [4, 34, 64, 38, 6].forEach((deg, i) => {
      const f = squatFrame(deg, i + 1, 1000 + i * 200);
      state = processFrameWithRuleEngine(state, f, sqEx, 90, readyGate(f, 7), 12).state;
    });
    expect(state.repCount).toBe(0);
    expect(state.rejectedCount).toBe(1);
    expect(state.debugTelemetry?.rehab246?.decision).toBe('REJECTED');
    expect(state.debugTelemetry?.rehab246?.rejectionCode).toBe('TARGET_NOT_REACHED');
  });

  it('Scenario 4 & 5: Target reached WITHOUT returning AND partial movement with 100% score NEVER increment accepted count', () => {
    // Decision pipeline explicitly rejects incomplete cycle even with 100% score
    const partial100 = evaluateRehab246AttemptDecision({
      exerciseId: 9,
      cycleCompleted: false,
      targetReached: true,
      landmarksReliable: true,
      peakAngleDeg: 105,
      targetAngleDeg: 95,
      postureStats: createInitialRehab246CyclePostureStats(),
      violations: [],
      directionReversals: 0,
      formScoreOverride: 100,
    });
    expect(partial100.decision).toBe('REJECTED');
    expect(partial100.rejectionCode).toBe('INCOMPLETE_CYCLE');

    // Live FSM: user squats to 120° (Target Reached) and stays at bottom -> repCount MUST remain 0!
    const sqEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 7)!;
    let state = createInitialRuleEngineState(1, 7);
    [4, 36, 85, 115, 120, 118, 119].forEach((deg, i) => {
      const f = squatFrame(deg, i + 1, 1000 + i * 100);
      state = processFrameWithRuleEngine(state, f, sqEx, 90, readyGate(f, 7), 12).state;
    });
    expect(state.debugTelemetry?.rehab246?.targetReached).toBe(true);
    expect(state.debugTelemetry?.rehab246?.cycleCompleted).toBe(false);
    expect(state.repCount).toBe(0);

    // Standing-still micro-jitter (19° <-> 20° at 30fps for 60 frames) produces ZERO fake retries!
    let jitterState = createInitialRuleEngineState(1, 7);
    for (let i = 0; i < 60; i++) {
      const deg = i % 2 === 0 ? 19 : 21;
      const f = squatFrame(deg, i + 1, 5000 + i * 33);
      jitterState = processFrameWithRuleEngine(
        jitterState,
        f,
        sqEx,
        90,
        readyGate(f, 7),
        12,
      ).state;
    }
    expect(jitterState.repCount).toBe(0);
    expect(jitterState.rejectedCount).toBe(0);
  });

  it('Scenario 6 & 7: Brief tracking interruption within grace period recovers safely; sustained tracking loss aborts without false rep', () => {
    const sqEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 7)!;

    // A. Brief interruption (3 frames <= grace 6) mid-squat -> preserves attempt & accepts on return!
    let state = createInitialRuleEngineState(1, 7);
    const descent = [4, 36, 84, 110];
    let ts = 1000;
    descent.forEach((deg, i) => {
      ts += 100;
      const f = squatFrame(deg, i + 1, ts);
      state = processFrameWithRuleEngine(state, f, sqEx, 90, readyGate(f, 7), 12, {
        rehab246GraceFrames: 6,
      }).state;
    });
    const activeIdBeforeBlip = state.rehab246Tracker?.activeAttemptId;
    expect(activeIdBeforeBlip).not.toBeNull();

    // 3 unavailable frames (within grace = 6)
    for (let g = 0; g < 3; g++) {
      ts += 33;
      const f = squatFrame(110, 20 + g, ts);
      state = processFrameWithRuleEngine(state, f, sqEx, 90, unavailableGate(), 12, {
        rehab246GraceFrames: 6,
      }).state;
    }
    expect(state.rehab246Tracker?.activeAttemptId).toBe(activeIdBeforeBlip);
    expect(state.rehab246Tracker?.trackingQuality).toBe('GRACE(3/6)');

    // Tracking resumes -> patient rises back to standing -> ACCEPTED once!
    [70, 35, 6].forEach((deg, i) => {
      ts += 120;
      const f = squatFrame(deg, 30 + i, ts);
      state = processFrameWithRuleEngine(state, f, sqEx, 90, readyGate(f, 7), 12, {
        rehab246GraceFrames: 6,
      }).state;
    });
    expect(state.repCount).toBe(1);

    // B. Sustained tracking loss (> grace 4) -> safely aborts attempt to IDLE, NO false rep!
    let lostState = createInitialRuleEngineState(1, 7);
    let ts2 = 1000;
    [4, 36, 98].forEach((deg, i) => {
      ts2 += 100;
      const f = squatFrame(deg, i + 1, ts2);
      lostState = processFrameWithRuleEngine(lostState, f, sqEx, 90, readyGate(f, 7), 12, {
        rehab246GraceFrames: 4,
      }).state;
    });
    for (let g = 0; g < 6; g++) {
      ts2 += 33;
      const f = squatFrame(98, 20 + g, ts2);
      lostState = processFrameWithRuleEngine(lostState, f, sqEx, 90, unavailableGate(), 12, {
        rehab246GraceFrames: 4,
      }).state;
    }
    expect(lostState.rehab246Tracker?.phase).toBe('IDLE');
    expect(lostState.rehab246Tracker?.lastDecision).toBe('INCOMPLETE');
    // Returning to standing after sustained loss does NOT fabricate a counted rep
    ts2 += 120;
    const standAfterLoss = squatFrame(4, 50, ts2);
    lostState = processFrameWithRuleEngine(
      lostState,
      standAfterLoss,
      sqEx,
      90,
      readyGate(standAfterLoss, 7),
      12,
      { rehab246GraceFrames: 4 },
    ).state;
    expect(lostState.repCount).toBe(0);
    expect(lostState.rehab246Tracker?.phase).toBe('READY');
  });

  it('Scenario 8 & 9: Duplicate completion frame/timestamp increments only once; late older attempt inference cannot overwrite newer attempt', () => {
    const laEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 6)!;
    let state = createInitialRuleEngineState(1, 6);
    const seq = [6, 24, 54, 28];
    seq.forEach((deg, i) => {
      const f = legAbductionFrame(deg, i + 1, 1000 + i * 150);
      state = processFrameWithRuleEngine(state, f, laEx, 50, readyGate(f, 6), 15, { workingSide: 'left' }).state;
    });

    // Feed identical completion frame twice with same timestamp -> counts strictly ONCE
    const completionFrame = legAbductionFrame(6, 10, 2000);
    const out1 = processFrameWithRuleEngine(
      state,
      completionFrame,
      laEx,
      50,
      readyGate(completionFrame, 6),
      15,
      { workingSide: 'left' },
    );
    const out2 = processFrameWithRuleEngine(
      out1.state,
      completionFrame,
      laEx,
      50,
      readyGate(completionFrame, 6),
      15,
      { workingSide: 'left' },
    );
    expect(out1.completedRepetition?.isAccepted).toBe(true);
    expect(out2.completedRepetition).toBeNull();
    expect(out2.state.repCount).toBe(1);

    // Late inference from attempt #1 arriving after attempt #2 is locked -> rejected by guard
    let snap = createInitialRehab246StabilitySnapshot(1);
    snap = applyRehab246EvaluationUpdate(snap, {
      generation: 1,
      expectedGeneration: 1,
      evaluationSeq: 2,
      evaluatedRepIndex: 2,
      source: 'rep_locked',
      evaluatedTimestampMs: 5000,
      evaluatedFrameStartMs: 3800,
      evaluatedFrameEndMs: 5000,
      correctnessProbability: 0.96,
      correctnessPercent: 96,
      prediction: 'correct',
      lockedFormScore: 99,
      lastAccepted: true,
      lastLatencyMs: 2,
    }).next;

    const lateAttempt1 = applyRehab246EvaluationUpdate(snap, {
      generation: 1,
      expectedGeneration: 1,
      evaluationSeq: 3,
      evaluatedRepIndex: 1,
      source: 'rep_locked',
      evaluatedTimestampMs: 5200,
      evaluatedFrameStartMs: 1000,
      evaluatedFrameEndMs: 2000,
      correctnessProbability: 0.15,
      correctnessPercent: 15,
      prediction: 'incorrect',
      lockedFormScore: 55,
      lastAccepted: false,
      lastLatencyMs: 5,
    });
    expect(lateAttempt1.applied).toBe(false);
    expect(lateAttempt1.next.evaluatedRepIndex).toBe(2);
    expect(lateAttempt1.next.lockedFormScore).toBe(99);
  });

  it('Scenario 10, 11, & 12: Rejected -> Accepted -> Rejected -> Accepted consecutive reps preserve prior counts and UI counter matches persisted session counter', async () => {
    const squatEx = makeExercise(7, 90, 12);
    let latestHook!: ReturnType<typeof usePoseTracking>;

    const Harness: React.FC = () => {
      latestHook = usePoseTracking({
        exercise: squatEx,
        poseSource: 'MediaPipe',
        language: 'en',
        sessionId: 'sess-consecutive-verify',
      });
      return null;
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<Harness />);
    });

    let ts = 1000;
    let idx = 1;
    const feedCycle = async (angles: number[], trunkDeg: number) => {
      for (const deg of angles) {
        ts += 160;
        idx += 1;
        const f = squatFrame(deg, idx, ts, { trunkDeg, sideProfile: true });
        await act(async () => {
          await latestHook.ingestCameraPoseCandidates(
            [makeCandidate(f)],
            0.85,
            0.9,
            ts,
          );
        });
      }
      // 1 settling rest frame between cycles
      ts += 500;
      idx += 1;
      const rest = squatFrame(4, idx, ts, { trunkDeg: 4, sideProfile: true });
      await act(async () => {
        await latestHook.ingestCameraPoseCandidates(
          [makeCandidate(rest)],
          0.85,
          0.9,
          ts,
        );
      });
    };

    // 1. Rejected (shallow 60° / 90°)
    await feedCycle([4, 34, 60, 34, 5], 10);
    expect(latestHook.ruleState.repCount).toBe(0);
    expect(latestHook.ruleState.rejectedCount).toBe(1);

    // 2. Accepted (clean deep 110° / 90° with 38° natural torso)
    await feedCycle([4, 40, 110, 50, 5], 38);
    expect(latestHook.ruleState.repCount).toBe(1);
    expect(latestHook.ruleState.rejectedCount).toBe(1);

    // 3. Rejected (severe forward trunk collapse 56° > 48°) -> prior accepted rep MUST stay 1!
    await feedCycle([4, 40, 105, 50, 5], 56);
    expect(latestHook.ruleState.repCount).toBe(1);
    expect(latestHook.ruleState.rejectedCount).toBe(2);

    // 4. Consecutive Accepted #2 (clean 100° / 90°) -> increments to 2 without reset!
    await feedCycle([4, 40, 100, 50, 5], 30);
    expect(latestHook.ruleState.repCount).toBe(2);
    expect(latestHook.ruleState.rejectedCount).toBe(2);

    // UI counter and persisted session summary MUST match identically (2 accepted, 2 rejected)
    const report = latestHook.buildSessionAssessmentReport(1);
    const summary = sessionService.buildLocalSessionSummary({
      sessionId: 'sess-consecutive-verify',
      exercise: squatEx,
      startedAt: new Date(1000).toISOString(),
      completedAt: new Date(ts).toISOString(),
      setsCompleted: 1,
      postSessionPain: 1,
      repetitionMetrics: latestHook.repetitionMetrics,
      detectedViolations: latestHook.ruleState.allViolations,
      assessmentReport: report,
    });
    expect(report.completed_reps).toBe(2);
    expect(report.incomplete_reps).toBe(2);
    expect(summary.rep_count).toBe(latestHook.ruleState.repCount);
    expect(summary.rep_count).toBe(2);

    await act(async () => {
      renderer.unmount();
    });
  });
});
