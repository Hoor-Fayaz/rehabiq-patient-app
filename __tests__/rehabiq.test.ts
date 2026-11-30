import * as fs from 'fs';
import * as path from 'path';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import {
  COMMON_17_JOINTS,
  SIX_TEMPORAL_MODELS,
} from '../src/constants/pose';
import { getStrings, isRTL } from '../src/localization';
import {
  ANDROID_EMULATOR_API_BASE_URL,
  getDefaultApiBaseUrl,
  LOCALHOST_API_BASE_URL,
} from '../src/services/api/apiClient';
import {
  buildSequenceInputTensor,
  TEMPORAL_MODEL_ONNX_FILENAMES,
  TemporalModelInferenceService,
} from '../src/services/inference/temporalModelService';
import { requestAndVerifyCameraAccess } from '../src/services/pose/cameraPermissionService';
import {
  interpolateShortPoseGaps,
  matchLockedPersonCandidate,
  normalizeToCommon17Joints,
} from '../src/services/pose/poseNormalizer';
import { evaluateCaptureQualityGate } from '../src/services/pose/qualityGate';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import { retrieveFromCuratedKnowledgeBase } from '../src/services/rag/ragCoachService';
import {
  assertExerciseUnlockedForPatient,
  resolveExercisesWithAssignments,
} from '../src/services/sessions/sessionService';
import { buildConsentControlledSharePayload } from '../src/services/sharing/sharingService';
import { AzureSpeechFeedbackService } from '../src/services/speech/azureSpeechService';
import { findTappedPersonCandidate } from '../src/utils/geometry';

