import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import {
  applyTherapistProtocolApproval,
  getActiveApprovedRules,
  getExerciseProtocolByAppId,
  getExerciseProtocolByOnnxId,
  MOBIPHYSIO_EXERCISE_PROTOCOLS,
} from '../src/data/exerciseProtocols';
import {
  analyzeHipFlexionFrame,
  analyzeLumbarFlexionFrame,
  analyzeMobiPhysioExerciseFrame,
  analyzeShoulderAbductionFrame,
  analyzeShoulderCircumductionFrame,
  analyzeShoulderExternalRotationFrame,
} from '../src/services/exerciseAnalysis';
import { GuidanceEngine } from '../src/services/exerciseAnalysis/guidanceEngine';
import { LiveCoachGuidanceAdapter } from '../src/services/rag/liveCoachAdapter';
import { AzureSpeechFeedbackService } from '../src/services/speech/azureSpeechService';
import { exerciseProtocolService } from '../src/services/protocols/protocolService';
import {
  MOBIPHYSIO_17_JOINT_ORDER,
} from '../src/services/ai/mobiphysioModelConfig';
import {
  OnnxRuntimeModuleLike,
  OnnxRuntimeTensorLike,
  RehabIQQualityOnnxService,
} from '../src/services/ai/rehabiqOnnxService';
import { usePoseTracking } from '../src/hooks/usePoseTracking';
import {
  DetectedPersonCandidate,
  ExerciseWithAssignment,
  Joint17Name,
  Joint17Point,
  NormalizedPoseFrame,
} from '../src/types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {},
  I18nManager: { isRTL: false, allowRTL: jest.fn() },
}));

function makeFrame(
  frameIndex: number,
  overrides: Partial<Record<Joint17Name, Partial<Joint17Point>>> = {},
  options?: { timestampMs?: number; personId?: string; defaultConfidence?: number },
): NormalizedPoseFrame {
  const defaultConf = options?.defaultConfidence ?? 0.92;
  const base: Record<Joint17Name, [number, number]> = {
    nose: [0.5, 0.15],
    left_eye: [0.52, 0.13],
    right_eye: [0.48, 0.13],
    left_ear: [0.54, 0.15],
    right_ear: [0.46, 0.15],
    left_shoulder: [0.58, 0.28],
    right_shoulder: [0.42, 0.28],
    left_elbow: [0.62, 0.43],
    right_elbow: [0.38, 0.43],
    left_wrist: [0.64, 0.56],
    right_wrist: [0.36, 0.56],
    left_hip: [0.55, 0.56],
    right_hip: [0.45, 0.56],
    left_knee: [0.55, 0.74],
    right_knee: [0.45, 0.74],
    left_ankle: [0.55, 0.91],
    right_ankle: [0.45, 0.91],
  };

  const joints = {} as Record<Joint17Name, Joint17Point>;
  const missingMask: boolean[] = [];

  MOBIPHYSIO_17_JOINT_ORDER.forEach((name, idx) => {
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
    timestampMs: options?.timestampMs ?? frameIndex * 50,
    source: 'MediaPipe',
    personId: options?.personId ?? 'patient-1',
    joints,
    missingMask,
  };
}

function makeCandidate(frame: NormalizedPoseFrame): DetectedPersonCandidate {
  const namedJoints: Partial<Record<Joint17Name, { x: number; y: number; confidence: number }>> = {};
  const rawLandmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0,
    confidence: 0,
  }));
  MOBIPHYSIO_17_JOINT_ORDER.forEach((name, idx) => {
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
    boundingBox: { minX: 0.2, minY: 0.1, maxX: 0.8, maxY: 0.95 },
    centerX: 0.5,
    centerY: 0.52,
    namedJoints,
    rawLandmarks,
    source: 'MediaPipe',
  };
}

function makeExercise(appId: number): ExerciseWithAssignment {
  const def = FIXED_12_EXERCISES.find(e => e.exercise_id === appId)!;
  return {
    ...def,
    isUnlocked: true,
    assignment: {
      assignment_id: `assign-${appId}`,
      patient_id: 'patient-1',
      exercise_id: appId,
      target_range: def.default_target_range,
      prescribed_sets: def.default_sets,
      prescribed_reps: def.default_reps,
      status: 'unlocked',
    },
  };
}

