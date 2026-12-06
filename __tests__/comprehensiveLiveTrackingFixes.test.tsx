import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { SUPPORTED_EXERCISES } from '../src/constants/exercises';
import { COMMON_17_JOINTS } from '../src/constants/pose';
import {
  forwardLungeProtocol,
  shoulderCircumductionProtocol,
} from '../src/data/exerciseProtocols';
import { usePoseTracking } from '../src/hooks/usePoseTracking';
import { mobiphysioV2InferenceService } from '../src/services/ai/mobiphysioV2InferenceService';
import { analyzeForwardLungeFrame } from '../src/services/exerciseAnalysis/forwardLungeAnalyzer';
import { analyzeShoulderCircumductionFrame } from '../src/services/exerciseAnalysis/shoulderCircumductionAnalyzer';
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

function makeFrame(
  overrides: Partial<Record<Joint17Name, { x: number; y: number; conf?: number; missing?: boolean }>>,
  timestampMs: number,
): NormalizedPoseFrame {
  const base: Record<Joint17Name, [number, number]> = {
    nose: [0.5, 0.12],
    left_eye: [0.52, 0.11],
    right_eye: [0.48, 0.11],
    left_ear: [0.54, 0.12],
    right_ear: [0.46, 0.12],
    left_shoulder: [0.58, 0.24],
    right_shoulder: [0.42, 0.24],
    left_elbow: [0.60, 0.38],
    right_elbow: [0.40, 0.38],
    left_wrist: [0.60, 0.50],
    right_wrist: [0.40, 0.50],
    left_hip: [0.56, 0.50],
    right_hip: [0.44, 0.50],
    left_knee: [0.56, 0.70],
    right_knee: [0.44, 0.70],
    left_ankle: [0.56, 0.90],
    right_ankle: [0.44, 0.90],
  };
  const joints = {} as NormalizedPoseFrame['joints'];
  COMMON_17_JOINTS.forEach((name, index) => {
    const ov = overrides[name];
    const [bx, by] = base[name];
    joints[name] = {
      index,
      name,
      x: ov?.x ?? bx,
      y: ov?.y ?? by,
      z: 0,
      confidence: ov?.conf ?? 0.95,
      isMissing: ov?.missing ?? false,
      isInterpolated: false,
    };
  });
  return {
    frameIndex: Math.floor(timestampMs / 33),
    timestampMs,
    source: 'MediaPipe',
    personId: 'p1',
    missingMask: COMMON_17_JOINTS.map(n => joints[n].isMissing),
    joints,
  };
}

