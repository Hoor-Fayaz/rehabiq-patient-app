import { SUPPORTED_EXERCISES } from '../src/constants/exercises';
import {
  advanceBilateralTransition,
  createInitialBilateralWorkflowState,
  pauseBilateralWorkflow,
  recordAcceptedBilateralRepetition,
  resumeBilateralWorkflow,
} from '../src/services/pose/bilateralWorkflow';
import { sessionService } from '../src/services/sessions/sessionService';
import { ExerciseWithAssignment, RepetitionMetric } from '../src/types';

function makeLegAbductionExercise(
  prescribedSets: number,
  prescribedReps: number,
): ExerciseWithAssignment {
  return {
    ...SUPPORTED_EXERCISES.find(e => e.exercise_id === 6)!,
    isUnlocked: true,
    assignment: {
      assignment_id: 'assign-ayesha-06',
      patient_id: 'patient-ayesha-01',
      exercise_id: 6,
      target_range: 50,
      prescribed_sets: prescribedSets,
      prescribed_reps: prescribedReps,
      status: 'unlocked',
      laterality: 'BILATERAL',
    },
  };
}

function makeMetric(
  setNo: number,
  repNo: number,
  side: 'left' | 'right',
  formScore: number,
  isAccepted = true,
): RepetitionMetric {
  return {
    metric_id: `sess-1-s${setNo}-${side}-r${repNo}-${isAccepted ? 'ok' : 'rej'}`,
    session_id: 'sess-1',
    set_no: setNo,
    rep_no: repNo,
    form_score: formScore,
    peak_angle_deg: 50,
    target_angle_deg: 50,
    violation_flags: isAccepted ? [] : ['TRUNK_LEAN'],
    temporal_classification: isAccepted ? 'correct' : 'incorrect',
    temporal_model_used: 'BiGRU',
    working_side: side,
    is_accepted: isAccepted,
    timestamp_ms: 1000 + setNo * 100000 + (side === 'right' ? 50000 : 0) + repNo * 1000,
  };
}