class MockOrtTensor implements OnnxRuntimeTensorLike {
  constructor(
    public type: string,
    public data: Float32Array | BigInt64Array,
    public dims: readonly number[],
  ) {}
}

describe('RehabIQ MobiPhysio Intelligent Physiotherapy Guidance System', () => {
  afterEach(() => {
    exerciseProtocolService.clearOverrides();
  });

  describe('1. Protocol Loading, Approval Governance & RBAC Permissions', () => {
    it('loads all 5 MobiPhysio protocols with pending approval and zero active unapproved rules', () => {
      expect(MOBIPHYSIO_EXERCISE_PROTOCOLS.length).toBe(5);

      const expectedPairs: Array<[number, 0 | 1 | 2 | 3 | 4, string]> = [
        [5, 0, 'Hip_Flexion'],
        [10, 1, 'Lumbar_Flexion'],
        [1, 2, 'Shoulder_Abduction'],
        [3, 3, 'Shoulder_Circumduction'],
        [2, 4, 'Shoulder_External_Rotation'],
      ];

      for (const [appId, onnxId, key] of expectedPairs) {
        const pByApp = getExerciseProtocolByAppId(appId);
        const pByOnnx = getExerciseProtocolByOnnxId(onnxId);
        expect(pByApp).not.toBeNull();
        expect(pByOnnx).toBe(pByApp);
        expect(pByApp!.exercise_key).toBe(key);
        expect(pByApp!.requires_therapist_approval).toBe(true);
        expect(pByApp!.approval_status).toBe('pending');
        expect(pByApp!.approving_therapist_id).toBeNull();
        // No unapproved rules may ever be activated
        expect(getActiveApprovedRules(pByApp)).toEqual([]);
        // Every unapproved rule threshold must remain null (never invented)
        for (const rule of pByApp!.error_detection_rules) {
          expect(rule.approved_threshold).toBeNull();
          expect(rule.approval_status).toBe('pending');
        }
      }

      // All 7 non-MobiPhysio exercises must return null
      for (const nonMobiAppId of [4, 6, 7, 8, 9, 11, 12]) {
        expect(getExerciseProtocolByAppId(nonMobiAppId)).toBeNull();
      }
    });

    it('forbids patients from approving or editing clinical protocol thresholds and allows therapists', () => {
      const saDraft = getExerciseProtocolByAppId(1)!;

      // Patient attempt MUST fail
      expect(() =>
        applyTherapistProtocolApproval(saDraft, {
          actor_role: 'patient',
          therapist_id: 'patient-ayesha-01',
          therapist_name: 'Ayesha Malik',
          protocol_version: '1.1.0',
          approved_rules: [
            { rule_id: 'SA_TRUNK_LEAN', approved_threshold: 12, severity: 'moderate' },
          ],
        }),
      ).toThrow(/Permission denied/i);

      // Therapist approval succeeds and activates ONLY explicitly approved rules
      const approved = exerciseProtocolService.approveProtocolWithRoleCheck(1, {
        actor_role: 'therapist',
        therapist_id: 'therapist-sana-01',
        therapist_name: 'Dr. Sana Khan',
        protocol_version: '1.1.0',
        approved_movement_parameters: {
          target_range_deg: 90,
          min_landmark_confidence: 0.4,
        },
        approved_rules: [
          {
            rule_id: 'SA_TRUNK_LEAN',
            approved_threshold: 12,
            severity: 'moderate',
            requires_therapist_review: true,
          },
        ],
      });

      expect(approved.approval_status).toBe('approved');
      expect(approved.approving_therapist_id).toBe('therapist-sana-01');
      expect(approved.protocol_version).toBe('1.1.0');
      const activeRules = getActiveApprovedRules(approved);
      expect(activeRules.length).toBe(1);
      expect(activeRules[0].rule_id).toBe('SA_TRUNK_LEAN');
      expect(activeRules[0].approved_threshold).toBe(12);
    });
  });

  describe('2. Five Exercise-Specific Movement Analyzers & Tracking Reliability', () => {
    it('computes Hip Flexion angles, trunk inclination, and phases (RAISING / LOWERING)', () => {
      const protocol = getExerciseProtocolByAppId(5)!;
      const f0 = makeFrame(0, {
        left_shoulder: { x: 0.5, y: 0.25 },
        left_hip: { x: 0.5, y: 0.55 },
        left_knee: { x: 0.5, y: 0.75 },
        left_ankle: { x: 0.5, y: 0.92 },
      });
      const r0 = analyzeHipFlexionFrame(f0, { protocol });
      expect(r0.isReliable).toBe(true);
      expect(r0.movementPhase).toBe('READY');
      expect(r0.measurements.hip_flexion_angle_deg).toBeLessThan(15);

      // Lift knee forward/upward to ~85° hip flexion
      const f1 = makeFrame(
        1,
        {
          left_shoulder: { x: 0.5, y: 0.25 },
          left_hip: { x: 0.5, y: 0.55 },
          left_knee: { x: 0.72, y: 0.56 },
          left_ankle: { x: 0.72, y: 0.78 },
        },
        { timestampMs: 100 },
      );
      const r1 = analyzeHipFlexionFrame(f1, { protocol, previousResult: r0 });
      expect(r1.isReliable).toBe(true);
      expect(r1.movementPhase).toBe('RAISING');
      expect(r1.measurements.hip_flexion_angle_deg!).toBeGreaterThan(70);
      expect(r1.angularVelocityDegPerSec!).toBeGreaterThan(0);
    });

    it('computes Lumbar Flexion trunk flexion angle, knee bend, and FLEXING phase', () => {
      const protocol = getExerciseProtocolByAppId(10)!;
      const upright = makeFrame(0, {
        left_shoulder: { x: 0.5, y: 0.24 },
        left_hip: { x: 0.5, y: 0.55 },
        left_knee: { x: 0.5, y: 0.76 },
        left_ankle: { x: 0.5, y: 0.92 },
      });
      const r0 = analyzeLumbarFlexionFrame(upright, { protocol });
      expect(r0.isReliable).toBe(true);
      expect(r0.movementPhase).toBe('READY');

      const flexed = makeFrame(
        1,
        {
          left_shoulder: { x: 0.72, y: 0.42 },
          left_hip: { x: 0.5, y: 0.55 },
          left_knee: { x: 0.5, y: 0.76 },
          left_ankle: { x: 0.5, y: 0.92 },
        },
        { timestampMs: 150 },
      );
      const r1 = analyzeLumbarFlexionFrame(flexed, { protocol, previousResult: r0 });
      expect(r1.isReliable).toBe(true);
      expect(r1.movementPhase).toBe('FLEXING');
      expect(r1.measurements.lumbar_flexion_angle_deg!).toBeGreaterThan(40);
      expect(r1.measurements.knee_flexion_angle_deg!).toBeGreaterThan(165);
    });

    it('computes Shoulder Abduction elevation, elbow extension, shoulder tilt, and trunk lean', () => {
      const protocol = getExerciseProtocolByAppId(1)!;
      const lifted = makeFrame(1, {
        left_shoulder: { x: 0.62, y: 0.28 },
        right_shoulder: { x: 0.46, y: 0.30 },
        left_hip: { x: 0.55, y: 0.56 },
        right_hip: { x: 0.45, y: 0.56 },
        left_elbow: { x: 0.78, y: 0.28 },
        left_wrist: { x: 0.92, y: 0.28 },
      });
      const res = analyzeShoulderAbductionFrame(lifted, { protocol });
      expect(res.isReliable).toBe(true);
      expect(res.measurements.shoulder_abduction_angle_deg!).toBeGreaterThan(75);
      expect(res.measurements.elbow_extension_angle_deg!).toBeGreaterThan(170);
      expect(res.measurements.trunk_inclination_deg!).toBeGreaterThan(0);
    });

    it('computes Shoulder Circumduction circular trajectory radius, circularity, and CIRCLING phase', () => {
      const protocol = getExerciseProtocolByAppId(3)!;
      const frames: NormalizedPoseFrame[] = [];
      for (let i = 0; i < 16; i++) {
        const theta = (i / 16) * Math.PI * 2;
        frames.push(
          makeFrame(
            i,
            {
              left_wrist: {
                x: 0.68 + Math.cos(theta) * 0.12,
                y: 0.34 + Math.sin(theta) * 0.12,
              },
              left_elbow: {
                x: 0.64 + Math.cos(theta) * 0.06,
                y: 0.34 + Math.sin(theta) * 0.06,
              },
            },
            { timestampMs: i * 50 },
          ),
        );
      }
      const res = analyzeShoulderCircumductionFrame(frames[frames.length - 1], {
        protocol,
        recentFrames: frames.slice(0, -1),
      });
      expect(res.isReliable).toBe(true);
      expect(res.movementPhase).toBe('CIRCLING');
      expect(res.measurements.circumduction_radius_norm!).toBeGreaterThan(0.2);
      expect(res.measurements.circumduction_circularity_ratio!).toBeGreaterThan(0.7);
    });

    it('computes Shoulder External Rotation angle, elbow 90° tuck, and elbow-trunk drift', () => {
      const protocol = getExerciseProtocolByAppId(2)!;
      const rotated = makeFrame(1, {
        left_shoulder: { x: 0.58, y: 0.28 },
        left_hip: { x: 0.58, y: 0.56 },
        left_elbow: { x: 0.62, y: 0.44 },
        left_wrist: { x: 0.76, y: 0.44 },
      });
      const res = analyzeShoulderExternalRotationFrame(rotated, { protocol });
      expect(res.isReliable).toBe(true);
      expect(res.measurements.external_rotation_angle_deg!).toBeGreaterThan(60);
      expect(res.measurements.elbow_flexion_angle_deg!).toBeGreaterThan(75);
      expect(res.measurements.elbow_flexion_angle_deg!).toBeLessThan(120);
      expect(res.measurements.elbow_trunk_drift_norm!).toBeGreaterThan(0);
    });

    it('returns unreliable result for missing or low-confidence landmarks and null for unsupported exercises', () => {
      const saProto = getExerciseProtocolByAppId(1)!;
      const missingWrist = makeFrame(0, { left_wrist: { isMissing: true, confidence: 0.05 } });
      const rMissing = analyzeShoulderAbductionFrame(missingWrist, { protocol: saProto });
      expect(rMissing.isReliable).toBe(false);
      expect(rMissing.trackingStatus).toBe('insufficient_landmarks');
      expect(rMissing.missingJoints).toContain('left_wrist');

      const lowConf = makeFrame(0, { left_elbow: { confidence: 0.15 } });
      const rLow = analyzeShoulderAbductionFrame(lowConf, { protocol: saProto });
      expect(rLow.isReliable).toBe(false);
      expect(rLow.trackingStatus).toBe('low_confidence');
      expect(rLow.lowConfidenceJoints).toContain('left_elbow');

      // Unsupported exercise (Squat, App ID 7) returns null from MobiPhysio analyzer dispatcher
      expect(
        analyzeMobiPhysioExerciseFrame({ frame: makeFrame(0), appExerciseId: 7 }),
      ).toBeNull();
    });
  });

  describe('3. Guidance Engine, Bilingual AI Coach & Cooldown Suppression', () => {
    it('never emits corrections when protocol is pending approval or tracking is unreliable', () => {
      const pendingProto = getExerciseProtocolByAppId(1)!;
      const engine = new GuidanceEngine();
      const leanFrame = makeFrame(0, {
        left_shoulder: { x: 0.72, y: 0.28 },
        right_shoulder: { x: 0.56, y: 0.28 },
        left_hip: { x: 0.55, y: 0.56 },
        right_hip: { x: 0.45, y: 0.56 },
      });
      const analysis = analyzeShoulderAbductionFrame(leanFrame, { protocol: pendingProto });

      const pendingOut = engine.evaluate({
        analysis,
        protocol: pendingProto,
        language: 'en',
      });
      expect(pendingOut.status).toBe('awaiting_protocol_approval');
      expect(pendingOut.activeCorrection).toBeNull();
      expect(pendingOut.shouldNotify).toBe(false);

      // Even with an approved protocol, unreliable tracking MUST suppress all corrections
      const approvedProto = applyTherapistProtocolApproval(pendingProto, {
        actor_role: 'therapist',
        therapist_id: 'therapist-sana-01',
        therapist_name: 'Dr. Sana Khan',
        protocol_version: '1.1.0',
        approved_rules: [
          { rule_id: 'SA_TRUNK_LEAN', approved_threshold: 10, severity: 'moderate' },
        ],
      });
      const unreliableAnalysis = analyzeShoulderAbductionFrame(
        makeFrame(1, { left_wrist: { isMissing: true } }),
        { protocol: approvedProto },
      );
      const unreliableOut = engine.evaluate({
        analysis: unreliableAnalysis,
        protocol: approvedProto,
        language: 'ur',
      });
      expect(unreliableOut.status).toBe('insufficient_tracking');
      expect(unreliableOut.activeCorrection).toBeNull();
    });

    it('emits approved EN/UR correction, suppresses repeated messages within cooldown, and delivers via AI Coach', async () => {
      const approvedProto = applyTherapistProtocolApproval(
        getExerciseProtocolByAppId(1)!,
        {
          actor_role: 'therapist',
          therapist_id: 'therapist-sana-01',
          therapist_name: 'Dr. Sana Khan',
          protocol_version: '1.1.0',
          approved_rules: [
            {
              rule_id: 'SA_TRUNK_LEAN',
              approved_threshold: 10,
              severity: 'moderate',
              cooldown_ms: 4000,
            },
          ],
        },
      );

      const engine = new GuidanceEngine({ globalCooldownMs: 2000 });
      const speechSvc = new AzureSpeechFeedbackService();
      speechSvc.configure({ enabled: true, minIntervalMs: 1000 });
      const speakSpy = jest
        .spyOn(speechSvc, 'speakCue')
        .mockResolvedValue({
          spoken: true,
          language: 'ur',
          voiceName: 'ur-PK-UzmaNeural',
          text: 'test',
          mode: 'azure-tts-backend',
        });
      const coachAdapter = new LiveCoachGuidanceAdapter(speechSvc);

      const leanFrameT1 = makeFrame(
        1,
        {
          left_shoulder: { x: 0.72, y: 0.28 },
          right_shoulder: { x: 0.56, y: 0.28 },
          left_hip: { x: 0.55, y: 0.56 },
          right_hip: { x: 0.45, y: 0.56 },
        },
        { timestampMs: 10000 },
      );
      const a1 = analyzeShoulderAbductionFrame(leanFrameT1, { protocol: approvedProto });
      const g1 = engine.evaluate({
        analysis: a1,
        protocol: approvedProto,
        language: 'ur',
      });

      expect(g1.status).toBe('correction_emitted');
      expect(g1.shouldNotify).toBe(true);
      expect(g1.activeCorrection!.ruleId).toBe('SA_TRUNK_LEAN');
      expect(g1.localizedCorrectionText).toBe(g1.activeCorrection!.correctionUr);

      const coachRes = await coachAdapter.deliverApprovedGuidance({
        exerciseNameEn: approvedProto.exercise_name_en,
        exerciseNameUr: approvedProto.exercise_name_ur,
        movementPhase: a1.movementPhase,
        violation: g1.activeCorrection!,
        language: 'ur',
        isTrackingReliable: true,
        isSessionPaused: false,
      });
      expect(coachRes.delivered).toBe(true);
      expect(speakSpy).toHaveBeenCalledWith(
        g1.activeCorrection!.correctionEn,
        g1.activeCorrection!.correctionUr,
        'ur',
        10000,
        false,
      );

      // 1 second later (< 4000ms cooldown): repeated message MUST be suppressed
      const leanFrameT2 = makeFrame(
        2,
        {
          left_shoulder: { x: 0.72, y: 0.28 },
          right_shoulder: { x: 0.56, y: 0.28 },
          left_hip: { x: 0.55, y: 0.56 },
          right_hip: { x: 0.45, y: 0.56 },
        },
        { timestampMs: 11000 },
      );
      const a2 = analyzeShoulderAbductionFrame(leanFrameT2, { protocol: approvedProto });
      const g2 = engine.evaluate({
        analysis: a2,
        protocol: approvedProto,
        language: 'en',
      });
      expect(g2.status).toBe('correction_suppressed_cooldown');
      expect(g2.shouldNotify).toBe(false);
      expect(g2.localizedCorrectionText).toBe(g2.activeCorrection!.correctionEn);

      // 5 seconds later (>= 4000ms cooldown): English correction emits cleanly
      const leanFrameT3 = makeFrame(
        3,
        {
          left_shoulder: { x: 0.72, y: 0.28 },
          right_shoulder: { x: 0.56, y: 0.28 },
          left_hip: { x: 0.55, y: 0.56 },
          right_hip: { x: 0.45, y: 0.56 },
        },
        { timestampMs: 15000 },
      );
      const a3 = analyzeShoulderAbductionFrame(leanFrameT3, { protocol: approvedProto });
      const g3 = engine.evaluate({
        analysis: a3,
        protocol: approvedProto,
        language: 'en',
      });
      expect(g3.status).toBe('correction_emitted');
      expect(g3.shouldNotify).toBe(true);
      expect(engine.getViolationHistory().length).toBe(2);
      expect(engine.getGuidanceHistory().length).toBe(2);

      // Coach MUST NOT speak when tracking becomes unreliable
      const suppressedUnreliable = await coachAdapter.deliverApprovedGuidance({
        exerciseNameEn: approvedProto.exercise_name_en,
        exerciseNameUr: approvedProto.exercise_name_ur,
        movementPhase: a3.movementPhase,
        violation: g3.activeCorrection!,
        language: 'en',
        isTrackingReliable: false,
        isSessionPaused: false,
      });
      expect(suppressedUnreliable.delivered).toBe(false);
      expect(suppressedUnreliable.suppressedReason).toBe('unreliable_tracking');
    });
  });

  describe('4. End-to-End Live Session States, Discomfort Safety & Session Report Generation', () => {
    it('tracks session states, camera tracking loss, discomfort pause, ONNX score, and separated session report', async () => {
      const approvedProto = applyTherapistProtocolApproval(
        getExerciseProtocolByAppId(1)!,
        {
          actor_role: 'therapist',
          therapist_id: 'therapist-sana-01',
          therapist_name: 'Dr. Sana Khan',
          protocol_version: '1.2.0',
          approved_rules: [
            {
              rule_id: 'SA_TRUNK_LEAN',
              approved_threshold: 10,
              severity: 'moderate',
              cooldown_ms: 2000,
              requires_therapist_review: true,
            },
          ],
        },
      );

      const runMock = jest.fn(async () => ({
        predicted_quality_score: new MockOrtTensor(
          'float32',
          new Float32Array([84.51]),
          [1],
        ),
      }));
      const mockOrt: OnnxRuntimeModuleLike = {
        InferenceSession: {
          create: jest.fn(async () => ({
            inputNames: ['pose_sequence', 'exercise_id'],
            outputNames: ['predicted_quality_score'],
            run: runMock,
            release: jest.fn(async () => undefined),
          })),
        },
        Tensor: MockOrtTensor,
      };
      const onnxSvc = new RehabIQQualityOnnxService({
        ortModule: mockOrt,
        resolveModelPath: () => 'model/onnx/rehabiq_mobiphysio_quality_v1.onnx',
      });
      const speechSvc = new AzureSpeechFeedbackService();
      jest.spyOn(speechSvc, 'speakCue').mockResolvedValue({
        spoken: true,
        language: 'en',
        voiceName: 'en-US-JennyNeural',
        text: 'ok',
        mode: 'azure-tts-backend',
      });
      const coachAdapter = new LiveCoachGuidanceAdapter(speechSvc);

      const shoulderAbduction = makeExercise(1);
      let hook!: ReturnType<typeof usePoseTracking>;
      const Harness: React.FC = () => {
        hook = usePoseTracking({
          exercise: shoulderAbduction,
          poseSource: 'MediaPipe',
          language: 'en',
          sessionId: 'sess-guidance-01',
          onnxService: onnxSvc,
          onnxInferenceIntervalMs: 500,
          protocolOverride: approvedProto,
          coachAdapter,
        });
        return null;
      };

      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(<Harness />);
      });
      expect(hook.sessionState).toBe('ready');

      // Feed 144 valid frames with a slight trunk lean at the end to trigger both ONNX & approved guidance
      await act(async () => {
        for (let i = 0; i < 143; i++) {
          const f = makeFrame(i, {}, { timestampMs: 1000 + i * 33 });
          await hook.ingestCameraPoseCandidates([makeCandidate(f)], 0.8, 0.85, f.timestampMs);
        }
        const leanFrame = makeFrame(
          143,
          {
            left_shoulder: { x: 0.72, y: 0.28 },
            right_shoulder: { x: 0.56, y: 0.28 },
            left_hip: { x: 0.55, y: 0.56 },
            right_hip: { x: 0.45, y: 0.56 },
          },
          { timestampMs: 1000 + 143 * 33 },
        );
        await hook.ingestCameraPoseCandidates(
          [makeCandidate(leanFrame)],
          0.8,
          0.85,
          leanFrame.timestampMs,
        );
      });

      expect(runMock).toHaveBeenCalledTimes(1);
      expect(hook.onnxQualityState.rawPredictedScore).toBeCloseTo(84.51, 2);
      expect(hook.sessionState).toBe('guidance_required');

      // Simulate camera tracking loss -> buffer resets & sessionState transitions to insufficient_tracking
      await act(async () => {
        await hook.ingestCameraPoseCandidates([], 0.8, 0.85, 8000);
      });
      expect(hook.sessionState).toBe('insufficient_tracking');
      expect(hook.onnxQualityState.bufferedFrames).toBe(0);

      // Patient reports discomfort -> pauses session cleanly without diagnosing
      await act(async () => {
        const cue = hook.reportDiscomfort('Mild shoulder ache');
        expect(cue.shouldPauseSession).toBe(true);
        expect(cue.textEn.toLowerCase()).toContain('physiotherapist');
      });
      expect(hook.isPausedByUser).toBe(true);
      expect(hook.sessionState).toBe('paused');

      // Build separated session assessment report
      const report = hook.buildSessionAssessmentReport(3);
      expect(report.protocol_version).toBe('1.2.0');
      expect(report.protocol_approval_status).toBe('approved');
      expect(report.approving_therapist_id).toBe('therapist-sana-01');
      expect(report.model_assessment.is_clinically_validated).toBe(false);
      expect(report.model_assessment.predictions.length).toBe(1);
      expect(report.model_assessment.mean_predicted_score).toBeCloseTo(84.51, 2);
      expect(report.rule_observations.approved_rule_violations.length).toBe(1);
      expect(report.rule_observations.guidance_delivered.length).toBe(1);
      expect(report.patient_reported.discomfort_reported).toBe(true);
      expect(report.patient_reported.post_session_pain).toBe(3);
      expect(report.pause_count).toBe(1);

      await act(async () => {
        renderer.unmount();
      });
      await onnxSvc.dispose();
    });
  });

  describe('5. Real MobiPhysio Recording Integration Check', () => {
    it('processes real held-out MobiPhysio fixture frames across all 5 exercise analyzers without crashing', () => {
      const fixtures = require('../src/assets/models/Five_Exercise_Real_Test_Fixtures.json');
      const mapping: Array<{ key: string; appId: number; onnxId: number }> = [
        { key: 'Hip_Flexion', appId: 5, onnxId: 0 },
        { key: 'Lumbar_Flexion', appId: 10, onnxId: 1 },
        { key: 'Shoulder_Abduction', appId: 1, onnxId: 2 },
        { key: 'Shoulder_Circumduction', appId: 3, onnxId: 3 },
        { key: 'Shoulder_External_Rotation', appId: 2, onnxId: 4 },
      ];

      for (const item of mapping) {
        const fx = fixtures[item.key];
        expect(fx.exercise_id).toBe(item.onnxId);
        // Convert frame 0 from real MobiPhysio 17x4 values into a NormalizedPoseFrame
        const row: number[] = fx.input[0];
        const joints = {} as Record<Joint17Name, Joint17Point>;
        const missingMask: boolean[] = [];
        MOBIPHYSIO_17_JOINT_ORDER.forEach((jName, jIdx) => {
          const x = row[jIdx * 4];
          const y = row[jIdx * 4 + 1];
          const z = row[jIdx * 4 + 2];
          const conf = row[jIdx * 4 + 3];
          joints[jName] = {
            index: jIdx,
            name: jName,
            x,
            y,
            z,
            confidence: conf,
            isMissing: false,
            isInterpolated: false,
          };
          missingMask.push(false);
        });
        const realFrame: NormalizedPoseFrame = {
          frameIndex: 0,
          timestampMs: 1000,
          source: 'MediaPipe',
          personId: 'mobiphysio-subject',
          joints,
          missingMask,
        };
        const out = analyzeMobiPhysioExerciseFrame({
          frame: realFrame,
          appExerciseId: item.appId,
        });
        expect(out).not.toBeNull();
        expect(out!.exerciseId).toBe(item.appId);
        expect(out!.onnxExerciseId).toBe(item.onnxId);
      }
    });
  });
});