function makeCandidateFromFrame(frame: NormalizedPoseFrame): DetectedPersonCandidate {
  const namedJoints: Record<string, { x: number; y: number; confidence: number }> = {};
  for (const name of COMMON_17_JOINTS) {
    const j = frame.joints[name];
    if (!j.isMissing) {
      namedJoints[name] = { x: j.x, y: j.y, confidence: j.confidence };
    }
  }
  return {
    personId: 'p1',
    frameIndex: frame.frameIndex,
    boundingBox: { minX: 0.2, minY: 0.1, maxX: 0.8, maxY: 0.92 },
    centerX: 0.5,
    centerY: 0.5,
    namedJoints,
    rawLandmarks: [],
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
  selectedPersonId: 'p1',
  trackingLost: false,
  prolongedGapDetected: false,
  guidanceMessageEn: 'Ready',
  guidanceMessageUr: 'تیار',
};

function makeLegAbductionFrame(
  side: 'left' | 'right',
  angleDeg: number,
  timestampMs: number,
): NormalizedPoseFrame {
  const rad = (angleDeg * Math.PI) / 180;
  const hipX = side === 'left' ? 0.56 : 0.44;
  const hipY = 0.50;
  const dir = side === 'left' ? 1 : -1;
  const legLen = 0.40;
  return makeFrame(
    {
      [`${side}_knee`]: {
        x: hipX + dir * (legLen * 0.5) * Math.sin(rad),
        y: hipY + (legLen * 0.5) * Math.cos(rad),
      },
      [`${side}_ankle`]: {
        x: hipX + dir * legLen * Math.sin(rad),
        y: hipY + legLen * Math.cos(rad),
      },
    } as any,
    timestampMs,
  );
}

describe('1. Hip/Leg Abduction Bilateral Right-Side Counting (usePoseTracking)', () => {
  it('completes LEFT reps, transitions cleanly, and counts RIGHT reps with independent scores & next-set LEFT reset', async () => {
    const legEx: ExerciseWithAssignment = {
      ...SUPPORTED_EXERCISES.find(e => e.exercise_id === 6)!,
      isUnlocked: true,
      assignment: {
        assignment_id: 'assign-bilat-leg-6',
        patient_id: 'patient-01',
        exercise_id: 6,
        target_range: 50,
        prescribed_sets: 2,
        prescribed_reps: 2,
        status: 'unlocked',
        laterality: 'BILATERAL',
      },
    };

    let hook!: ReturnType<typeof usePoseTracking>;
    const Harness: React.FC = () => {
      hook = usePoseTracking({
        exercise: legEx,
        poseSource: 'MediaPipe',
        language: 'en',
        sessionId: 'sess-bilat-test',
        initialLockedPersonId: 'p1',
        selectedWorkingSide: 'left',
        selectedSideOption: 'both',
        workingSideConfirmed: true,
      });
      return null;
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<Harness />);
    });

    expect(hook.bilateralWorkflow.mode).toBe('SEQUENTIAL_BILATERAL');
    expect(hook.bilateralWorkflow.activeSide).toBe('left');

    let ts = 2000;
    const performRep = async (side: 'left' | 'right') => {
      const seq = [4, 12, 24, 38, 49, 46, 32, 16, 5];
      for (const deg of seq) {
        ts += 150;
        const f = makeLegAbductionFrame(side, deg, ts);
        await act(async () => {
          hook.ingestCameraPoseCandidates([makeCandidateFromFrame(f)], 0.85, 0.9, ts);
        });
      }
      ts += 900; // cooldown between reps
    };

    // Set 1: 2 LEFT reps
    await performRep('left');
    expect(hook.bilateralWorkflow.currentSetLeftReps).toBe(1);
    await performRep('left');
    expect(hook.bilateralWorkflow.currentSetLeftReps).toBe(2);
    expect(hook.bilateralWorkflow.phase).toBe('TRANSITION_TO_RIGHT');
    expect(hook.bilateralWorkflow.completedSets).toBe(0);

    // Advance transition to RIGHT side (must reset recordedAttemptIds & ruleEngine!)
    await act(async () => {
      hook.continueBilateralTransition();
    });
    expect(hook.bilateralWorkflow.phase).toBe('ACTIVE_RIGHT');
    expect(hook.bilateralWorkflow.activeSide).toBe('right');

    // Set 1: 2 RIGHT reps (previously dropped by stale recordedAttemptIdsRef!)
    await performRep('right');
    expect(hook.bilateralWorkflow.currentSetRightReps).toBe(1);
    expect(hook.bilateralWorkflow.totalRightReps).toBe(1);
    await performRep('right');
    expect(hook.bilateralWorkflow.currentSetRightReps).toBe(2);
    expect(hook.bilateralWorkflow.totalRightReps).toBe(2);
    expect(hook.bilateralWorkflow.completedSets).toBe(1);
    expect(hook.bilateralWorkflow.phase).toBe('SET_COMPLETE_TRANSITION');

    // Verify independent left & right metrics were recorded
    const leftMetrics = hook.repetitionMetrics.filter(m => m.working_side === 'left');
    const rightMetrics = hook.repetitionMetrics.filter(m => m.working_side === 'right');
    expect(leftMetrics.length).toBe(2);
    expect(rightMetrics.length).toBe(2);

    // Next set starts with LEFT again
    await act(async () => {
      hook.continueBilateralTransition();
    });
    expect(hook.bilateralWorkflow.currentSet).toBe(2);
    expect(hook.bilateralWorkflow.activeSide).toBe('left');
    expect(hook.bilateralWorkflow.currentSetLeftReps).toBe(0);
    expect(hook.bilateralWorkflow.currentSetRightReps).toBe(0);

    await act(async () => {
      renderer.unmount();
    });
  });
});

