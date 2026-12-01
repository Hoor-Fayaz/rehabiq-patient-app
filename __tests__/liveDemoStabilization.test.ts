import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import {
  buildPoseSequenceTensorFromFrames,
  validatePoseFrameForOnnx,
} from '../src/services/ai/poseSequenceBuffer';
import { MOBIPHYSIO_17_JOINT_ORDER } from '../src/services/ai/mobiphysioModelConfig';
import { evaluateCaptureQualityGate } from '../src/services/pose/qualityGate';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import { analyzeMobiPhysioExerciseFrame } from '../src/services/exerciseAnalysis';
import { GuidanceEngine } from '../src/services/exerciseAnalysis/guidanceEngine';
import {
  getExerciseProtocolByAppId,
  MOBIPHYSIO_EXERCISE_PROTOCOLS,
} from '../src/data/exerciseProtocols';
import { Joint17Name, Joint17Point, NormalizedPoseFrame } from '../src/types';

function makeStandingFrame(
  timestampMs: number,
  overrides: Partial<Record<Joint17Name, Partial<Joint17Point>>> = {},
): NormalizedPoseFrame {
  const defaults: Record<Joint17Name, [number, number, number]> = {
    nose: [0.50, 0.22, -0.25],
    left_eye: [0.51, 0.21, -0.24],
    right_eye: [0.49, 0.21, -0.24],
    left_ear: [0.53, 0.22, -0.18],
    right_ear: [0.47, 0.22, -0.18],
    left_shoulder: [0.58, 0.30, -0.05],
    right_shoulder: [0.42, 0.30, -0.05],
    left_elbow: [0.60, 0.42, -0.02],
    right_elbow: [0.40, 0.42, -0.02],
    left_wrist: [0.60, 0.54, -0.04],
    right_wrist: [0.40, 0.54, -0.04],
    left_hip: [0.55, 0.50, -0.01],
    right_hip: [0.45, 0.50, 0.01],
    left_knee: [0.55, 0.66, 0.04],
    right_knee: [0.45, 0.66, 0.04],
    left_ankle: [0.55, 0.82, 0.12],
    right_ankle: [0.45, 0.82, 0.12],
  };

  const joints = {} as Record<Joint17Name, Joint17Point>;
  const missingMask: boolean[] = [];

  MOBIPHYSIO_17_JOINT_ORDER.forEach((name, idx) => {
    const [x, y, z] = defaults[name];
    const ov = overrides[name] ?? {};
    const isMissing = ov.isMissing ?? false;
    joints[name] = {
      index: idx,
      name,
      x: ov.x ?? x,
      y: ov.y ?? y,
      z: ov.z ?? z,
      confidence: ov.confidence ?? (isMissing ? 0.05 : 0.96),
      isMissing,
      isInterpolated: false,
    };
    missingMask.push(isMissing);
  });

  return {
    timestampMs,
    frameIndex: Math.round(timestampMs / 33),
    source: 'MediaPipe',
    personId: 'demo-patient',
    joints,
    missingMask,
  };
}

