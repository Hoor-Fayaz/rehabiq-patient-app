import {
  ExerciseSessionRecord,
  SessionReport,
  SharePreference,
  SharingMode,
} from '../../types';
import { apiClient } from '../api/apiClient';

export interface ShareSubmissionInput {
  session: ExerciseSessionRecord;
  mode: SharingMode;
  consentGiven: boolean;
  localVideoUri?: string | null;
  poseEvidenceUri?: string | null;
}

export interface ShareSubmissionResult {
  sharePreference: SharePreference;
  report: SessionReport;
  originalVideoUploaded: boolean;
}

/**
 * Prepares and validates the patient's sharing payload according to Section 4.E & Section 10.1:
 * - Option 1 ('video'): Requires explicit consent; includes original session video URI.
 * - Option 2 ('report-only'): Shares form scores, repetitions, detected errors, timestamps,
 *   and pose/skeleton evidence ONLY. Guarantees original video is NEVER uploaded (`video_uri: null`).
 */
export function buildConsentControlledSharePayload(
  input: ShareSubmissionInput,
): {
  mode: SharingMode;
  consent_given: boolean;
  video_uri: string | null;
  pose_evidence_uri: string | null;
  summary_metrics: SessionReport['summary_metrics'];
} {
  if (!input.consentGiven) {
    throw new Error(
      'Explicit patient consent is required before sharing session data or video.',
    );
  }

  if (input.mode === 'video' && !input.localVideoUri) {
    throw new Error(
      'Original video URI is required when selecting Option 1 (Share Original Video).',
    );
  }

  // Strict privacy guarantee: report-only mode NEVER includes or uploads the original video URI
  const sanitizedVideoUri =
    input.mode === 'video' ? (input.localVideoUri ?? null) : null;

  const correctReps = input.session.repetition_metrics.filter(
    m => m.temporal_classification === 'correct',
  ).length;
  const incorrectReps = input.session.repetition_metrics.filter(
    m => m.temporal_classification === 'incorrect',
  ).length;
  const hasTemporalPredictions = correctReps + incorrectReps > 0;

  const avgRom =
    input.session.repetition_metrics.length > 0
      ? Math.round(
          input.session.repetition_metrics.reduce(
            (sum, m) => sum + m.peak_angle_deg,
            0,
          ) / input.session.repetition_metrics.length,
        )
      : 0;

  const targetRom =
    input.session.repetition_metrics[0]?.target_angle_deg ?? 90;

  return {
    mode: input.mode,
    consent_given: input.consentGiven,
    video_uri: sanitizedVideoUri,
    pose_evidence_uri:
      input.poseEvidenceUri ??
      `pose-skeleton-evidence://${input.session.session_id}/17joint-sequence.json`,
    summary_metrics: {
      total_reps: input.session.rep_count,
      completed_sets: input.session.sets_completed,
      mean_form_score: input.session.mean_form_score,
      correct_reps: hasTemporalPredictions ? correctReps : null,
      incorrect_reps: hasTemporalPredictions ? incorrectReps : null,
      average_rom_deg: avgRom,
      target_rom_deg: targetRom,
      post_session_pain: input.session.post_session_pain,
      detected_errors_count: input.session.detected_violations.length,
    },
  };
}

export class SharingService {
  public async submitSessionSharingChoice(
    input: ShareSubmissionInput,
  ): Promise<ShareSubmissionResult> {
    const payload = buildConsentControlledSharePayload(input);

    const response = await apiClient.request<{
      share_preference: SharePreference;
      report: SessionReport;
    }>(`/sessions/${input.session.session_id}/share`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    return {
      sharePreference: response.share_preference,
      report: response.report,
      originalVideoUploaded:
        response.share_preference.mode === 'video' &&
        response.share_preference.video_uri !== null,
    };
  }
}

export const sharingService = new SharingService();
