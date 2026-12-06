import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { COMMON_17_JOINTS } from '../src/constants/pose';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { legAbductionProtocol } from '../src/data/exerciseProtocols';
import {
  analyzeLegAbductionFrame,
  computeLegVerticalElevationDeg,
  computeOutwardLegAbductionDeg,
  LEG_ABDUCTION_DEFAULT_TARGET_DEG,
  LEG_ABDUCTION_MAX_ACCEPTABLE_DEG,
  LEG_ABDUCTION_MIN_ACCEPTABLE_DEG,
} from '../src/services/exerciseAnalysis/legAbductionAnalyzer';
import {
  computeRehab246AngleOverlayGeometry,
  getRehab246ExerciseThresholds,
  REHAB246_MIN_ACCEPTANCE_FORM_SCORE,
} from '../src/services/ai/rehab246Evaluation';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import {
  advanceBilateralTransition,
  computeBilateralSummaryFromMetrics,
  computeBilateralSummaryFromWorkflow,
  createInitialBilateralWorkflowState,
  getBilateralAnnouncementText,
  pauseBilateralWorkflow,
  recordAcceptedBilateralRepetition,
  resumeBilateralWorkflow,
} from '../src/services/pose/bilateralWorkflow';
import { supportsThreeWaySideSelection } from '../src/services/pose/laterality';
import {
  CaptureQualityStatus,
  ExerciseWithAssignment,
  Joint17Name,
  NormalizedPoseFrame,
  RepetitionMetric,
} from '../src/types';

function makeFrontalFrame(
  overrides: Partial<Record<Joint17Name, [number, number]>>,
  timestampMs = 1000,
): NormalizedPoseFrame {
  const base: Record<Joint17Name, [number, number]> = {
    nose: [0.5, 0.12],
    left_eye: [0.52, 0.11],
    right_eye: [0.48, 0.11],
    left_ear: [0.54, 0.12],
    right_ear: [0.46, 0.12],
    left_shoulder: [0.58, 0.24],
    right_shoulder: [0.42, 0.24],
    left_elbow: [0.62, 0.38],
    right_elbow: [0.38, 0.38],
    left_wrist: [0.63, 0.50],
    right_wrist: [0.37, 0.50],
    left_hip: [0.56, 0.50],
    right_hip: [0.44, 0.50],
    left_knee: [0.56, 0.70],
    right_knee: [0.44, 0.70],
    left_ankle: [0.56, 0.90],
    right_ankle: [0.44, 0.90],
  };
  const joints = {} as NormalizedPoseFrame['joints'];
  COMMON_17_JOINTS.forEach((name, idx) => {
    const [x, y] = overrides[name] ?? base[name];
    joints[name] = {
      index: idx,
      name,
      x,
      y,
      z: 0,
      confidence: 0.95,
      isMissing: false,
      isInterpolated: false,
    };
  });
  return {
    frameIndex: Math.floor(timestampMs / 33),
    timestampMs,
    source: 'MediaPipe',
    personId: 'patient-1',
    missingMask: new Array(17).fill(false),
    joints,
  };
}

function makeLegAbductionAtAngle(
  side: 'left' | 'right',
  angleDeg: number,
  timestampMs: number,
): NormalizedPoseFrame {
  const rad = (angleDeg * Math.PI) / 180;
  const hipX = side === 'left' ? 0.56 : 0.44;
  const hipY = 0.50;
  const dir = side === 'left' ? 1 : -1; // outward away from contralateral hip
  const legLen = 0.40;
  const kneeX = hipX + dir * (legLen * 0.5) * Math.sin(rad);
  const kneeY = hipY + (legLen * 0.5) * Math.cos(rad);
  const ankleX = hipX + dir * legLen * Math.sin(rad);
  const ankleY = hipY + legLen * Math.cos(rad);
  return makeFrontalFrame(
    {
      [`${side}_knee`]: [kneeX, kneeY],
      [`${side}_ankle`]: [ankleX, ankleY],
    } as Partial<Record<Joint17Name, [number, number]>>,
    timestampMs,
  );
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
  selectedPersonId: 'patient-1',
  trackingLost: false,
  prolongedGapDetected: false,
  guidanceMessageEn: 'Ready',
  guidanceMessageUr: 'تیار',
};