function makeSupineFrame(
  timestampMs: number,
  flexionDeg: number,
  overrides: Partial<Record<Joint17Name, Partial<Joint17Point>>> = {},
): NormalizedPoseFrame {
  // Patient lying horizontally on a mat: head on right (x~0.76), hips center (x=0.50, y=0.52),
  // legs extending left (x~0.20..0.34). Lifting left knee/leg upward (-Y) by flexionDeg.
  const rad = (flexionDeg * Math.PI) / 180;
  const thighLen = 0.16;
  const shinLen = 0.16;
  const hipX = 0.50;
  const hipY = 0.52;
  const kneeX = hipX - thighLen * Math.cos(rad);
  const kneeY = hipY - thighLen * Math.sin(rad);
  const ankleX = kneeX - shinLen * Math.cos(Math.max(0, rad - 0.35));
  const ankleY = kneeY - shinLen * Math.sin(Math.max(0, rad - 0.35));

  const defaults: Record<Joint17Name, [number, number, number, number, boolean]> = {
    nose: [0.78, 0.50, -0.10, 0.98, false],
    left_eye: [0.79, 0.49, -0.14, 0.98, false],
    right_eye: [0.79, 0.50, -0.06, 0.97, false],
    left_ear: [0.76, 0.50, -0.22, 0.97, false],
    right_ear: [0.76, 0.51, 0.02, 0.95, false],
    left_shoulder: [0.70, 0.52, -0.26, 0.99, false],
    right_shoulder: [0.70, 0.53, 0.24, 0.96, false],
    left_elbow: [0.60, 0.53, -0.30, 0.95, false],
    right_elbow: [0.60, 0.54, 0.25, 0.08, true], // far-side occluded arm
    left_wrist: [0.51, 0.53, -0.28, 0.92, false],
    right_wrist: [0.51, 0.54, 0.22, 0.05, true], // far-side occluded wrist
    left_hip: [hipX, hipY, -0.17, 0.99, false],
    right_hip: [hipX, hipY + 0.01, 0.17, 0.97, false],
    left_knee: [kneeX, kneeY, -0.16, 0.98, false],
    right_knee: [0.34, 0.53, 0.18, 0.85, false],
    left_ankle: [ankleX, ankleY, -0.15, 0.97, false],
    right_ankle: [0.19, 0.53, 0.20, 0.80, false],
  };

  const joints = {} as Record<Joint17Name, Joint17Point>;
  const missingMask: boolean[] = [];

  MOBIPHYSIO_17_JOINT_ORDER.forEach((name, idx) => {
    const [x, y, z, c, miss] = defaults[name];
    const ov = overrides[name] ?? {};
    const isMissing = ov.isMissing ?? miss;
    joints[name] = {
      index: idx,
      name,
      x: ov.x ?? x,
      y: ov.y ?? y,
      z: ov.z ?? z,
      confidence: ov.confidence ?? c,
      isMissing,
      isInterpolated: false,
    };
    missingMask.push(isMissing);
  });

  return {
    timestampMs,
    frameIndex: Math.round(timestampMs / 33),
    source: 'MediaPipe',
    personId: 'demo-patient',
    joints,
    missingMask,
  };
}

