import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { COMMON_17_JOINTS } from '../src/constants/pose';
import { usePoseTracking } from '../src/hooks/usePoseTracking';
import {
  computeRehab246AngleOverlayGeometry,
  getRehab246ExerciseThresholds,
} from '../src/services/ai/rehab246Evaluation';
import { analyzeSupportedExerciseFrame } from '../src/services/exerciseAnalysis';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import { resolveExercisesWithAssignments } from '../src/services/sessions/sessionService';
import {
  CaptureQualityStatus,
  ExerciseWithAssignment,
  Joint17Name,
  NormalizedPoseFrame,
} from '../src/types';

function setJoint(
  frame: NormalizedPoseFrame,
  name: Joint17Name,
  x: number,
  y: number,
  confidence = 0.96,
): void {
  const index = COMMON_17_JOINTS.indexOf(name);
  frame.joints[name] = {
    index,
    name,
    x,
    y,
    confidence,
    isMissing: false,
    isInterpolated: false,
  };
}

function makeBaseFrame(timestampMs: number, frameIndex: number): NormalizedPoseFrame {
  const baseCoords: Record<Joint17Name, [number, number]> = {
    nose: [0.5, 0.14],
    left_eye: [0.49, 0.13],
    right_eye: [0.51, 0.13],
    left_ear: [0.47, 0.14],
    right_ear: [0.53, 0.14],
    left_shoulder: [0.42, 0.28],
    right_shoulder: [0.58, 0.28],
    left_elbow: [0.38, 0.42],
    right_elbow: [0.62, 0.42],
    left_wrist: [0.36, 0.54],
    right_wrist: [0.64, 0.54],
    left_hip: [0.45, 0.54],
    right_hip: [0.55, 0.54],
    left_knee: [0.45, 0.72],
    right_knee: [0.55, 0.72],
    left_ankle: [0.45, 0.9],
    right_ankle: [0.55, 0.9],
  };
  const joints = {} as NormalizedPoseFrame['joints'];
  COMMON_17_JOINTS.forEach((name, index) => {
    const [x, y] = baseCoords[name];
    joints[name] = {
      index,
      name,
      x,
      y,
      confidence: 0.95,
      isMissing: false,
      isInterpolated: false,
    };
  });
  return {
    personId: 'track-1',
    frameIndex,
    timestampMs,
    source: 'MediaPipe',
    joints,
    missingMask: new Array(17).fill(false),
  };
}

/** Side-view standing Hip Flexion frame where left thigh is lifted by `flexionDeg` from vertical down. */
function makeHipFlexionFrame(
  flexionDeg: number,
  frameIndex: number,
  timestampMs: number,
): NormalizedPoseFrame {
  const frame = makeBaseFrame(timestampMs, frameIndex);
  const rad = (flexionDeg * Math.PI) / 180;
  const hip = { x: 0.5, y: 0.52 };
  const thighLen = 0.22;
  const shinLen = 0.22;
  const kneeX = hip.x + Math.sin(rad) * thighLen;
  const kneeY = hip.y + Math.cos(rad) * thighLen;
  const ankleX = kneeX;
  const ankleY = kneeY + shinLen;

  setJoint(frame, 'left_shoulder', 0.5, 0.26, 0.95);
  setJoint(frame, 'right_shoulder', 0.51, 0.26, 0.92);
  setJoint(frame, 'left_hip', hip.x, hip.y, 0.96);
  setJoint(frame, 'right_hip', hip.x + 0.01, hip.y, 0.92);
  setJoint(frame, 'left_knee', kneeX, kneeY, 0.96);
  setJoint(frame, 'left_ankle', ankleX, ankleY, 0.95);
  setJoint(frame, 'right_knee', 0.51, 0.74, 0.92);
  setJoint(frame, 'right_ankle', 0.51, 0.94, 0.92);
  return frame;
}

/** Frontal-view Standing Leg Abduction frame where left leg is abducted outward by `abductionDeg`. */
function makeLegAbductionFrame(
  abductionDeg: number,
  frameIndex: number,
  timestampMs: number,
): NormalizedPoseFrame {
  const frame = makeBaseFrame(timestampMs, frameIndex);
  const rad = (abductionDeg * Math.PI) / 180;
  const hip = { x: 0.55, y: 0.54 };
  const thighLen = 0.18;
  const legLen = 0.36;
  setJoint(frame, 'left_hip', hip.x, hip.y, 0.96);
  setJoint(frame, 'right_hip', 0.45, 0.54, 0.96);
  setJoint(
    frame,
    'left_knee',
    hip.x + Math.sin(rad) * thighLen,
    hip.y + Math.cos(rad) * thighLen,
    0.96,
  );
  setJoint(
    frame,
    'left_ankle',
    hip.x + Math.sin(rad) * legLen,
    hip.y + Math.cos(rad) * legLen,
    0.96,
  );
  setJoint(frame, 'right_knee', 0.45, 0.72, 0.95);
  setJoint(frame, 'right_ankle', 0.45, 0.9, 0.95);
  return frame;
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
  selectedPersonId: 'track-1',
  trackingLost: false,
  prolongedGapDetected: false,
  guidanceMessageEn: 'Ready',
  guidanceMessageUr: 'تیار',
};