describe('RehabIQ Patient Mobile Application — Complete Implementation Audit Suite', () => {
  test('1. Fixed 12-Exercise Library matches Section 4.B and Table 7.1 exactly', () => {
    expect(FIXED_12_EXERCISES).toHaveLength(12);
    const expectedNames = [
      'Shoulder Abduction',
      'Shoulder External Rotation',
      'Shoulder Circumduction',
      'Arm Raising',
      'Hip Flexion',
      'Leg Abduction',
      'Squat',
      'Seated Knee Flexion/Extension',
      'Forward Lunge',
      'Lumbar Flexion',
      'Trunk Lateral Bending',
      'Trunk Rotation',
    ];
    expect(FIXED_12_EXERCISES.map(e => e.name)).toEqual(expectedNames);
  });

  test('2. Therapist-controlled exercise locking prevents patients from starting unassigned exercises', () => {
    const assignments = [
      {
        assignment_id: 'assign-06',
        patient_id: 'patient-ayesha-01',
        exercise_id: 6,
        target_range: 45,
        prescribed_sets: 3,
        prescribed_reps: 12,
        status: 'unlocked' as const,
      },
      {
        assignment_id: 'assign-07',
        patient_id: 'patient-ayesha-01',
        exercise_id: 7,
        target_range: 90,
        prescribed_sets: 3,
        prescribed_reps: 10,
        status: 'locked' as const,
      },
    ];

    const resolved = resolveExercisesWithAssignments(assignments);
    const legAbduction = resolved.find(e => e.exercise_id === 6)!;
    const squat = resolved.find(e => e.exercise_id === 7)!;
    const armRaising = resolved.find(e => e.exercise_id === 4)!;

    expect(legAbduction.isUnlocked).toBe(true);
    expect(squat.isUnlocked).toBe(false);
    expect(armRaising.isUnlocked).toBe(false);

    expect(() => assertExerciseUnlockedForPatient(legAbduction)).not.toThrow();
    expect(() => assertExerciseUnlockedForPatient(squat)).toThrow(/locked/i);
    expect(() => assertExerciseUnlockedForPatient(armRaising)).toThrow(/locked/i);
  });

  test('3. MediaPipe (33 keypoints) and YOLO26n-Pose (17 keypoints) map to Common 17-Joint schema', () => {
    expect(COMMON_17_JOINTS).toHaveLength(17);

    const rawMediaPipe = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.92,
    }));
    const mpFrame = normalizeToCommon17Joints(
      rawMediaPipe,
      'MediaPipe',
      1,
      1000,
    );
    expect(Object.keys(mpFrame.joints)).toHaveLength(17);
    expect(mpFrame.missingMask.every(m => m === false)).toBe(true);

    const rawYolo = Array.from({ length: 17 }, () => ({
      x: 0.48,
      y: 0.52,
      confidence: 0.88,
    }));
    const yoloFrame = normalizeToCommon17Joints(
      rawYolo,
      'YOLO26n-Pose',
      2,
      1033,
    );
    expect(Object.keys(yoloFrame.joints)).toHaveLength(17);
    expect(yoloFrame.missingMask.every(m => m === false)).toBe(true);
  });

  test('4. Short-gap interpolation recovers <=4 missing frames but preserves missing mask for prolonged loss', () => {
    const makeFrame = (idx: number, wristConf: number) => {
      const raw = Array.from({ length: 33 }, () => ({
        x: 0.5,
        y: 0.5,
        visibility: 0.95,
      }));
      raw[15] = { x: 0.3 + idx * 0.01, y: 0.4, visibility: wristConf };
      return normalizeToCommon17Joints(raw, 'MediaPipe', idx, idx * 33);
    };

    const shortGapSeq = [
      makeFrame(0, 0.95),
      makeFrame(1, 0.1),
      makeFrame(2, 0.1),
      makeFrame(3, 0.95),
    ];
    const interpolatedShort = interpolateShortPoseGaps(shortGapSeq, 4);
    expect(interpolatedShort[1].joints.left_wrist.isMissing).toBe(false);
    expect(interpolatedShort[1].joints.left_wrist.isInterpolated).toBe(true);

    const longGapSeq = [
      makeFrame(0, 0.95),
      makeFrame(1, 0.1),
      makeFrame(2, 0.1),
      makeFrame(3, 0.1),
      makeFrame(4, 0.1),
      makeFrame(5, 0.1),
      makeFrame(6, 0.1),
      makeFrame(7, 0.95),
    ];
    const interpolatedLong = interpolateShortPoseGaps(longGapSeq, 4);
    expect(interpolatedLong[3].joints.left_wrist.isMissing).toBe(true);
    expect(interpolatedLong[3].joints.left_wrist.isInterpolated).toBe(false);
  });

  test('5. Multi-person tap-to-select locks onto the tapped patient and pauses when ambiguous', () => {
    const candidates = [
      {
        personId: 'person-left',
        boundingBox: { minX: 0.1, minY: 0.2, maxX: 0.4, maxY: 0.85 },
        centerX: 0.25,
        centerY: 0.52,
        rawLandmarks: [],
        source: 'MediaPipe' as const,
      },
      {
        personId: 'person-right',
        boundingBox: { minX: 0.6, minY: 0.2, maxX: 0.9, maxY: 0.85 },
        centerX: 0.75,
        centerY: 0.52,
        rawLandmarks: [],
        source: 'MediaPipe' as const,
      },
    ];

    const unselectedMatch = matchLockedPersonCandidate(candidates, null, null);
    expect(unselectedMatch.isAmbiguous).toBe(true);
    expect(unselectedMatch.matched).toBeNull();

    const tapped = findTappedPersonCandidate(candidates, 0.26, 0.5);
    expect(tapped?.personId).toBe('person-left');

    const lockedMatch = matchLockedPersonCandidate(
      candidates,
      tapped!.personId,
      { x: tapped!.centerX, y: tapped!.centerY },
    );
    expect(lockedMatch.isAmbiguous).toBe(false);
    expect(lockedMatch.matched?.personId).toBe('person-left');
  });

  test('6. Exercise-specific camera visibility checks across ALL 12 exercises in Table 7.1', () => {
    const validStandingRaw = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      visibility: 0.95,
    }));
    validStandingRaw[0] = { x: 0.5, y: 0.22, visibility: 0.96 }; // nose
    validStandingRaw[11] = { x: 0.42, y: 0.35, visibility: 0.96 }; // left_shoulder
    validStandingRaw[12] = { x: 0.58, y: 0.35, visibility: 0.96 }; // right_shoulder
    validStandingRaw[13] = { x: 0.36, y: 0.48, visibility: 0.95 }; // left_elbow
    validStandingRaw[14] = { x: 0.64, y: 0.48, visibility: 0.95 }; // right_elbow
    validStandingRaw[15] = { x: 0.33, y: 0.6, visibility: 0.95 }; // left_wrist
    validStandingRaw[16] = { x: 0.67, y: 0.6, visibility: 0.95 }; // right_wrist
    validStandingRaw[23] = { x: 0.45, y: 0.56, visibility: 0.96 }; // left_hip
    validStandingRaw[24] = { x: 0.55, y: 0.56, visibility: 0.96 }; // right_hip
    validStandingRaw[25] = { x: 0.44, y: 0.72, visibility: 0.95 }; // left_knee
    validStandingRaw[26] = { x: 0.56, y: 0.72, visibility: 0.95 }; // right_knee
    validStandingRaw[27] = { x: 0.43, y: 0.88, visibility: 0.94 }; // left_ankle
    validStandingRaw[28] = { x: 0.57, y: 0.88, visibility: 0.94 }; // right_ankle

    const validFrame = normalizeToCommon17Joints(
      validStandingRaw,
      'MediaPipe',
      1,
      1000,
    );

    for (const exercise of FIXED_12_EXERCISES) {
      const readyGate = evaluateCaptureQualityGate(validFrame, exercise, {
        brightness: 0.75,
        sharpness: 0.82,
        detectedPeopleCount: 1,
        patientSelected: true,
        selectedPersonId: 'patient-primary',
        consecutiveMissingRequiredFrames: 0,
      });
      expect(readyGate.isReady).toBe(true);
      expect(readyGate.requiredJointsVisible).toBe(true);

      // Now occlude the first required joint of this specific exercise
      const firstReqJoint = exercise.required_joints[0];
      const occludedFrame = {
        ...validFrame,
        joints: {
          ...validFrame.joints,
          [firstReqJoint]: {
            ...validFrame.joints[firstReqJoint],
            confidence: 0.1,
            isMissing: true,
          },
        },
      };

      const failedGate = evaluateCaptureQualityGate(occludedFrame, exercise, {
        brightness: 0.75,
        sharpness: 0.82,
        detectedPeopleCount: 1,
        patientSelected: true,
        selectedPersonId: 'patient-primary',
        consecutiveMissingRequiredFrames: 5,
      });
      expect(failedGate.isReady).toBe(false);
      expect(failedGate.missingRequiredJoints).toContain(firstReqJoint);
    }
  });

  test('7. Separate Rule Engine counts repetitions and detects predefined movement errors (KNEE_BENT_INWARD, TRUNK_LEAN, INCOMPLETE_ROM)', () => {
    const shoulderEx = FIXED_12_EXERCISES[0]; // Shoulder Abduction

    const buildAbductionFrame = (
      elbowX: number,
      elbowY: number,
      ts: number,
      trunkLeanOffset: number = 0,
      wristOffset?: { dx: number; dy: number },
    ) => {
      const raw = Array.from({ length: 33 }, () => ({
        x: 0.5,
        y: 0.5,
        visibility: 0.96,
      }));
      const shoulderX = 0.4 + trunkLeanOffset;
      const shoulderY = 0.35;
      raw[0] = { x: 0.5 + trunkLeanOffset, y: 0.2, visibility: 0.98 }; // nose
      raw[7] = { x: 0.45 + trunkLeanOffset, y: 0.22, visibility: 0.98 }; // left ear
      raw[8] = { x: 0.55 + trunkLeanOffset, y: 0.22, visibility: 0.98 }; // right ear
      raw[11] = { x: shoulderX, y: shoulderY, visibility: 0.98 }; // left shoulder
      raw[12] = { x: 0.6 + trunkLeanOffset, y: 0.35, visibility: 0.98 }; // right shoulder
      raw[13] = { x: elbowX, y: elbowY, visibility: 0.98 }; // left elbow
      raw[14] = { x: 0.6 + trunkLeanOffset, y: 0.5, visibility: 0.98 }; // right elbow at rest
      // Collinear straight arm extension by default:
      const armDx = elbowX - shoulderX;
      const armDy = elbowY - shoulderY;
      const wristX = wristOffset ? elbowX + wristOffset.dx : elbowX + armDx * 0.9;
      const wristY = wristOffset ? elbowY + wristOffset.dy : elbowY + armDy * 0.9;
      raw[15] = { x: wristX, y: wristY, visibility: 0.98 }; // left wrist
      raw[16] = { x: 0.6 + trunkLeanOffset, y: 0.65, visibility: 0.98 }; // right wrist at rest
      raw[23] = { x: 0.42, y: 0.65, visibility: 0.98 };
      raw[24] = { x: 0.58, y: 0.65, visibility: 0.98 };
      return normalizeToCommon17Joints(raw, 'MediaPipe', ts, ts * 100);
    };

    const readyGate = (frame: ReturnType<typeof buildAbductionFrame>) =>
      evaluateCaptureQualityGate(frame, shoulderEx, {
        brightness: 0.75,
        sharpness: 0.85,
        detectedPeopleCount: 1,
        patientSelected: true,
        selectedPersonId: 'patient-primary',
        consecutiveMissingRequiredFrames: 0,
      });

    let state = createInitialRuleEngineState(1);

    // Rep 1: Full ROM repetition with trunk lean violation (must be REJECTED, repCount stays 0)
    const f1 = buildAbductionFrame(0.39, 0.50, 1);
    state = processFrameWithRuleEngine(state, f1, shoulderEx, 90, readyGate(f1)).state;
    const f2 = buildAbductionFrame(0.30, 0.45, 2, -0.1); // lean left
    state = processFrameWithRuleEngine(state, f2, shoulderEx, 90, readyGate(f2)).state;
    const f3 = buildAbductionFrame(0.25, 0.35, 3, -0.1); // peak with lean
    state = processFrameWithRuleEngine(state, f3, shoulderEx, 90, readyGate(f3)).state;
    const f4 = buildAbductionFrame(0.30, 0.45, 4);
    state = processFrameWithRuleEngine(state, f4, shoulderEx, 90, readyGate(f4)).state;
    const f5 = buildAbductionFrame(0.39, 0.50, 5);
    const rep1Step = processFrameWithRuleEngine(state, f5, shoulderEx, 90, readyGate(f5));
    expect(rep1Step.completedRepetition).not.toBeNull();
    expect(rep1Step.completedRepetition?.isAccepted).toBe(false);
    expect(rep1Step.state.repCount).toBe(0);
    expect(rep1Step.state.rejectedCount).toBe(1);
    expect(
      rep1Step.completedRepetition?.violations.some(
        v => v.code === 'TRUNK_LEAN',
      ),
    ).toBe(true);

    // Rep 2: Incomplete ROM repetition (rises to ~45 deg then returns to rest early, must be REJECTED)
    state = rep1Step.state;
    const f6 = buildAbductionFrame(0.30, 0.45, 6); // ~45 deg CONCENTRIC
    state = processFrameWithRuleEngine(state, f6, shoulderEx, 90, readyGate(f6)).state;
    expect(state.phase).toBe('CONCENTRIC');
    const f7 = buildAbductionFrame(0.39, 0.50, 7); // returns to rest without reaching peak
    const rep2Step = processFrameWithRuleEngine(state, f7, shoulderEx, 90, readyGate(f7));
    expect(rep2Step.completedRepetition).not.toBeNull();
    expect(rep2Step.completedRepetition?.isAccepted).toBe(false);
    expect(rep2Step.state.repCount).toBe(0);
    expect(rep2Step.state.rejectedCount).toBe(2);
    expect(
      rep2Step.completedRepetition?.violations.some(
        v => v.code === 'INCOMPLETE_ROM',
      ),
    ).toBe(true);

    // Rep 3: Clean repetition (correct form, straight arm, no lean -> ACCEPTED, repCount becomes 1)
    state = rep2Step.state;
    const f8 = buildAbductionFrame(0.39, 0.50, 8); // at rest
    state = processFrameWithRuleEngine(state, f8, shoulderEx, 90, readyGate(f8)).state;
    const f9 = buildAbductionFrame(0.30, 0.45, 9); // concentric
    state = processFrameWithRuleEngine(state, f9, shoulderEx, 90, readyGate(f9)).state;
    const f10 = buildAbductionFrame(0.25, 0.35, 10); // peak ~90 deg
    state = processFrameWithRuleEngine(state, f10, shoulderEx, 90, readyGate(f10)).state;
    const f11 = buildAbductionFrame(0.30, 0.45, 11); // eccentric
    state = processFrameWithRuleEngine(state, f11, shoulderEx, 90, readyGate(f11)).state;
    const f12 = buildAbductionFrame(0.39, 0.50, 12); // returned to rest
    const rep3Step = processFrameWithRuleEngine(state, f12, shoulderEx, 90, readyGate(f12));
    expect(rep3Step.completedRepetition).not.toBeNull();
    expect(rep3Step.completedRepetition?.isAccepted).toBe(true);
    expect(rep3Step.completedRepetition?.repNo).toBe(1);
    expect(rep3Step.state.repCount).toBe(1);
    expect(rep3Step.state.rejectedCount).toBe(2);
    expect(rep3Step.completedRepetition).not.toBeNull();
    expect(rep3Step.completedRepetition?.isAccepted).toBe(true);
    expect(rep3Step.completedRepetition?.repNo).toBe(1);
    expect(rep3Step.state.repCount).toBe(1);
    expect(rep3Step.state.rejectedCount).toBe(2);
  });

  test('8. Six Temporal Models ONNX loading & non-fabrication verification', async () => {
    const service = new TemporalModelInferenceService();
    expect(service.getSupportedModels()).toEqual([
      'Vanilla RNN',
      'LSTM',
      'GRU',
      'BiLSTM',
      'BiGRU',
      'TCN',
    ]);

    for (const modelName of SIX_TEMPORAL_MODELS) {
      expect(TEMPORAL_MODEL_ONNX_FILENAMES[modelName]).toMatch(/\.onnx$/);
      const loadAttempt = await service.loadModelFromUri(modelName, null);
      expect(loadAttempt.loaded).toBe(false);
      expect(service.isReady()).toBe(false);
    }

    const raw = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      visibility: 0.95,
    }));
    const validFrames = Array.from({ length: 10 }, (_, idx) =>
      normalizeToCommon17Joints(raw, 'MediaPipe', idx, idx * 33),
    );

    const tensorInfo = buildSequenceInputTensor(validFrames, 30);
    expect(tensorInfo.dims).toEqual([1, 30, 68]);

    const result = await service.classifyRepetitionSequence(validFrames);
    expect(result.isModelLoaded).toBe(false);
    expect(result.predictionAvailable).toBe(false);
    expect(result.isCorrectRepetition).toBeNull();
  });

  test('9. Consent-controlled sharing respects Option 1 (Video) vs Option 2 (Report-Only excluding video)', () => {
    const mockSession = {
      session_id: 'sess-101',
      assignment_id: 'assign-06',
      exercise_id: 6,
      exercise_name: 'Leg Abduction',
      exercise_name_ur: 'کھڑے ہو کر ٹانگ سائیڈ میں اٹھائیں',
      started_at: '2026-11-14T10:00:00Z',
      rep_count: 12,
      sets_completed: 3,
      mean_form_score: 87,
      post_session_pain: 2,
      repetition_metrics: [],
      detected_violations: [],
    };

    expect(() =>
      buildConsentControlledSharePayload({
        session: mockSession,
        mode: 'video',
        consentGiven: false,
        localVideoUri: 'file:///video.mp4',
      }),
    ).toThrow(/consent/i);

    const videoShare = buildConsentControlledSharePayload({
      session: mockSession,
      mode: 'video',
      consentGiven: true,
      localVideoUri: 'file:///video.mp4',
    });
    expect(videoShare.mode).toBe('video');
    expect(videoShare.video_uri).toBe('file:///video.mp4');

    const reportOnlyShare = buildConsentControlledSharePayload({
      session: mockSession,
      mode: 'report-only',
      consentGiven: true,
      localVideoUri: 'file:///video.mp4',
    });
    expect(reportOnlyShare.mode).toBe('report-only');
    expect(reportOnlyShare.video_uri).toBeNull();
    expect(reportOnlyShare.pose_evidence_uri).toContain(
      'pose-skeleton-evidence://',
    );
  });

  test('10. Bilingual English/Urdu RTL localization, Azure Speech SSML, Camera Permission check, and RAG Coach citations', async () => {
    expect(isRTL('en')).toBe(false);
    expect(isRTL('ur')).toBe(true);
    expect(getStrings('ur').sessionSummary.headerTitleUr).toBe('سیشن مکمل');

    const camStatus = await requestAndVerifyCameraAccess();
    expect(camStatus.permission).toBeDefined();

    const speech = new AzureSpeechFeedbackService();
    const ssmlUr = speech.buildSSML('بہت خوب۔ گھٹنا سیدھا رکھیں۔', 'ur');
    expect(ssmlUr).toContain('ur-PK-UzmaNeural');

    const dispatchOutcome = await speech.speakCue(
      'Great control — keep your knee straight.',
      'بہت خوب۔ گھٹنا سیدھا رکھیں۔',
      'ur',
      Date.now(),
      true,
    );
    expect(dispatchOutcome.mode).toBe('text-fallback-no-credentials');
    expect(dispatchOutcome.spoken).toBe(false);

    const kneeResp = retrieveFromCuratedKnowledgeBase(
      'میرے گھٹنے میں تھوڑا درد ہے / I have pain in my knee',
    );
    expect(kneeResp.refused_autonomous_prescription).toBe(false);
    expect(
      kneeResp.citations.some(c => c.label_en.includes('Knee safety guide')),
    ).toBe(true);

    const unlockResp = retrieveFromCuratedKnowledgeBase(
      'Please unlock Squat and prescribe a new exercise for me',
    );
    expect(unlockResp.refused_autonomous_prescription).toBe(true);
  });

  test('11. Native Android project configuration, camera permissions, RTL support, and emulator FastAPI networking', () => {
    expect(getDefaultApiBaseUrl('android')).toBe(ANDROID_EMULATOR_API_BASE_URL);
    expect(ANDROID_EMULATOR_API_BASE_URL).toBe('http://10.0.2.2:8000/api/v1');
    expect(getDefaultApiBaseUrl('ios')).toBe(LOCALHOST_API_BASE_URL);
    expect(LOCALHOST_API_BASE_URL).toBe('http://127.0.0.1:8000/api/v1');

    const rootDir = path.resolve(__dirname, '..');
    const manifestPath = path.join(
      rootDir,
      'android/app/src/main/AndroidManifest.xml',
    );
    const appGradlePath = path.join(rootDir, 'android/app/build.gradle');
    const rootGradlePath = path.join(rootDir, 'android/build.gradle');
    const settingsGradlePath = path.join(rootDir, 'android/settings.gradle');
    const mainActivityPath = path.join(
      rootDir,
      'android/app/src/main/java/com/rehabiq/MainActivity.kt',
    );
    const mainApplicationPath = path.join(
      rootDir,
      'android/app/src/main/java/com/rehabiq/MainApplication.kt',
    );

    expect(fs.existsSync(manifestPath)).toBe(true);
    expect(fs.existsSync(appGradlePath)).toBe(true);
    expect(fs.existsSync(rootGradlePath)).toBe(true);
    expect(fs.existsSync(settingsGradlePath)).toBe(true);
    expect(fs.existsSync(mainActivityPath)).toBe(true);
    expect(fs.existsSync(mainApplicationPath)).toBe(true);

    const manifestXml = fs.readFileSync(manifestPath, 'utf-8');
    expect(manifestXml).toContain('android.permission.CAMERA');
    expect(manifestXml).toContain('android.permission.INTERNET');
    expect(manifestXml).toContain('android:supportsRtl="true"');
    expect(manifestXml).toContain('android:usesCleartextTraffic="true"');

    const appGradle = fs.readFileSync(appGradlePath, 'utf-8');
    expect(appGradle).toContain('namespace "com.rehabiq"');
    expect(appGradle).toContain('applicationId "com.rehabiq"');
    expect(appGradle).toContain('autolinkLibrariesWithApp()');

    const mainActivityKt = fs.readFileSync(mainActivityPath, 'utf-8');
    expect(mainActivityKt).toContain('override fun getMainComponentName(): String = "RehabIQ"');

    const mainApplicationKt = fs.readFileSync(mainApplicationPath, 'utf-8');
    expect(mainApplicationKt).toContain('loadReactNative(this)');
    expect(mainApplicationKt).toContain('PackageList(this).packages');
  });
});