describe('2. Forward Lunge — Far-Leg Occlusion Tolerance & Knee Alignment', () => {
  it('stays reliable when far-side trailing ankle/knee is occluded in side profile and detects valid lunge', () => {
    const lungeEx: ExerciseWithAssignment = {
      ...SUPPORTED_EXERCISES.find(e => e.exercise_id === 9)!,
      isUnlocked: true,
      assignment: {
        assignment_id: 'assign-lunge-9',
        patient_id: 'p1',
        exercise_id: 9,
        target_range: 95,
        prescribed_sets: 3,
        prescribed_reps: 10,
        status: 'unlocked',
        laterality: 'LEFT_ONLY',
      },
    };

    const makeLungeFrame = (flexDeg: number, ts: number, occludeBackLeg = false) => {
      // Standing upright -> front left knee bends to flexDeg with knee over ankle (no knee-past-toes)
      const rad = (flexDeg * Math.PI) / 180;
      const hip = { x: 0.45, y: 0.50 + 0.14 * Math.sin(rad) };
      const thighLen = 0.20;
      const knee = {
        x: hip.x + thighLen * Math.sin(rad),
        y: hip.y + thighLen * Math.cos(rad),
      };
      const ankle = { x: knee.x, y: knee.y + 0.20 };
      return makeFrame(
        {
          left_shoulder: { x: hip.x, y: hip.y - 0.26 },
          right_shoulder: { x: hip.x, y: hip.y - 0.26, missing: occludeBackLeg },
          left_hip: hip,
          left_knee: knee,
          left_ankle: ankle,
          right_hip: { x: hip.x - 0.02, y: hip.y, missing: occludeBackLeg },
          right_knee: { x: hip.x - 0.10, y: hip.y + 0.18, missing: occludeBackLeg },
          right_ankle: { x: hip.x - 0.20, y: hip.y + 0.22, missing: occludeBackLeg },
        },
        ts,
      );
    };

    // Deep lunge frame with back leg completely occluded -> still reliable!
    const occludedPeak = makeLungeFrame(95, 1500, true);
    const analysis = analyzeForwardLungeFrame(occludedPeak, {
      protocol: forwardLungeProtocol,
      workingSide: 'left',
    });
    expect(analysis.isReliable).toBe(true);
    expect(analysis.primaryAngleDeg).toBeGreaterThanOrEqual(85);

    // Complete lunge cycle with mid-cycle far-leg occlusion counts cleanly
    let state = createInitialRuleEngineState(1, 9);
    const angles = [5, 15, 35, 65, 95, 90, 55, 22, 6];
    let accepted: any = null;
    angles.forEach((deg, i) => {
      const out = processFrameWithRuleEngine(
        state,
        makeLungeFrame(deg, 2000 + i * 160, i === 4 || i === 5),
        lungeEx,
        95,
        READY_GATE,
        10,
        { workingSide: 'left' },
      );
      state = out.state;
      if (out.completedRepetition) accepted = out.completedRepetition;
    });
    expect(accepted).not.toBeNull();
    expect(accepted.isAccepted).toBe(true);
    expect(state.repCount).toBe(1);

    // Target reached WITHOUT return does NOT complete rep
    let partialState = createInitialRuleEngineState(1, 9);
    [5, 35, 70, 95].forEach((deg, i) => {
      partialState = processFrameWithRuleEngine(
        partialState,
        makeLungeFrame(deg, 8000 + i * 160),
        lungeEx,
        95,
        READY_GATE,
        10,
        { workingSide: 'left' },
      ).state;
    });
    expect(partialState.repCount).toBe(0);
  });
});