describe('Live Demo Stabilization Verification Suite', () => {
  test('1. PoseSequenceBuffer normalizes X/Y by median 2D torso length and centers Z without torso division', () => {
    const frames = Array.from({ length: 144 }, (_, i) =>
      makeStandingFrame(i * 33, {
        nose: { x: 0.50, y: 0.22, z: -0.40, confidence: 0.97 },
        left_shoulder: { x: 0.58, y: 0.30, z: -0.15, confidence: 0.98 },
        right_shoulder: { x: 0.42, y: 0.30, z: -0.05, confidence: 0.98 },
        left_hip: { x: 0.55, y: 0.50, z: -0.02, confidence: 0.99 },
        right_hip: { x: 0.45, y: 0.50, z: 0.02, confidence: 0.99 },
      }),
    );

    // 2D torso length = |0.30 - 0.50| = 0.20; mid_hip_z = 0.0
    const built = buildPoseSequenceTensorFromFrames(frames, 1, {
      coordinateSpace: 'image_normalized',
    });

    expect(built.dims).toEqual([1, 144, 17, 4]);
    expect(built.appliedTorsoScale).toBeCloseTo(0.20, 4);

    // Joint 0 (nose): x=(0.50-0.50)/0.20=0, y=(0.22-0.50)/0.20=-1.40, z=-0.40 - 0 = -0.40 (NOT -2.0!)
    expect(built.data[0]).toBeCloseTo(0.0, 4);
    expect(built.data[1]).toBeCloseTo(-1.40, 4);
    expect(built.data[2]).toBeCloseTo(-0.40, 4);
    expect(built.data[3]).toBeCloseTo(0.97, 4);

    // Joint 11 & 12 (left/right hip): mid-hip = (0, 0, 0)
    const lh = 11 * 4;
    const rh = 12 * 4;
    expect((built.data[lh] + built.data[rh]) / 2).toBeCloseTo(0, 5);
    expect((built.data[lh + 1] + built.data[rh + 1]) / 2).toBeCloseTo(0, 5);
    expect((built.data[lh + 2] + built.data[rh + 2]) / 2).toBeCloseTo(0, 5);
  });

  test('2. Supine quality gate accepts horizontal Hip/Lumbar Flexion while still rejecting cropped or tiny frames', () => {
    const hipEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 5)!;
    const lumbarEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 10)!;
    const baseMetrics = {
      brightness: 0.6,
      sharpness: 0.7,
      detectedPeopleCount: 1,
      patientSelected: true,
      selectedPersonId: 'demo-patient',
      consecutiveMissingRequiredFrames: 0,
      sessionDurationMs: 2000,
    };

    const supineValid = makeSupineFrame(1000, 5);
    expect(evaluateCaptureQualityGate(supineValid, hipEx, baseMetrics).isReady).toBe(true);
    expect(evaluateCaptureQualityGate(supineValid, lumbarEx, baseMetrics).isReady).toBe(true);
    // Side-view ONNX validator also accepts supine frames with low-conf far-side arm
    expect(validatePoseFrameForOnnx(supineValid, 5).valid).toBe(true);
    expect(validatePoseFrameForOnnx(supineValid, 10).valid).toBe(true);

    // Cropped supine frame at left edge must still be rejected
    const supineCropped = makeSupineFrame(1100, 5, {
      left_ankle: { x: 0.01, y: 0.52, confidence: 0.95, isMissing: false },
    });
    expect(evaluateCaptureQualityGate(supineCropped, hipEx, baseMetrics).isReady).toBe(false);

    // Missing required joints must still be rejected
    const supineMissingKnee = makeSupineFrame(1200, 5, {
      left_knee: { isMissing: true, confidence: 0.1 },
    });
    expect(evaluateCaptureQualityGate(supineMissingKnee, hipEx, baseMetrics).isReady).toBe(false);
  });

  test('3. Overhead Shoulder Abduction (~180°) counts accepted repetitions cleanly', () => {
    const ex = FIXED_12_EXERCISES.find(e => e.exercise_id === 1)!;
    let state = createInitialRuleEngineState(1);
    const qg = (f: NormalizedPoseFrame) =>
      evaluateCaptureQualityGate(f, ex, {
        brightness: 0.7,
        sharpness: 0.7,
        detectedPeopleCount: 1,
        patientSelected: true,
        selectedPersonId: 'demo-patient',
        consecutiveMissingRequiredFrames: 0,
        sessionDurationMs: f.timestampMs,
      });

    // Rest -> 45° (concentric) -> 175° overhead (peak) -> 45° (eccentric) -> Rest
    const seq = [
      makeStandingFrame(0),
      makeStandingFrame(300, {
        left_elbow: { x: 0.68, y: 0.38 },
        left_wrist: { x: 0.78, y: 0.46 },
      }),
      makeStandingFrame(600, {
        left_elbow: { x: 0.70, y: 0.30 },
        left_wrist: { x: 0.82, y: 0.30 },
      }),
      makeStandingFrame(900, {
        left_elbow: { x: 0.59, y: 0.18 },
        left_wrist: { x: 0.59, y: 0.08 },
      }),
      makeStandingFrame(1200, {
        left_elbow: { x: 0.68, y: 0.38 },
        left_wrist: { x: 0.78, y: 0.46 },
      }),
      makeStandingFrame(1500),
    ];

    for (const f of seq) {
      state = processFrameWithRuleEngine(state, f, ex, 90, qg(f), 10).state;
    }
    expect(state.repCount).toBe(1);
    expect(state.rejectedCount).toBe(0);
  });

  test('4. Shoulder External Rotation & Circumduction count repetitions via existing analyzers', () => {
    const extEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 2)!;
    const circEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 3)!;
    const readyGate = {
      isReady: true,
      framingPassed: true,
      distancePassed: true,
      lightingPassed: true,
      requiredJointsVisible: true,
      missingRequiredJoints: [],
      multiplePeopleDetected: false,
      patientSelected: true,
      selectedPersonId: 'demo-patient',
      trackingLost: false,
      prolongedGapDetected: false,
      guidanceMessageEn: 'Ready',
      guidanceMessageUr: 'تیار',
    };

    // External Rotation: outward wrist excursion 0° -> 25° (concentric) -> 85° (peak) -> 22° (eccentric) -> 0° (rest)
    let extState = createInitialRuleEngineState(1);
    const extFrames = [
      makeStandingFrame(0, { left_elbow: { x: 0.58, y: 0.42 }, left_wrist: { x: 0.58, y: 0.52 } }),
      makeStandingFrame(250, { left_elbow: { x: 0.58, y: 0.42 }, left_wrist: { x: 0.62, y: 0.51 } }),
      makeStandingFrame(500, { left_elbow: { x: 0.58, y: 0.42 }, left_wrist: { x: 0.70, y: 0.43 } }),
      makeStandingFrame(750, { left_elbow: { x: 0.58, y: 0.42 }, left_wrist: { x: 0.62, y: 0.51 } }),
      makeStandingFrame(1000, { left_elbow: { x: 0.58, y: 0.42 }, left_wrist: { x: 0.58, y: 0.52 } }),
    ];
    for (const f of extFrames) {
      extState = processFrameWithRuleEngine(extState, f, extEx, 60, readyGate, 10).state;
    }
    expect(extState.repCount).toBe(1);

    // Shoulder Circumduction: full 360° circle around left shoulder (0.58, 0.30)
    let circState = createInitialRuleEngineState(1);
    const radius = 0.18;
    for (let step = 0; step <= 12; step++) {
      const angle = (step / 12) * Math.PI * 2;
      const wx = 0.58 + radius * Math.cos(angle);
      const wy = 0.30 + radius * Math.sin(angle);
      const exPos = 0.58 + (radius * 0.5) * Math.cos(angle);
      const eyPos = 0.30 + (radius * 0.5) * Math.sin(angle);
      const f = makeStandingFrame(step * 150, {
        left_elbow: { x: exPos, y: eyPos },
        left_wrist: { x: wx, y: wy },
      });
      circState = processFrameWithRuleEngine(circState, f, circEx, 110, readyGate, 10).state;
    }
    expect(circState.repCount).toBe(1);
  });

  test('5. Supine Hip Flexion and Lumbar Flexion progress through FSM and count reps cleanly', () => {
    const hipEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 5)!;
    const lumbarEx = FIXED_12_EXERCISES.find(e => e.exercise_id === 10)!;
    const angles = [2, 25, 60, 85, 55, 25, 4];

    for (const ex of [hipEx, lumbarEx]) {
      let state = createInitialRuleEngineState(1);
      angles.forEach((deg, idx) => {
        const f = makeSupineFrame(idx * 300, deg);
        const qg = evaluateCaptureQualityGate(f, ex, {
          brightness: 0.65,
          sharpness: 0.70,
          detectedPeopleCount: 1,
          patientSelected: true,
          selectedPersonId: 'demo-patient',
          consecutiveMissingRequiredFrames: 0,
          sessionDurationMs: f.timestampMs,
        });
        expect(qg.isReady).toBe(true);
        state = processFrameWithRuleEngine(state, f, ex, ex.default_target_range, qg, 10).state;
      });
      expect(state.repCount).toBe(1);
      expect(state.rejectedCount).toBe(0);
    }
  });

  test('6. Unreliable tracking suppresses feedback and all 15 clinical protocol rules remain pending', () => {
    let pendingRules = 0;
    for (const p of MOBIPHYSIO_EXERCISE_PROTOCOLS) {
      expect(p.approval_status).toBe('pending');
      for (const r of p.error_detection_rules) {
        expect(r.approval_status).toBe('pending');
        expect(r.approved_threshold).toBeNull();
        pendingRules++;
      }
    }
    expect(pendingRules).toBe(15);

    const guidance = new GuidanceEngine();
    for (const appId of [1, 2, 3, 5, 10]) {
      const proto = getExerciseProtocolByAppId(appId)!;
      const unreliable = analyzeMobiPhysioExerciseFrame({ frame: null, appExerciseId: appId })!;
      expect(unreliable.isReliable).toBe(false);
      const gRes = guidance.evaluate({ analysis: unreliable, protocol: proto, language: 'en' });
      expect(gRes.status).toBe('insufficient_tracking');
      expect(gRes.activeCorrection).toBeNull();
    }
  });
});