describe('Patient App Customized Target Angle Integration', () => {
  it('resolves updated target angles and falls back to defaults for legacy assignments', () => {
    const resolved = resolveExercisesWithAssignments([
      {
        assignment_id: 'a-hip-custom',
        patient_id: 'p-1',
        exercise_id: 5,
        target_range: 45,
        prescribed_sets: 3,
        prescribed_reps: 10,
        status: 'unlocked',
      },
      {
        assignment_id: 'a-leg-legacy',
        patient_id: 'p-1',
        exercise_id: 6,
        target_range: 0, // legacy invalid/missing value
        prescribed_sets: 3,
        prescribed_reps: 12,
        status: 'unlocked',
      },
    ]);

    const hip = resolved.find(e => e.exercise_id === 5)!;
    const leg = resolved.find(e => e.exercise_id === 6)!;
    expect(hip.assignment?.target_range).toBe(45);
    expect(leg.assignment?.target_range).toBe(leg.default_target_range);
  });

  it('uses customized target angle for green joint feedback in MobiPhysio analyzers (Hip Flexion)', () => {
    const frame45 = makeHipFlexionFrame(45, 1, 1000);

    // With default 85° target, 45° is NOT in the green target zone
    const defaultAnalysis = analyzeSupportedExerciseFrame({
      frame: frame45,
      appExerciseId: 5,
      workingSide: 'left',
      targetAngleDeg: 85,
    });
    const defaultMetric = defaultAnalysis?.displayAngles?.find(d => d.key === 'hip_flexion');
    expect(defaultMetric?.targetDeg).toBe(85);
    expect(
      defaultMetric!.valueDeg >= defaultMetric!.targetMinDeg! &&
        defaultMetric!.valueDeg <= defaultMetric!.targetMaxDeg!,
    ).toBe(false);

    // With therapist-lowered 45° target, 45° IS in the green target zone
    const customAnalysis = analyzeSupportedExerciseFrame({
      frame: frame45,
      appExerciseId: 5,
      workingSide: 'left',
      targetAngleDeg: 45,
    });
    const customMetric = customAnalysis?.displayAngles?.find(d => d.key === 'hip_flexion');
    expect(customMetric?.targetDeg).toBe(45);
    expect(
      customMetric!.valueDeg >= customMetric!.targetMinDeg! &&
        customMetric!.valueDeg <= customMetric!.targetMaxDeg!,
    ).toBe(true);
  });

  it('uses customized target angle for green joint overlay in REHAB24-6 (Leg Abduction)', () => {
    const frame30 = makeLegAbductionFrame(30, 1, 1000);
    const screenPoints: Partial<Record<Joint17Name, { x: number; y: number }>> = {};
    (Object.keys(frame30.joints) as Joint17Name[]).forEach(k => {
      screenPoints[k] = {
        x: frame30.joints[k].x * 390,
        y: frame30.joints[k].y * 844,
      };
    });

    const overlayDefault50 = computeRehab246AngleOverlayGeometry({
      exerciseId: 6,
      frame: frame30,
      smoothedJoints: frame30.joints,
      screenPoints,
      targetAngleDeg: 50,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
      language: 'en',
    });
    expect(overlayDefault50?.targetAngleDeg).toBe(50);
    expect(overlayDefault50?.isTargetReached).toBe(false);

    const overlayCustom30 = computeRehab246AngleOverlayGeometry({
      exerciseId: 6,
      frame: frame30,
      smoothedJoints: frame30.joints,
      screenPoints,
      targetAngleDeg: 30,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
      language: 'en',
    });
    expect(overlayCustom30?.targetAngleDeg).toBe(30);
    expect(overlayCustom30?.isTargetReached).toBe(true);
  });

  it('applies customized target angle consistently to repetition counting and form scoring', () => {
    const legEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 6)!;
    const customTarget = 30;
    const thresholds = getRehab246ExerciseThresholds(6, customTarget);
    expect(thresholds.targetAngleDeg).toBe(30);
    expect(thresholds.restMaxDeg).toBeLessThan(thresholds.movementStartDeg);
    expect(thresholds.movementStartDeg).toBeLessThan(thresholds.targetAchievementDeg);
    expect(thresholds.targetAchievementDeg).toBeLessThanOrEqual(30);

    let state = createInitialRuleEngineState(1, 6);
    const sequence = [0, 5, 15, 22, 30, 31, 20, 10, 4, 2];
    let completed: ReturnType<typeof processFrameWithRuleEngine>['completedRepetition'] = null;

    sequence.forEach((deg, idx) => {
      const frame = makeLegAbductionFrame(deg, idx + 1, 1000 + idx * 200);
      const step = processFrameWithRuleEngine(
        state,
        frame,
        legEx,
        customTarget,
        READY_GATE,
        12,
        { workingSide: 'left' },
      );
      state = step.state;
      if (step.completedRepetition) {
        completed = step.completedRepetition;
      }
    });

    expect(state.repCount).toBe(1);
    expect(completed).not.toBeNull();
    expect(completed!.isAccepted).toBe(true);
    expect(completed!.targetAngleDeg).toBe(30);
    expect(completed!.ruleFormScore).toBeGreaterThanOrEqual(80);
  });

  it('safely defers mid-repetition target-angle changes until a safe REST boundary', async () => {
    const legDef = FIXED_12_EXERCISES.find(e => e.exercise_id === 6)!;
    const buildEx = (targetRange: number): ExerciseWithAssignment => ({
      ...legDef,
      isUnlocked: true,
      assignment: {
        assignment_id: 'assign-leg-safe',
        patient_id: 'p-1',
        exercise_id: 6,
        target_range: targetRange,
        prescribed_sets: 3,
        prescribed_reps: 12,
        status: 'unlocked',
        laterality: 'LEFT_ONLY',
      },
    });

    let latestHook!: ReturnType<typeof usePoseTracking>;
    const Harness: React.FC<{ exercise: ExerciseWithAssignment }> = ({ exercise }) => {
      latestHook = usePoseTracking({
        exercise,
        poseSource: 'MediaPipe',
        language: 'en',
        sessionId: 'sess-safe-target',
        initialLockedPersonId: 'track-1',
        selectedWorkingSide: 'left',
        workingSideConfirmed: true,
      });
      return null;
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<Harness exercise={buildEx(50)} />);
    });
    expect(latestHook.activeTargetRangeDeg).toBe(50);
    expect(latestHook.pendingTargetRangeDeg).toBeNull();

    // 1. While idle before any rep, update applies cleanly
    await act(async () => {
      renderer.update(<Harness exercise={buildEx(45)} />);
    });
    expect(latestHook.activeTargetRangeDeg).toBe(45);
    expect(latestHook.pendingTargetRangeDeg).toBeNull();

    // 2. Start a repetition (enter active movement phase)
    const feed = async (deg: number, idx: number) => {
      const ts = 2000 + idx * 200;
      const f = makeLegAbductionFrame(deg, idx, ts);
      const namedJoints: Record<string, { x: number; y: number; confidence: number }> = {};
      (Object.keys(f.joints) as Joint17Name[]).forEach(name => {
        namedJoints[name] = {
          x: f.joints[name].x,
          y: f.joints[name].y,
          confidence: f.joints[name].confidence,
        };
      });
      await act(async () => {
        await latestHook.ingestCameraPoseCandidates(
          [
            {
              personId: 'track-1',
              frameIndex: idx,
              boundingBox: { minX: 0.25, minY: 0.1, maxX: 0.75, maxY: 0.94 },
              centerX: 0.5,
              centerY: 0.52,
              namedJoints,
              rawLandmarks: [],
              source: 'MediaPipe',
            },
          ],
          0.82,
          0.88,
          ts,
        );
      });
    };

    await feed(2, 1);
    await feed(25, 2);
    await feed(32, 3);
    expect(latestHook.ruleState.phase).not.toBe('REST');

    // 3. Therapist changes target to 30° mid-repetition -> MUST NOT silently change activeTargetRangeDeg
    await act(async () => {
      renderer.update(<Harness exercise={buildEx(30)} />);
    });
    expect(latestHook.activeTargetRangeDeg).toBe(45);
    expect(latestHook.pendingTargetRangeDeg).toBe(30);

    // Attempting to apply mid-repetition must be blocked
    let appliedMidRep = false;
    await act(async () => {
      appliedMidRep = latestHook.applyPendingTargetAngleUpdate();
    });
    expect(appliedMidRep).toBe(false);
    expect(latestHook.activeTargetRangeDeg).toBe(45);

    // 4. Return cleanly to REST -> now applying pending target succeeds safely
    await feed(10, 4);
    await feed(2, 5);
    expect(latestHook.ruleState.phase).toBe('REST');

    let appliedAtRest = false;
    await act(async () => {
      appliedAtRest = latestHook.applyPendingTargetAngleUpdate();
    });
    expect(appliedAtRest).toBe(true);
    expect(latestHook.activeTargetRangeDeg).toBe(30);
    expect(latestHook.pendingTargetRangeDeg).toBeNull();

    await act(async () => {
      renderer.unmount();
    });
  });
});
