import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

jest.mock('react-native', () => ({
  Dimensions: {
    get: () => ({ width: 390, height: 844 }),
  },
  StyleSheet: {
    create: (s: any) => s,
    absoluteFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  },
  View: 'View',
  Text: 'Text',
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
  Text: 'SvgText',
}));

import { LiveSkeletonOverlay } from '../src/components/camera/LiveSkeletonOverlay';
import {
  EXCLUDED_EXERCISE_IDS,
  isSupportedExerciseId,
  SUPPORTED_EXERCISE_IDS,
  SUPPORTED_EXERCISES,
} from '../src/constants/exercises';
import { EXERCISE_COACHING_GUIDES } from '../src/constants/exerciseCoaching';
import { COMMON_17_JOINTS } from '../src/constants/pose';
import {
  computeExerciseJointAngleOverlay,
  evaluateTargetReachedWithHysteresis,
} from '../src/services/pose/jointAngleOverlay';
import {
  assertExerciseUnlockedForPatient,
  resolveExercisesWithAssignments,
} from '../src/services/sessions/sessionService';
import {
  ExerciseAssignment,
  ExerciseWithAssignment,
  Joint17Name,
  NormalizedPoseFrame,
} from '../src/types';

function makeFrame(
  overrides: Partial<Record<Joint17Name, { x: number; y: number; conf?: number; missing?: boolean }>>,
  timestampMs = 1000,
): NormalizedPoseFrame {
  const base: Record<Joint17Name, [number, number]> = {
    nose: [0.5, 0.12],
    left_eye: [0.52, 0.11],
    right_eye: [0.48, 0.11],
    left_ear: [0.54, 0.12],
    right_ear: [0.46, 0.12],
    left_shoulder: [0.58, 0.25],
    right_shoulder: [0.42, 0.25],
    left_elbow: [0.60, 0.40],
    right_elbow: [0.40, 0.40],
    left_wrist: [0.60, 0.54],
    right_wrist: [0.40, 0.54],
    left_hip: [0.56, 0.52],
    right_hip: [0.44, 0.52],
    left_knee: [0.56, 0.72],
    right_knee: [0.44, 0.72],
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

function buildOverlayInputs(frame: NormalizedPoseFrame) {
  const smoothed = {} as Record<Joint17Name, any>;
  const screen = {} as Record<Joint17Name, { x: number; y: number }>;
  for (const name of COMMON_17_JOINTS) {
    smoothed[name] = frame.joints[name];
    screen[name] = { x: frame.joints[name].x * 390, y: frame.joints[name].y * 844 };
  }
  return { smoothed, screen };
}

describe('PART 1 — 8-Exercise Clinical Library Cleanup & Legacy Assignment Safety', () => {
  it('registers exactly the 8 retained exercises and removes the 4 excluded exercises', () => {
    expect(SUPPORTED_EXERCISES).toHaveLength(8);
    expect(SUPPORTED_EXERCISES.map(e => e.exercise_id)).toEqual([1, 2, 3, 5, 6, 7, 9, 10]);
    expect(SUPPORTED_EXERCISES.map(e => e.name)).toEqual([
      'Shoulder Abduction',
      'Shoulder External Rotation',
      'Shoulder Circumduction',
      'Hip Flexion',
      'Leg Abduction',
      'Squat',
      'Forward Lunge',
      'Lumbar Flexion',
    ]);

    for (const excludedId of EXCLUDED_EXERCISE_IDS) {
      expect(isSupportedExerciseId(excludedId)).toBe(false);
      expect(SUPPORTED_EXERCISES.some(e => e.exercise_id === excludedId)).toBe(false);
      expect(EXERCISE_COACHING_GUIDES[excludedId]).toBeUndefined();
    }
    for (const id of SUPPORTED_EXERCISE_IDS) {
      expect(isSupportedExerciseId(id)).toBe(true);
      expect(EXERCISE_COACHING_GUIDES[id]).toBeDefined();
    }
  });

  it('safely ignores obsolete assignments for excluded exercises and blocks starting them', () => {
    const obsoleteAssignments: ExerciseAssignment[] = [
      {
        assignment_id: 'old-4',
        patient_id: 'p1',
        exercise_id: 4,
        target_range: 120,
        prescribed_sets: 3,
        prescribed_reps: 12,
        status: 'unlocked',
      },
      {
        assignment_id: 'old-8',
        patient_id: 'p1',
        exercise_id: 8,
        target_range: 170,
        prescribed_sets: 3,
        prescribed_reps: 12,
        status: 'unlocked',
      },
      {
        assignment_id: 'valid-6',
        patient_id: 'p1',
        exercise_id: 6,
        target_range: 50,
        prescribed_sets: 3,
        prescribed_reps: 10,
        status: 'unlocked',
      },
    ];

    const resolved = resolveExercisesWithAssignments(obsoleteAssignments);
    expect(resolved).toHaveLength(8);
    expect(resolved.find(e => e.exercise_id === 6)?.isUnlocked).toBe(true);
    expect(resolved.some(e => e.exercise_id === 4 || e.exercise_id === 8)).toBe(false);

    const excludedExercise: ExerciseWithAssignment = {
      ...SUPPORTED_EXERCISES[0],
      exercise_id: 8,
      name: 'Seated Knee Flexion/Extension',
      isUnlocked: true,
      assignment: obsoleteAssignments[1],
    };
    expect(() => assertExerciseUnlockedForPatient(excludedExercise)).toThrow(
      /not supported/i,
    );
  });
});

describe('PARTS 2 & 3 — Green Joint Feedback for All 8 Exercises + Dynamic Target Angles', () => {
  it('activates green feedback for Shoulder Abduction (#1) at target and stays normal below target', () => {
    const resting = makeFrame({});
    const raised90 = makeFrame({
      left_elbow: { x: 0.72, y: 0.25 },
      left_wrist: { x: 0.86, y: 0.25 },
    });

    const restIn = buildOverlayInputs(resting);
    const restOverlay = computeExerciseJointAngleOverlay({
      exerciseId: 1,
      frame: resting,
      smoothedJoints: restIn.smoothed,
      screenPoints: restIn.screen,
      targetAngleDeg: 90,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(restOverlay).not.toBeNull();
    expect(restOverlay!.isTargetReached).toBe(false);

    const raisedIn = buildOverlayInputs(raised90);
    const raisedOverlay = computeExerciseJointAngleOverlay({
      exerciseId: 1,
      frame: raised90,
      smoothedJoints: raisedIn.smoothed,
      screenPoints: raisedIn.screen,
      targetAngleDeg: 90,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(raisedOverlay!.isTargetReached).toBe(true);
    expect(raisedOverlay!.trackingReliable).toBe(true);
    expect(raisedOverlay!.markers.some(m => m.joint === 'left_shoulder')).toBe(true);

    // Dynamic target angle change (e.g., therapist raises target to 130°): 90° is no longer green!
    const higherTarget = computeExerciseJointAngleOverlay({
      exerciseId: 1,
      frame: raised90,
      smoothedJoints: raisedIn.smoothed,
      screenPoints: raisedIn.screen,
      targetAngleDeg: 130,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(higherTarget!.isTargetReached).toBe(false);
    expect(higherTarget!.targetAngleDeg).toBe(130);
  });

  it('activates green feedback for Shoulder External Rotation (#2) at target', () => {
    const rotated = makeFrame({
      left_shoulder: { x: 0.58, y: 0.25 },
      left_elbow: { x: 0.58, y: 0.40 },
      left_wrist: { x: 0.72, y: 0.40 }, // outward rotation past 60°
    });
    const inp = buildOverlayInputs(rotated);
    const overlay = computeExerciseJointAngleOverlay({
      exerciseId: 2,
      frame: rotated,
      smoothedJoints: inp.smoothed,
      screenPoints: inp.screen,
      targetAngleDeg: 60,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(overlay).not.toBeNull();
    expect(overlay!.isTargetReached).toBe(true);
    expect(overlay!.markers.some(m => m.joint === 'left_elbow' && m.isVertex)).toBe(true);
  });

  it('activates green feedback for Shoulder Circumduction (#3) when circular sweep reaches target', () => {
    const frame = makeFrame({
      left_elbow: { x: 0.70, y: 0.25 },
      left_wrist: { x: 0.80, y: 0.25 },
    });
    const inp = buildOverlayInputs(frame);
    const mid = computeExerciseJointAngleOverlay({
      exerciseId: 3,
      frame,
      smoothedJoints: inp.smoothed,
      screenPoints: inp.screen,
      targetAngleDeg: 360,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
      circumductionSweepDeg: 180,
    });
    expect(mid!.isTargetReached).toBe(false);

    const complete = computeExerciseJointAngleOverlay({
      exerciseId: 3,
      frame,
      smoothedJoints: inp.smoothed,
      screenPoints: inp.screen,
      targetAngleDeg: 360,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
      circumductionSweepDeg: 330,
    });
    expect(complete!.isTargetReached).toBe(true);
  });

  it('activates green feedback for Hip Flexion (#5) and Lumbar Flexion (#10) at target', () => {
    // Hip Flexion (#5): thigh raised ~85° relative to torso
    const hipFlex = makeFrame({
      left_shoulder: { x: 0.50, y: 0.22 },
      left_hip: { x: 0.50, y: 0.52 },
      left_knee: { x: 0.72, y: 0.52 },
    });
    const hipIn = buildOverlayInputs(hipFlex);
    const hipOverlay = computeExerciseJointAngleOverlay({
      exerciseId: 5,
      frame: hipFlex,
      smoothedJoints: hipIn.smoothed,
      screenPoints: hipIn.screen,
      targetAngleDeg: 85,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(hipOverlay!.currentAngleDeg).toBeGreaterThanOrEqual(80);
    expect(hipOverlay!.isTargetReached).toBe(true);

    // Lumbar Flexion (#10): trunk bent forward ~60° relative to lower body
    const lumbarFlex = makeFrame({
      left_shoulder: { x: 0.76, y: 0.37 },
      left_hip: { x: 0.50, y: 0.52 },
      left_knee: { x: 0.50, y: 0.74 },
    });
    const lumIn = buildOverlayInputs(lumbarFlex);
    const lumOverlay = computeExerciseJointAngleOverlay({
      exerciseId: 10,
      frame: lumbarFlex,
      smoothedJoints: lumIn.smoothed,
      screenPoints: lumIn.screen,
      targetAngleDeg: 60,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(lumOverlay!.currentAngleDeg).toBeGreaterThanOrEqual(52);
    expect(lumOverlay!.isTargetReached).toBe(true);
  });

  it('never turns green when a required landmark is low-confidence or occluded, and applies hysteresis', () => {
    const lowConfFrame = makeFrame({
      left_elbow: { x: 0.72, y: 0.25, conf: 0.2 },
      left_wrist: { x: 0.86, y: 0.25, conf: 0.9 },
    });
    const inp = buildOverlayInputs(lowConfFrame);
    const overlay = computeExerciseJointAngleOverlay({
      exerciseId: 1,
      frame: lowConfFrame,
      smoothedJoints: inp.smoothed,
      screenPoints: inp.screen,
      targetAngleDeg: 90,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(overlay!.trackingReliable).toBe(false);
    expect(overlay!.isTargetReached).toBe(false);
    expect(overlay!.statusText).toBe('Tracking Unclear');

    // Hysteresis prevents flicker at boundary (79° threshold, 4° hysteresis)
    expect(
      evaluateTargetReachedWithHysteresis({
        currentAngleDeg: 78,
        targetAchievementDeg: 79,
        previousTargetReached: false,
        trackingReliable: true,
      }),
    ).toBe(false);
    expect(
      evaluateTargetReachedWithHysteresis({
        currentAngleDeg: 77,
        targetAchievementDeg: 79,
        previousTargetReached: true,
        trackingReliable: true,
      }),
    ).toBe(true);
    expect(
      evaluateTargetReachedWithHysteresis({
        currentAngleDeg: 73,
        targetAchievementDeg: 79,
        previousTargetReached: true,
        trackingReliable: true,
      }),
    ).toBe(false);
  });

  it('renders green SVG joint feedback (#10B981) on LiveSkeletonOverlay for newly enabled exercises', () => {
    const raised90 = makeFrame({
      left_elbow: { x: 0.72, y: 0.25 },
      left_wrist: { x: 0.86, y: 0.25 },
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <LiveSkeletonOverlay
          frame={raised90}
          containerWidth={390}
          containerHeight={844}
          bypassFilter={true}
          angleOverlayConfig={{
            exerciseId: 1,
            targetAngleDeg: 90,
            preferredSide: 'left',
            language: 'en',
          }}
        />,
      );
    });
    const treeStr = JSON.stringify(renderer.toJSON());
    expect(treeStr).toContain('#10B981');
    expect(treeStr).toContain('Target Reached');
    act(() => {
      renderer.unmount();
    });
  });
});