const LEG_ABD_EXERCISE: ExerciseWithAssignment = {
  ...FIXED_12_EXERCISES.find(e => e.exercise_id === 6)!,
  isUnlocked: true,
  assignment: {
    assignment_id: 'assign-leg-abd-50',
    patient_id: 'patient-01',
    exercise_id: 6,
    target_range: 50,
    prescribed_sets: 3,
    prescribed_reps: 10,
    status: 'unlocked',
    laterality: 'BILATERAL',
  },
};

describe('PART 1 — Hip / Leg Abduction ~50° Angle Calibration & Unified Measurement', () => {
  it('uses ~50° default target and achievable calibrated thresholds', () => {
    expect(LEG_ABDUCTION_DEFAULT_TARGET_DEG).toBe(50);
    expect(LEG_ABDUCTION_MIN_ACCEPTABLE_DEG).toBe(42);
    expect(LEG_ABDUCTION_MAX_ACCEPTABLE_DEG).toBe(65);
    expect(LEG_ABD_EXERCISE.default_target_range).toBe(50);

    const t = getRehab246ExerciseThresholds(6, 50);
    expect(t.targetAngleDeg).toBe(50);
    expect(t.targetAchievementDeg).toBe(42);
    expect(t.maxAcceptableAngleDeg).toBe(65);
    expect(t.movementStartDeg).toBe(17);
    expect(t.returnConfirmDeg).toBeLessThanOrEqual(15);
    expect(REHAB246_MIN_ACCEPTANCE_FORM_SCORE).toBe(90);

    // Therapist-configurable target scales thresholds proportionally
    const t60 = getRehab246ExerciseThresholds(6, 60);
    expect(t60.targetAngleDeg).toBe(60);
    expect(t60.targetAchievementDeg).toBeGreaterThan(t.targetAchievementDeg);
  });

  it('measures outward abduction accurately and rejects inward adduction as 0°', () => {
    const left50 = makeLegAbductionAtAngle('left', 50, 1000);
    const right50 = makeLegAbductionAtAngle('right', 50, 1000);
    expect(computeLegVerticalElevationDeg(left50, 'left')).toBeCloseTo(50, 0);
    expect(computeLegVerticalElevationDeg(right50, 'right')).toBeCloseTo(50, 0);

    // Inward adduction (left ankle crosses inward toward right hip) clamps to 0°
    const inward = computeOutwardLegAbductionDeg(
      { x: 0.56, y: 0.50 },
      { x: 0.42, y: 0.85 },
      { x: 0.44, y: 0.50 },
    );
    expect(inward).toBe(0);

    // Analyzer and live overlay produce the exact same angle
    const analysis = analyzeLegAbductionFrame(left50, {
      protocol: legAbductionProtocol,
      workingSide: 'left',
    });
    expect(analysis.primaryAngleDeg).toBe(50);

    const smoothed = {} as Record<Joint17Name, any>;
    const screen = {} as Record<Joint17Name, { x: number; y: number }>;
    for (const j of COMMON_17_JOINTS) {
      smoothed[j] = left50.joints[j];
      screen[j] = { x: left50.joints[j].x * 390, y: left50.joints[j].y * 844 };
    }
    const overlay = computeRehab246AngleOverlayGeometry({
      exerciseId: 6,
      frame: left50,
      smoothedJoints: smoothed,
      screenPoints: screen,
      targetAngleDeg: 50,
      preferredSide: 'left',
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(overlay).not.toBeNull();
    expect(overlay!.currentAngleDeg).toBe(analysis.primaryAngleDeg);
    expect(overlay!.activeSide).toBe('left');
    expect(overlay!.isTargetReached).toBe(true);
  });

  it('accepts a clean ~46°–50° leg abduction rep and rejects a shallow 30° partial rep', () => {
    let state = createInitialRuleEngineState(1, 6);
    const goodAngles = [4, 10, 22, 36, 48, 46, 30, 14, 6];
    let acceptedRep: any = null;
    goodAngles.forEach((deg, i) => {
      const out = processFrameWithRuleEngine(
        state,
        makeLegAbductionAtAngle('left', deg, 1000 + i * 120),
        LEG_ABD_EXERCISE,
        50,
        READY_GATE,
        10,
        { workingSide: 'left' },
      );
      state = out.state;
      if (out.completedRepetition) acceptedRep = out.completedRepetition;
    });
    expect(acceptedRep).not.toBeNull();
    expect(acceptedRep.isAccepted).toBe(true);
    expect(acceptedRep.ruleFormScore).toBeGreaterThanOrEqual(90);
    expect(state.repCount).toBe(1);

    // Partial 30° lift must NOT increment accepted rep count
    let partialState = createInitialRuleEngineState(1, 6);
    const shallowAngles = [4, 12, 22, 30, 24, 12, 5];
    shallowAngles.forEach((deg, i) => {
      const out = processFrameWithRuleEngine(
        partialState,
        makeLegAbductionAtAngle('left', deg, 5000 + i * 120),
        LEG_ABD_EXERCISE,
        50,
        READY_GATE,
        10,
        { workingSide: 'left' },
      );
      partialState = out.state;
    });
    expect(partialState.repCount).toBe(0);
  });
});

describe('PARTS 2–7 — Sequential Bilateral Workflow, AI Coach & Safety', () => {
  it('supports 3-way side selection for single-limb/shoulder exercises but NOT for Squat', () => {
    expect(supportsThreeWaySideSelection(6)).toBe(true); // Leg Abduction
    expect(supportsThreeWaySideSelection(2)).toBe(true); // Shoulder External Rotation
    expect(supportsThreeWaySideSelection(3)).toBe(true); // Shoulder Circumduction
    expect(supportsThreeWaySideSelection(9)).toBe(true); // Forward Lunge
    expect(supportsThreeWaySideSelection(7)).toBe(false); // Squat (inherently bilateral)
    expect(supportsThreeWaySideSelection(10)).toBe(false); // Lumbar Flexion
  });

  it('handles LEFT-only and RIGHT-only workflows strictly without side switching', () => {
    let leftWf = createInitialBilateralWorkflowState({
      exerciseId: 6,
      prescribedLaterality: 'LEFT_ONLY',
      selectedOption: 'left',
      totalSets: 2,
      targetRepsPerSide: 2,
    });
    expect(leftWf.mode).toBe('LEFT_ONLY');
    expect(leftWf.activeSide).toBe('left');
    // Right-side rep must be ignored
    const wrong = recordAcceptedBilateralRepetition(leftWf, {
      side: 'right',
      formScore: 95,
      timestampMs: 1000,
    });
    expect(wrong.accepted).toBe(false);
    expect(wrong.ignoredReason).toBe('WRONG_SIDE');

    let rightWf = createInitialBilateralWorkflowState({
      exerciseId: 6,
      prescribedLaterality: 'RIGHT_ONLY',
      selectedOption: 'right',
      totalSets: 2,
      targetRepsPerSide: 2,
    });
    expect(rightWf.mode).toBe('RIGHT_ONLY');
    expect(rightWf.activeSide).toBe('right');
    const rightWrong = recordAcceptedBilateralRepetition(rightWf, {
      side: 'left',
      formScore: 95,
      timestampMs: 1000,
    });
    expect(rightWrong.accepted).toBe(false);
    expect(rightWrong.ignoredReason).toBe('WRONG_SIDE');
  });

  it('executes exact LEFT -> RIGHT per set for all 3 sets, never all-left then all-right', () => {
    let wf = createInitialBilateralWorkflowState({
      exerciseId: 6,
      prescribedLaterality: 'BILATERAL',
      selectedOption: 'both',
      totalSets: 3,
      targetRepsPerSide: 10,
    });
    expect(wf.mode).toBe('SEQUENTIAL_BILATERAL');
    expect(wf.activeSide).toBe('left');
    expect(wf.currentSet).toBe(1);
    expect(getBilateralAnnouncementText(wf.lastAnnouncement!, 'en')).toContain(
      'left leg',
    );
    expect(getBilateralAnnouncementText(wf.lastAnnouncement!, 'ur')).toContain(
      'بائیں ٹانگ',
    );

    let ts = 10_000;
    for (let setNo = 1; setNo <= 3; setNo++) {
      expect(wf.currentSet).toBe(setNo);
      expect(wf.activeSide).toBe('left');
      expect(wf.phase).toBe('ACTIVE_LEFT');

      // Right-leg movement during LEFT block must be rejected
      const blockedRight = recordAcceptedBilateralRepetition(wf, {
        side: 'right',
        formScore: 96,
        timestampMs: ts,
      });
      expect(blockedRight.accepted).toBe(false);
      expect(blockedRight.ignoredReason).toBe('WRONG_SIDE');

      // Perform 10 valid LEFT repetitions
      let lastRes: any;
      for (let r = 1; r <= 10; r++) {
        ts += 1000;
        lastRes = recordAcceptedBilateralRepetition(wf, {
          side: 'left',
          formScore: 92,
          timestampMs: ts,
        });
        expect(lastRes.accepted).toBe(true);
        wf = lastRes.nextState;
      }

      // After 10 left reps: paused in TRANSITION_TO_RIGHT, set NOT complete yet!
      expect(wf.phase).toBe('TRANSITION_TO_RIGHT');
      expect(wf.completedSets).toBe(setNo - 1);
      expect(lastRes.sideTransitionTriggered).toBe(true);
      expect(getBilateralAnnouncementText(lastRes.announcement!, 'en')).toContain(
        'right leg',
      );
      expect(getBilateralAnnouncementText(lastRes.announcement!, 'ur')).toContain(
        'دائیں ٹانگ',
      );

      // Accidental rep during transition cooldown must be blocked
      const dupAttempt = recordAcceptedBilateralRepetition(wf, {
        side: 'right',
        formScore: 95,
        timestampMs: ts + 500,
      });
      expect(dupAttempt.accepted).toBe(false);

      // Advance transition -> RIGHT side active
      ts += 3000;
      wf = advanceBilateralTransition(wf, ts);
      expect(wf.phase).toBe('ACTIVE_RIGHT');
      expect(wf.activeSide).toBe('right');

      // Perform 10 valid RIGHT repetitions
      for (let r = 1; r <= 10; r++) {
        ts += 1000;
        lastRes = recordAcceptedBilateralRepetition(wf, {
          side: 'right',
          formScore: 96,
          timestampMs: ts,
        });
        expect(lastRes.accepted).toBe(true);
        wf = lastRes.nextState;
      }

      // Set completes ONLY after both sides finish!
      expect(wf.completedSets).toBe(setNo);
      expect(lastRes.setCompletedTriggered).toBe(true);

      if (setNo < 3) {
        expect(wf.phase).toBe('SET_COMPLETE_TRANSITION');
        expect(getBilateralAnnouncementText(lastRes.announcement!, 'en')).toContain(
          `Set ${setNo} completed`,
        );
        expect(getBilateralAnnouncementText(lastRes.announcement!, 'en')).toContain(
          `Set ${setNo + 1}`,
        );
        ts += 3000;
        wf = advanceBilateralTransition(wf, ts);
        expect(wf.currentSet).toBe(setNo + 1);
        expect(wf.activeSide).toBe('left');
        expect(wf.currentSetLeftReps).toBe(0);
        expect(wf.currentSetRightReps).toBe(0);
      } else {
        expect(wf.phase).toBe('SESSION_COMPLETE');
        expect(lastRes.sessionCompletedTriggered).toBe(true);
      }
    }

    // Separate counters and independent form scores
    const summary = computeBilateralSummaryFromWorkflow(wf);
    expect(summary.is_sequential_bilateral).toBe(true);
    expect(summary.left_reps).toBe(30);
    expect(summary.right_reps).toBe(30);
    expect(summary.left_mean_form_score).toBe(92);
    expect(summary.right_mean_form_score).toBe(96);
    expect(summary.completed_sets).toBe(3);
    expect(summary.overall_bilateral_completion_pct).toBe(100);
  });

  it('applies sequential LEFT -> RIGHT workflow and arm announcements to bilateral shoulder exercises', () => {
    let wf = createInitialBilateralWorkflowState({
      exerciseId: 2, // Shoulder External Rotation
      prescribedLaterality: 'BILATERAL',
      selectedOption: 'both',
      totalSets: 2,
      targetRepsPerSide: 2,
    });
    expect(wf.limbCategory).toBe('arm');
    expect(getBilateralAnnouncementText(wf.lastAnnouncement!, 'en')).toContain('left arm');
    expect(getBilateralAnnouncementText(wf.lastAnnouncement!, 'ur')).toContain('بائیں بازو');

    wf = recordAcceptedBilateralRepetition(wf, { side: 'left', formScore: 95, timestampMs: 1000 }).nextState;
    const res = recordAcceptedBilateralRepetition(wf, { side: 'left', formScore: 95, timestampMs: 2000 });
    expect(res.nextState.phase).toBe('TRANSITION_TO_RIGHT');
    expect(getBilateralAnnouncementText(res.announcement!, 'en')).toContain('right arm');
    expect(getBilateralAnnouncementText(res.announcement!, 'ur')).toContain('دائیں بازو');
  });

  it('preserves completed-side progress and active side lock across pause/resume and occlusion', () => {
    let wf = createInitialBilateralWorkflowState({
      exerciseId: 6,
      prescribedLaterality: 'BILATERAL',
      selectedOption: 'both',
      totalSets: 2,
      targetRepsPerSide: 2,
    });
    wf = recordAcceptedBilateralRepetition(wf, { side: 'left', formScore: 94, timestampMs: 1000 }).nextState;
    wf = recordAcceptedBilateralRepetition(wf, { side: 'left', formScore: 96, timestampMs: 2000 }).nextState;
    wf = advanceBilateralTransition(wf, 5000);
    wf = recordAcceptedBilateralRepetition(wf, { side: 'right', formScore: 91, timestampMs: 6000 }).nextState;

    // Occlusion pauses WITHOUT switching sides and preserves left completed reps + right in-progress reps
    wf = pauseBilateralWorkflow(wf, 'OCCLUSION');
    expect(wf.isPaused).toBe(true);
    expect(wf.activeSide).toBe('right');
    expect(wf.currentSetLeftReps).toBe(2);
    expect(wf.currentSetRightReps).toBe(1);

    // Resume reacquires exact same anatomical side ('right')
    wf = resumeBilateralWorkflow(wf);
    expect(wf.isPaused).toBe(false);
    expect(wf.activeSide).toBe('right');

    // User pause & resume also preserves state
    wf = pauseBilateralWorkflow(wf, 'USER_PAUSE');
    wf = resumeBilateralWorkflow(wf);
    expect(wf.currentSetLeftReps).toBe(2);
    expect(wf.currentSetRightReps).toBe(1);
    expect(wf.activeSide).toBe('right');
  });

  it('keeps Squat inherently bilateral (SIMULTANEOUS_BILATERAL) and computes accurate report summaries', () => {
    const squatWf = createInitialBilateralWorkflowState({
      exerciseId: 7,
      prescribedLaterality: 'BILATERAL',
      selectedOption: 'both',
      totalSets: 3,
      targetRepsPerSide: 12,
    });
    expect(squatWf.mode).toBe('SIMULTANEOUS_BILATERAL');
    expect(squatWf.activeSide).toBe('bilateral');

    const metrics: RepetitionMetric[] = [
      {
        metric_id: 'm1',
        session_id: 's1',
        rep_no: 1,
        set_no: 1,
        form_score: 92,
        peak_angle_deg: 49,
        target_angle_deg: 50,
        violation_flags: [],
        temporal_classification: 'correct',
        temporal_model_used: 'BiGRU',
        working_side: 'left',
        timestamp_ms: 1000,
      },
      {
        metric_id: 'm2',
        session_id: 's1',
        rep_no: 1,
        set_no: 1,
        form_score: 98,
        peak_angle_deg: 50,
        target_angle_deg: 50,
        violation_flags: [],
        temporal_classification: 'correct',
        temporal_model_used: 'BiGRU',
        working_side: 'right',
        timestamp_ms: 5000,
      },
    ];
    const summary = computeBilateralSummaryFromMetrics({
      repetitionMetrics: metrics,
      prescribedSets: 2,
      prescribedRepsPerSide: 1,
      workingSide: 'bilateral',
      setsCompleted: 1,
    });
    expect(summary.is_sequential_bilateral).toBe(true);
    expect(summary.left_reps).toBe(1);
    expect(summary.right_reps).toBe(1);
    expect(summary.left_mean_form_score).toBe(92);
    expect(summary.right_mean_form_score).toBe(98);
    expect(summary.completed_sets).toBe(1);
    expect(summary.overall_bilateral_completion_pct).toBe(50);
  });
});
