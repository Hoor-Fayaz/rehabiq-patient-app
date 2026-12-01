import { FIXED_12_EXERCISES } from '../../constants/exercises';
import {
  ExerciseAssignment,
  ExerciseSessionRecord,
  ExerciseWithAssignment,
  MovementRuleViolation,
  RepetitionMetric,
  SessionAssessmentReport,
  TherapistRecommendation,
} from '../../types';
import { apiClient } from '../api/apiClient';

export interface CreateSessionPayload {
  assignment_id: string;
  exercise_id: number;
  started_at: string;
  completed_at: string;
  rep_count: number;
  sets_completed: number;
  mean_form_score: number | null;
  post_session_pain: number;
  repetition_metrics: Array<{
    rep_no: number;
    set_no: number;
    form_score: number | null;
    peak_angle_deg: number;
    target_angle_deg: number;
    violation_flags: string[];
    temporal_classification: 'correct' | 'incorrect' | 'unavailable';
    temporal_model_used: string;
    timestamp_ms: number;
  }>;
  detected_violations: MovementRuleViolation[];
  assessment_report?: SessionAssessmentReport;
}

/**
 * Merges the fixed 12-exercise shortlist (Section 7.1, Table 7.1) with the patient's
 * therapist-controlled assignments. Unassigned exercises strictly remain locked.
 */
export function resolveExercisesWithAssignments(
  assignments: ExerciseAssignment[],
): ExerciseWithAssignment[] {
  return FIXED_12_EXERCISES.map(exercise => {
    const match =
      assignments.find(a => a.exercise_id === exercise.exercise_id) ?? null;
    const isUnlocked = Boolean(match && match.status === 'unlocked');
    return {
      ...exercise,
      assignment: match,
      isUnlocked,
    };
  });
}

/**
 * Enforces therapist-controlled access (Section 4.B): throws an error if a patient attempts
 * to start an unassigned or locked exercise.
 */
export function assertExerciseUnlockedForPatient(
  exercise: ExerciseWithAssignment,
): void {
  if (
    !exercise.isUnlocked ||
    !exercise.assignment ||
    exercise.assignment.status !== 'unlocked'
  ) {
    throw new Error(
      `Exercise "${exercise.name}" is locked. Only exercises explicitly assigned by your physiotherapist can be started.`,
    );
  }
}

export class SessionService {
  public async fetchPatientAssignments(): Promise<ExerciseAssignment[]> {
    return apiClient.request<ExerciseAssignment[]>('/patients/me/assignments', {
      method: 'GET',
    });
  }

  public async fetchPatientSessions(): Promise<ExerciseSessionRecord[]> {
    return apiClient.request<ExerciseSessionRecord[]>('/sessions', {
      method: 'GET',
    });
  }

  public async fetchApprovedRecommendations(): Promise<TherapistRecommendation[]> {
    return apiClient.request<TherapistRecommendation[]>(
      '/patients/me/recommendations',
      {
        method: 'GET',
      },
    );
  }

  public async submitCompletedSession(
    payload: CreateSessionPayload,
  ): Promise<ExerciseSessionRecord> {
    return apiClient.request<ExerciseSessionRecord>('/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public buildLocalSessionSummary(params: {
    sessionId: string;
    exercise: ExerciseWithAssignment;
    startedAt: string;
    completedAt: string;
    setsCompleted: number;
    postSessionPain: number;
    repetitionMetrics: RepetitionMetric[];
    detectedViolations: MovementRuleViolation[];
    assessmentReport?: SessionAssessmentReport;
  }): ExerciseSessionRecord {
    const validScores = params.repetitionMetrics
      .map(m => m.form_score)
      .filter((s): s is number => typeof s === 'number');
    const meanFormScore =
      validScores.length > 0
        ? Math.round(
            validScores.reduce((acc, v) => acc + v, 0) / validScores.length,
          )
        : null;

    return {
      session_id: params.sessionId,
      assignment_id: params.exercise.assignment?.assignment_id ?? 'unassigned',
      exercise_id: params.exercise.exercise_id,
      exercise_name: params.exercise.name,
      exercise_name_ur: params.exercise.name_ur,
      started_at: params.startedAt,
      completed_at: params.completedAt,
      rep_count: params.repetitionMetrics.length,
      sets_completed: params.setsCompleted,
      mean_form_score: meanFormScore,
      post_session_pain: params.postSessionPain,
      repetition_metrics: params.repetitionMetrics,
      detected_violations: params.detectedViolations,
      ...(params.assessmentReport
        ? { assessment_report: params.assessmentReport }
        : {}),
    };
  }
}

export const sessionService = new SessionService();
