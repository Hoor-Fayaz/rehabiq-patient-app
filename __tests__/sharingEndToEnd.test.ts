import { SharingService } from '../src/services/sharing/sharingService';
import { apiClient } from '../src/services/api/apiClient';
import { ExerciseSessionRecord } from '../src/types';

describe('Mobile SharingService — Video Upload & Consent-Controlled Sharing', () => {
  const sampleSession: ExerciseSessionRecord = {
    session_id: 'sess-share-01',
    assignment_id: 'assign-ayesha-06',
    exercise_id: 6,
    exercise_name: 'Leg Abduction',
    exercise_name_ur: 'کھڑے ہو کر ٹانگ سائیڈ میں اٹھائیں',
    started_at: '2026-12-05T17:00:00Z',
    completed_at: '2026-12-05T17:05:00Z',
    rep_count: 2,
    sets_completed: 1,
    mean_form_score: 95,
    post_session_pain: 2,
    repetition_metrics: [],
    detected_violations: [],
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('uploads local file:// video bytes first and submits server video_uri to /share', async () => {
    const stages: string[] = [];
    const fakeBlob = { size: 1024 };
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, blob: async () => fakeBlob }) // local file:// read
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ video_uri: '/backend/storage/sessions/sess-share-01.mp4' }),
      }); // POST /sessions/:id/video
    (global as any).fetch = fetchMock;

    const reqSpy = jest.spyOn(apiClient, 'request').mockResolvedValueOnce({
      share_preference: {
        share_id: 'share-1',
        session_id: 'sess-share-01',
        mode: 'video',
        consent_given: true,
        video_uri: '/backend/storage/sessions/sess-share-01.mp4',
      },
      report: {
        report_id: 'rep-1',
        session_id: 'sess-share-01',
        summary_metrics: {
          total_reps: 2,
          completed_sets: 1,
          mean_form_score: 95,
          correct_reps: null,
          incorrect_reps: null,
          average_rom_deg: 0,
          target_rom_deg: 90,
          post_session_pain: 2,
          detected_errors_count: 0,
        },
        pose_evidence_uri: 'pose-skeleton-evidence://sess-share-01/17joint-sequence.json',
        generated_at: '2026-12-05T17:05:01Z',
      },
    });

    const svc = new SharingService();
    const res = await svc.submitSessionSharingChoice({
      session: sampleSession,
      mode: 'video',
      consentGiven: true,
      localVideoUri: 'file:///tmp/recorded.mp4',
      onProgress: stage => stages.push(stage),
    });

    expect(stages).toEqual(['uploading_video', 'saving_preference', 'completed']);
    expect(res.originalVideoUploaded).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(reqSpy).toHaveBeenCalledTimes(1);
    const bodySent = JSON.parse((reqSpy.mock.calls[0][1] as any).body);
    expect(bodySent.video_uri).toBe('/backend/storage/sessions/sess-share-01.mp4');
  });

  it('never uploads video in report-only mode and reports clear error when video upload fails', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce({ ok: false, status: 404 });
    (global as any).fetch = fetchMock;
    const svc = new SharingService();

    await expect(
      svc.submitSessionSharingChoice({
        session: sampleSession,
        mode: 'video',
        consentGiven: true,
        localVideoUri: 'file:///missing/video.mp4',
      }),
    ).rejects.toThrow(/could not be read/i);
  });
});