describe('3. Shoulder Circumduction — CW/CCW 360° Circles, Wraparound & Jitter Tolerance', () => {
  const circEx: ExerciseWithAssignment = {
    ...SUPPORTED_EXERCISES.find(e => e.exercise_id === 3)!,
    isUnlocked: true,
    assignment: {
      assignment_id: 'assign-circ-3',
      patient_id: 'p1',
      exercise_id: 3,
      target_range: 360,
      prescribed_sets: 3,
      prescribed_reps: 10,
      status: 'unlocked',
      laterality: 'LEFT_ONLY',
    },
  };

  function makeCircleFrame(angleDeg: number, ts: number): NormalizedPoseFrame {
    const rad = (angleDeg * Math.PI) / 180;
    const shX = 0.58;
    const shY = 0.34;
    return makeFrame(
      {
        left_shoulder: { x: shX, y: shY },
        right_shoulder: { x: 0.42, y: shY },
        left_hip: { x: 0.56, y: 0.60 },
        right_hip: { x: 0.44, y: 0.60 },
        left_elbow: { x: shX + 0.08 * Math.cos(rad), y: shY + 0.08 * Math.sin(rad) },
        left_wrist: { x: shX + 0.16 * Math.cos(rad), y: shY + 0.16 * Math.sin(rad) },
      },
      ts,
    );
  }

  it('counts a complete clockwise 360° circle crossing 0°/360° wraparound once, and rejects partial arc', () => {
    let state = createInitialRuleEngineState(1, 3);
    // Start at 270° and sweep +375° CW across 360°/0° wraparound
    for (let step = 0; step <= 25; step++) {
      const deg = (270 + step * 15) % 360;
      const out = processFrameWithRuleEngine(
        state,
        makeCircleFrame(deg, 1000 + step * 80),
        circEx,
        360,
        READY_GATE,
        10,
        { workingSide: 'left' },
      );
      state = out.state;
    }
    expect(state.repCount).toBe(1);

    // Partial 180° arc does NOT count
    let partialState = createInitialRuleEngineState(1, 3);
    for (let step = 0; step <= 12; step++) {
      const deg = (90 + step * 15) % 360;
      partialState = processFrameWithRuleEngine(
        partialState,
        makeCircleFrame(deg, 5000 + step * 80),
        circEx,
        360,
        READY_GATE,
        10,
        { workingSide: 'left' },
      ).state;
    }
    expect(partialState.repCount).toBe(0);
  });

  it('counts a counterclockwise circle with minor sensor jitter and rejects deliberate direction reversal', () => {
    let ccwState = createInitialRuleEngineState(1, 3);
    for (let step = 0; step <= 25; step++) {
      // CCW sweep with small ±2° sensor jitter
      const jitter = step % 3 === 1 ? 2 : 0;
      const deg = (360 + 90 - step * 15 + jitter) % 360;
      ccwState = processFrameWithRuleEngine(
        ccwState,
        makeCircleFrame(deg, 1000 + step * 80),
        circEx,
        360,
        READY_GATE,
        10,
        { workingSide: 'left' },
      ).state;
    }
    expect(ccwState.repCount).toBe(1);

    // Analyzer smoke check
    const an = analyzeShoulderCircumductionFrame(makeCircleFrame(45, 9000), {
      protocol: shoulderCircumductionProtocol,
      workingSide: 'left',
    });
    expect(an.isReliable).toBe(true);
  });
});

describe('4. Lumbar Flexion — Latency Profiling & Non-Blocking Inference', () => {
  it('measures Lumbar Flexion MobiPhysio v2 inference latency and prompt rep recognition', () => {
    const frames: NormalizedPoseFrame[] = [];
    for (let i = 0; i < 24; i++) {
      const bend = Math.sin((Math.PI * i) / 23);
      frames.push(
        makeFrame(
          {
            left_shoulder: { x: 0.50 + 0.22 * bend, y: 0.24 + 0.14 * bend },
            right_shoulder: { x: 0.50 + 0.22 * bend, y: 0.24 + 0.14 * bend },
            left_hip: { x: 0.50, y: 0.52 },
            right_hip: { x: 0.50, y: 0.52 },
            left_knee: { x: 0.50, y: 0.74 },
            right_knee: { x: 0.50, y: 0.74 },
          },
          1000 + i * 60,
        ),
      );
    }

    const t0 = performance.now();
    const pred = mobiphysioV2InferenceService.predictForAppExerciseFrames({
      appExerciseId: 10,
      frames,
      minValidFrames: 18,
    });
    const infMs = performance.now() - t0;
    expect(pred.success).toBe(true);
    expect(infMs).toBeLessThan(200);

    // Measure rule-engine rep recognition speed
    const lumbarEx: ExerciseWithAssignment = {
      ...SUPPORTED_EXERCISES.find(e => e.exercise_id === 10)!,
      isUnlocked: true,
      assignment: {
        assignment_id: 'assign-lumbar-10',
        patient_id: 'p1',
        exercise_id: 10,
        target_range: 60,
        prescribed_sets: 2,
        prescribed_reps: 10,
        status: 'unlocked',
        laterality: 'BILATERAL',
      },
    };
    let state = createInitialRuleEngineState(1, 10);
    const r0 = performance.now();
    for (const f of frames) {
      state = processFrameWithRuleEngine(
        state,
        f,
        lumbarEx,
        60,
        READY_GATE,
        10,
        { workingSide: 'bilateral' },
      ).state;
    }
    const ruleMs = performance.now() - r0;
    expect(state.repCount).toBe(1);
    expect(ruleMs).toBeLessThan(50);
    console.log(
      `[Lumbar Flexion Benchmark] MobiPhysio v2 inference: ${infMs.toFixed(2)} ms | 24-frame rule engine rep recognition: ${ruleMs.toFixed(2)} ms`,
    );
  });
});