describe('Bilateral Repetition Counting, Session Aggregation & Completion Report', () => {
  it('1. LEFT 15 + RIGHT 15 = 30 total reps, 1/4 completed bilateral sets, 25% completion', () => {
    const ex = makeLegAbductionExercise(4, 15);
    const metrics: RepetitionMetric[] = [
      ...Array.from({ length: 15 }, (_, i) => makeMetric(1, i + 1, 'left', 94)),
      ...Array.from({ length: 15 }, (_, i) => makeMetric(1, i + 1, 'right', 96)),
    ];

    const summary = sessionService.buildLocalSessionSummary({
      sessionId: 'sess-30',
      exercise: ex,
      startedAt: '2026-12-05T16:00:00Z',
      completedAt: '2026-12-05T16:05:00Z',
      setsCompleted: 1,
      postSessionPain: 1,
      repetitionMetrics: metrics,
      detectedViolations: [],
      workingSide: 'bilateral',
    });

    expect(summary.rep_count).toBe(30);
    expect(summary.sets_completed).toBe(1);
    expect(summary.mean_form_score).toBe(95);
    expect(summary.bilateral_summary).toEqual({
      is_sequential_bilateral: true,
      left_reps: 15,
      right_reps: 15,
      left_mean_form_score: 94,
      right_mean_form_score: 96,
      completed_sets: 1,
      prescribed_sets: 4,
      prescribed_reps_per_side: 15,
      overall_bilateral_completion_pct: 25,
    });
  });

  it('2. LEFT 15 + RIGHT 8 = 23 total reps, 0/4 completed bilateral sets, 19% completion', () => {
    const ex = makeLegAbductionExercise(4, 15);
    const metrics: RepetitionMetric[] = [
      ...Array.from({ length: 15 }, (_, i) => makeMetric(1, i + 1, 'left', 90)),
      ...Array.from({ length: 8 }, (_, i) => makeMetric(1, i + 1, 'right', 100)),
      // Rejected attempts must NOT be counted or pollute form score!
      makeMetric(1, 9, 'right', 55, false),
      makeMetric(1, 10, 'right', 60, false),
    ];

    const summary = sessionService.buildLocalSessionSummary({
      sessionId: 'sess-23',
      exercise: ex,
      startedAt: '2026-12-05T16:00:00Z',
      completedAt: '2026-12-05T16:04:00Z',
      setsCompleted: 0,
      postSessionPain: 2,
      repetitionMetrics: metrics,
      detectedViolations: [],
      workingSide: 'bilateral',
    });

    expect(summary.rep_count).toBe(23);
    expect(summary.sets_completed).toBe(0);
    expect(summary.repetition_metrics).toHaveLength(23);
    // Repetition-weighted average: (15*90 + 8*100) / 23 = 2150 / 23 = 93.478 -> 93.5 (NOT naive (90+100)/2 = 95!)
    expect(summary.mean_form_score).toBe(93.5);
    expect(summary.bilateral_summary?.left_reps).toBe(15);
    expect(summary.bilateral_summary?.right_reps).toBe(8);
    expect(summary.bilateral_summary?.completed_sets).toBe(0);
    expect(summary.bilateral_summary?.overall_bilateral_completion_pct).toBe(19);
  });

  it('3. Four fully completed bilateral sets (60 LEFT + 60 RIGHT = 120 reps) show 4/4 and 100%', () => {
    const ex = makeLegAbductionExercise(4, 15);
    const metrics: RepetitionMetric[] = [];
    for (let setNo = 1; setNo <= 4; setNo++) {
      for (let r = 1; r <= 15; r++) {
        metrics.push(makeMetric(setNo, r, 'left', 92));
      }
      for (let r = 1; r <= 15; r++) {
        metrics.push(makeMetric(setNo, r, 'right', 96));
      }
    }

    const summary = sessionService.buildLocalSessionSummary({
      sessionId: 'sess-120',
      exercise: ex,
      startedAt: '2026-12-05T16:00:00Z',
      completedAt: '2026-12-05T16:15:00Z',
      setsCompleted: 4,
      postSessionPain: 1,
      repetitionMetrics: metrics,
      detectedViolations: [],
      workingSide: 'bilateral',
    });

    expect(summary.rep_count).toBe(120);
    expect(summary.sets_completed).toBe(4);
    expect(summary.bilateral_summary?.left_reps).toBe(60);
    expect(summary.bilateral_summary?.right_reps).toBe(60);
    expect(summary.bilateral_summary?.completed_sets).toBe(4);
    expect(summary.bilateral_summary?.overall_bilateral_completion_pct).toBe(100);
  });

  it('4. Preserves all reps across LEFT->RIGHT transitions, pause/resume, and occlusion without duplicates', () => {
    let wf = createInitialBilateralWorkflowState({
      exerciseId: 6,
      prescribedLaterality: 'BILATERAL',
      selectedOption: 'both',
      totalSets: 2,
      targetRepsPerSide: 15,
    });

    let ts = 1000;
    for (let setNo = 1; setNo <= 2; setNo++) {
      for (let r = 1; r <= 15; r++) {
        if (r === 8) {
          wf = pauseBilateralWorkflow(wf, 'OCCLUSION');
          // Occluded rep attempt must be ignored
          const ignored = recordAcceptedBilateralRepetition(wf, {
            side: 'left',
            formScore: 95,
            timestampMs: ts + 100,
          });
          expect(ignored.accepted).toBe(false);
          wf = resumeBilateralWorkflow(wf);
        }
        ts += 500;
        const res = recordAcceptedBilateralRepetition(wf, {
          side: 'left',
          formScore: 93,
          timestampMs: ts,
        });
        expect(res.accepted).toBe(true);
        wf = res.nextState;
      }

      expect(wf.phase).toBe('TRANSITION_TO_RIGHT');
      expect(wf.completedSets).toBe(setNo - 1);
      wf = advanceBilateralTransition(wf);

      for (let r = 1; r <= 15; r++) {
        if (r === 5) {
          wf = pauseBilateralWorkflow(wf, 'USER_PAUSE');
          wf = resumeBilateralWorkflow(wf);
        }
        ts += 500;
        const res = recordAcceptedBilateralRepetition(wf, {
          side: 'right',
          formScore: 97,
          timestampMs: ts,
        });
        expect(res.accepted).toBe(true);
        wf = res.nextState;
      }

      expect(wf.completedSets).toBe(setNo);
      if (setNo < 2) {
        wf = advanceBilateralTransition(wf);
      }
    }

    expect(wf.totalLeftReps).toBe(30);
    expect(wf.totalRightReps).toBe(30);
    expect(wf.completedSets).toBe(2);
    expect(wf.phase).toBe('SESSION_COMPLETE');
  });
});
