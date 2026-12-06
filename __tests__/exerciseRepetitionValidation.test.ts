import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { MOBIPHYSIO_17_JOINT_ORDER } from '../src/services/ai/mobiphysioModelConfig';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
  RuleEngineState,
} from '../src/services/pose/ruleEngine';
import {
  CaptureQualityStatus,
  ExerciseDefinition,
  Joint17Name,
  Joint17Point,
  NormalizedPoseFrame,
} from '../src/types';

const READY_GATE: CaptureQualityStatus = {
  isReady: true,
  framingPassed: true,
  distancePassed: true,
  lightingPassed: true,
  requiredJointsVisible: true,
  missingRequiredJoints: [],
  multiplePeopleDetected: false,
  patientSelected: true,
  selectedPersonId: 'patient-test',
  trackingLost: false,
  prolongedGapDetected: false,
  guidanceMessageEn: 'Ready',
  guidanceMessageUr: 'تیار',
};

const LOST_GATE: CaptureQualityStatus = {
  ...READY_GATE,
  isReady: false,
  requiredJointsVisible: false,
  trackingLost: true,
  guidanceMessageEn: 'Tracking lost — move back into frame.',
  guidanceMessageUr: 'ٹریکنگ منقطع ہو گئی — کیمرے کے سامنے آئیں۔',
};

const EX_ABDUCTION = FIXED_12_EXERCISES.find(e => e.exercise_id === 1)!;
const EX_EXT_ROT = FIXED_12_EXERCISES.find(e => e.exercise_id === 2)!;
const EX_CIRCUMDUCTION = FIXED_12_EXERCISES.find(e => e.exercise_id === 3)!;
const EX_HIP_FLEXION = FIXED_12_EXERCISES.find(e => e.exercise_id === 5)!;
const EX_LUMBAR_FLEXION = FIXED_12_EXERCISES.find(e => e.exercise_id === 10)!;

function makeStandingFrame(
  timestampMs: number,
  overrides: Partial<Record<Joint17Name, Partial<Joint17Point>>> = {},
): NormalizedPoseFrame {
  // Mirrored frontal neutral standing posture (torsoLen = 0.24, left_shoulder on +X side)
  const defaults: Record<Joint17Name, [number, number, number]> = {
    nose: [0.50, 0.18, -0.20],
    left_eye: [0.52, 0.17, -0.18],
    right_eye: [0.48, 0.17, -0.18],
    left_ear: [0.54, 0.19, -0.14],
    right_ear: [0.46, 0.19, -0.14],
    left_shoulder: [0.58, 0.30, -0.04],
    right_shoulder: [0.42, 0.30, -0.04],
    left_elbow: [0.60, 0.44, -0.02],
    right_elbow: [0.40, 0.44, -0.02],
    left_wrist: [0.60, 0.58, -0.04],
    right_wrist: [0.40, 0.58, -0.04],
    left_hip: [0.56, 0.54, 0.0],
    right_hip: [0.44, 0.54, 0.0],
    left_knee: [0.56, 0.72, 0.02],
    right_knee: [0.44, 0.72, 0.02],
    left_ankle: [0.56, 0.90, 0.06],
    right_ankle: [0.44, 0.90, 0.06],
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
    personId: 'patient-test',
    joints,
    missingMask,
  };
}

function makeAbductionFrame(timestampMs: number, angleDeg: number): NormalizedPoseFrame {
  // Angle 0° = straight down along side; 90° = straight out laterally (+X)
  const rad = (angleDeg * Math.PI) / 180;
  const shX = 0.58;
  const shY = 0.30;
  const upperLen = 0.14;
  const foreLen = 0.14;
  const elX = shX + upperLen * Math.sin(rad);
  const elY = shY + upperLen * Math.cos(rad);
  const wrX = elX + foreLen * Math.sin(rad);
  const wrY = elY + foreLen * Math.cos(rad);
  return makeStandingFrame(timestampMs, {
    left_elbow: { x: elX, y: elY },
    left_wrist: { x: wrX, y: wrY },
  });
}

function makeExtRotFrame(timestampMs: number, outwardAngleDeg: number): NormalizedPoseFrame {
  // Elbow tucked at side (0.58, 0.44), forearm rotates horizontally outward (+X)
  const rad = (outwardAngleDeg * Math.PI) / 180;
  const elX = 0.58;
  const elY = 0.44;
  const foreLen = 0.14;
  const wrX = elX + foreLen * Math.sin(rad);
  const wrY = elY + foreLen * Math.cos(rad);
  return makeStandingFrame(timestampMs, {
    left_elbow: { x: elX, y: elY },
    left_wrist: { x: wrX, y: wrY },
  });
}

function makeCircumductionCircleFrame(
  timestampMs: number,
  angleDeg: number,
  opts?: { radius?: number; elbowRadius?: number; wristOnly?: boolean },
): NormalizedPoseFrame {
  const rad = (angleDeg * Math.PI) / 180;
  const shX = 0.58;
  const shY = 0.30;
  const r = opts?.radius ?? 0.20;
  const er = opts?.elbowRadius ?? r * 0.5;

  if (opts?.wristOnly) {
    // Upper arm/elbow held stationary near side while wrist makes a small circle around elbow
    const elX = 0.60;
    const elY = 0.44;
    const wx = elX + 0.08 * Math.cos(rad);
    const wy = elY + 0.08 * Math.sin(rad);
    return makeStandingFrame(timestampMs, {
      left_elbow: { x: elX, y: elY },
      left_wrist: { x: wx, y: wy },
    });
  }

  return makeStandingFrame(timestampMs, {
    left_elbow: { x: shX + er * Math.cos(rad), y: shY + er * Math.sin(rad) },
    left_wrist: { x: shX + r * Math.cos(rad), y: shY + r * Math.sin(rad) },
  });
}

function makeSupineHipFlexionFrame(
  timestampMs: number,
  hipFlexionDeg: number,
  opts?: { kneeFlexionOnlyDeg?: number; trunkLiftDeg?: number; downwardDeg?: number },
): NormalizedPoseFrame {
  const hipX = 0.50;
  const hipY = 0.54;
  const torsoLen = 0.22;
  const thighLen = 0.18;
  const shinLen = 0.18;

  const trunkRad = ((opts?.trunkLiftDeg ?? 0) * Math.PI) / 180;
  const shX = hipX + torsoLen * Math.cos(trunkRad);
  const shY = hipY - torsoLen * Math.sin(trunkRad);

  const effHipDeg = opts?.downwardDeg ? -opts.downwardDeg : hipFlexionDeg;
  const thighRad = (effHipDeg * Math.PI) / 180;
  const kneeX = hipX - thighLen * Math.cos(thighRad);
  const kneeY = hipY - thighLen * Math.sin(thighRad);

  // Shin follows thigh gently unless kneeFlexionOnlyDeg is specified
  const shinAngleRad =
    opts?.kneeFlexionOnlyDeg !== undefined
      ? thighRad - (opts.kneeFlexionOnlyDeg * Math.PI) / 180
      : Math.max(0, thighRad - 0.3);
  const ankleX = kneeX - shinLen * Math.cos(shinAngleRad);
  const ankleY = kneeY - shinLen * Math.sin(shinAngleRad);

  return makeStandingFrame(timestampMs, {
    nose: { x: shX + 0.08, y: shY - 0.02 },
    left_eye: { x: shX + 0.09, y: shY - 0.03 },
    right_eye: { x: shX + 0.09, y: shY - 0.01 },
    left_ear: { x: shX + 0.06, y: shY - 0.02 },
    right_ear: { x: shX + 0.06, y: shY - 0.01 },
    left_shoulder: { x: shX, y: shY },
    right_shoulder: { x: shX, y: shY + 0.01 },
    left_elbow: { x: shX - 0.08, y: shY + 0.02 },
    right_elbow: { x: shX - 0.08, y: shY + 0.03 },
    left_wrist: { x: shX - 0.16, y: shY + 0.02 },
    right_wrist: { x: shX - 0.16, y: shY + 0.03 },
    left_hip: { x: hipX, y: hipY },
    right_hip: { x: hipX, y: hipY + 0.01 },
    left_knee: { x: kneeX, y: kneeY },
    right_knee: { x: hipX - thighLen, y: hipY + 0.01 },
    left_ankle: { x: ankleX, y: ankleY },
    right_ankle: { x: hipX - thighLen - shinLen, y: hipY + 0.01 },
  });
}

function makeStandingLumbarFlexionFrame(
  timestampMs: number,
  bendForwardDeg: number,
  opts?: { kneeBendDeg?: number; liftLegInsteadDeg?: number },
): NormalizedPoseFrame {
  // Side view standing: hips at (0.50, 0.54), legs down (+Y), torso bending forward (+X)
  const hipX = 0.50;
  const hipY = 0.54;
  const torsoLen = 0.24;
  const thighLen = 0.18;
  const shinLen = 0.18;

  const trunkRad = (bendForwardDeg * Math.PI) / 180;
  const shX = hipX + torsoLen * Math.sin(trunkRad);
  const shY = hipY - torsoLen * Math.cos(trunkRad);

  let kneeX = hipX;
  let kneeY = hipY + thighLen;
  let ankleX = hipX;
  let ankleY = kneeY + shinLen;

  if (opts?.kneeBendDeg) {
    const kRad = (opts.kneeBendDeg * Math.PI) / 180;
    kneeX = hipX + thighLen * Math.sin(kRad);
    kneeY = hipY + thighLen * Math.cos(kRad);
    ankleX = hipX;
    ankleY = kneeY + shinLen * Math.cos(kRad * 0.4);
  } else if (opts?.liftLegInsteadDeg) {
    const legRad = (opts.liftLegInsteadDeg * Math.PI) / 180;
    kneeX = hipX + thighLen * Math.sin(legRad);
    kneeY = hipY + thighLen * Math.cos(legRad);
    ankleX = kneeX;
    ankleY = kneeY + shinLen;
  }

  return makeStandingFrame(timestampMs, {
    nose: { x: shX + 0.04, y: shY - 0.08 },
    left_shoulder: { x: shX, y: shY },
    right_shoulder: { x: shX - 0.02, y: shY },
    left_elbow: { x: shX + 0.02, y: shY + 0.12 },
    right_elbow: { x: shX, y: shY + 0.12 },
    left_wrist: { x: shX + 0.02, y: shY + 0.24 },
    right_wrist: { x: shX, y: shY + 0.24 },
    left_hip: { x: hipX, y: hipY },
    right_hip: { x: hipX - 0.02, y: hipY },
    left_knee: { x: kneeX, y: kneeY },
    right_knee: { x: hipX - 0.02, y: hipY + thighLen },
    left_ankle: { x: ankleX, y: ankleY },
    right_ankle: { x: hipX - 0.02, y: hipY + thighLen + shinLen },
  });
}

function runSequence(
  frames: Array<{ frame: NormalizedPoseFrame; gate?: CaptureQualityStatus }>,
  exercise: ExerciseDefinition,
  initialState?: RuleEngineState,
): RuleEngineState {
  let state = initialState ?? createInitialRuleEngineState(1, exercise.exercise_id);
  for (const item of frames) {
    state = processFrameWithRuleEngine(
      state,
      item.frame,
      exercise,
      exercise.default_target_range,
      item.gate ?? READY_GATE,
      12,
      { workingSide: 'left' },
    ).state;
  }
  return state;
}

// ============================================================================
// 1. SHOULDER ABDUCTION (Exercise ID 1)
// ============================================================================
describe('Exercise 1 — Shoulder Abduction Repetition Validation', () => {
  const validRepAngles = [5, 35, 65, 95, 60, 30, 5];

  test('Positive: One correct complete repetition increases count by exactly 1', () => {
    const frames = validRepAngles.map((deg, i) => ({
      frame: makeAbductionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_ABDUCTION);
    expect(state.repCount).toBe(1);
    expect(state.rejectedCount).toBe(0);
  });

  test('Positive: Two correct consecutive repetitions increase count by exactly 2', () => {
    const seq = [5, 35, 65, 95, 60, 25, 5, 5, 40, 75, 95, 55, 25, 5];
    const frames = seq.map((deg, i) => ({
      frame: makeAbductionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_ABDUCTION);
    expect(state.repCount).toBe(2);
    expect(state.rejectedCount).toBe(0);
  });

  test('Negative: Incorrect exercise movement (External Rotation / Bent Elbow) keeps count at 0', () => {
    const extRotFrames = [0, 30, 60, 85, 50, 20, 0].map((deg, i) => ({
      frame: makeExtRotFrame(100 + i * 250, deg),
    }));
    const state = runSequence(extRotFrames, EX_ABDUCTION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Incomplete movement (stops at 45° below 78% target) keeps count at 0', () => {
    const frames = [5, 30, 45, 30, 5].map((deg, i) => ({
      frame: makeAbductionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_ABDUCTION);
    expect(state.repCount).toBe(0);
    expect(state.rejectedCount).toBe(1);
  });

  test('Negative: Wrong movement direction (crossing arm inward across chest) & starting mid-air keep count at 0', () => {
    // 1. Cross-body inward adduction (elbow/wrist move to -X across midline instead of outward +X)
    const inwardFrames = [
      makeStandingFrame(100),
      makeStandingFrame(350, { left_elbow: { x: 0.50, y: 0.38 }, left_wrist: { x: 0.42, y: 0.44 } }),
      makeStandingFrame(600, { left_elbow: { x: 0.44, y: 0.30 }, left_wrist: { x: 0.30, y: 0.30 } }),
      makeStandingFrame(850, { left_elbow: { x: 0.50, y: 0.38 }, left_wrist: { x: 0.42, y: 0.44 } }),
      makeStandingFrame(1100),
    ].map(frame => ({ frame }));
    expect(runSequence(inwardFrames, EX_ABDUCTION).repCount).toBe(0);

    // 2. Starting mid-air at 95° and lowering without validated rest start
    const midAirStart = [95, 60, 30, 5].map((deg, i) => ({
      frame: makeAbductionFrame(100 + i * 250, deg),
    }));
    expect(runSequence(midAirStart, EX_ABDUCTION).repCount).toBe(0);
  });

  test('Negative: Random erratic oscillating arm movement keeps count at 0', () => {
    const erratic = [5, 50, 28, 65, 35, 90, 50, 75, 45, 70, 5].map((deg, i) => ({
      frame: makeAbductionFrame(100 + i * 200, deg),
    }));
    const state = runSequence(erratic, EX_ABDUCTION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Tracking loss mid-rep resets pending cycle without counting & preserves prior valid rep', () => {
    // Complete 1 valid rep first
    let state = runSequence(
      validRepAngles.map((deg, i) => ({ frame: makeAbductionFrame(100 + i * 250, deg) })),
      EX_ABDUCTION,
    );
    expect(state.repCount).toBe(1);

    // Start rep 2 -> reach PEAK -> lose tracking -> return at REST
    state = runSequence(
      [
        { frame: makeAbductionFrame(2500, 40) },
        { frame: makeAbductionFrame(2750, 95) },
        { frame: makeAbductionFrame(3000, 95), gate: LOST_GATE },
        { frame: makeAbductionFrame(3250, 5), gate: READY_GATE },
      ],
      EX_ABDUCTION,
      state,
    );
    expect(state.repCount).toBe(1);
    expect(state.phase).toBe('REST');
  });

  test('Negative: Exercise switching mid-rep cannot count a stale repetition', () => {
    // Reach PEAK in Shoulder Abduction, then switch to External Rotation
    let state = runSequence(
      [5, 45, 95].map((deg, i) => ({ frame: makeAbductionFrame(100 + i * 250, deg) })),
      EX_ABDUCTION,
    );
    expect(state.phase).toBe('PEAK');

    state = runSequence(
      [30, 0].map((deg, i) => ({ frame: makeExtRotFrame(1000 + i * 250, deg) })),
      EX_EXT_ROT,
      state,
    );
    expect(state.exerciseId).toBe(2);
    expect(state.repCount).toBe(0);
  });
});

// ============================================================================
// 2. SHOULDER EXTERNAL ROTATION (Exercise ID 2)
// ============================================================================
describe('Exercise 2 — Shoulder External Rotation Repetition Validation', () => {
  const validExtAngles = [0, 25, 55, 80, 45, 20, 0];

  test('Positive: One correct complete outward rotation repetition increases count by exactly 1', () => {
    const frames = validExtAngles.map((deg, i) => ({
      frame: makeExtRotFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_EXT_ROT);
    expect(state.repCount).toBe(1);
    expect(state.rejectedCount).toBe(0);
  });

  test('Positive: Two correct consecutive repetitions increase count by exactly 2', () => {
    const seq = [0, 25, 65, 80, 40, 0, 0, 30, 70, 82, 40, 0];
    const frames = seq.map((deg, i) => ({
      frame: makeExtRotFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_EXT_ROT);
    expect(state.repCount).toBe(2);
    expect(state.rejectedCount).toBe(0);
  });

  test('Negative: Ordinary elbow flexion (bicep curl) is NOT counted as External Rotation', () => {
    // Elbow stays at side (0.58, 0.44), wrist curls UP toward shoulder (0.58, 0.30) even with slight lateral drift
    const bicepCurlFrames = [
      makeStandingFrame(100, { left_elbow: { x: 0.58, y: 0.44 }, left_wrist: { x: 0.58, y: 0.58 } }),
      makeStandingFrame(350, { left_elbow: { x: 0.58, y: 0.44 }, left_wrist: { x: 0.61, y: 0.40 } }),
      makeStandingFrame(600, { left_elbow: { x: 0.58, y: 0.44 }, left_wrist: { x: 0.62, y: 0.32 } }),
      makeStandingFrame(850, { left_elbow: { x: 0.58, y: 0.44 }, left_wrist: { x: 0.61, y: 0.40 } }),
      makeStandingFrame(1100, { left_elbow: { x: 0.58, y: 0.44 }, left_wrist: { x: 0.58, y: 0.58 } }),
    ].map(frame => ({ frame }));
    const state = runSequence(bicepCurlFrames, EX_EXT_ROT);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Incorrect exercise movement (Shoulder Abduction) keeps count at 0', () => {
    const abductionFrames = [5, 35, 65, 90, 60, 30, 5].map((deg, i) => ({
      frame: makeAbductionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(abductionFrames, EX_EXT_ROT);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Incomplete rotation (stops at 25° below peak) keeps count at 0', () => {
    const frames = [0, 18, 25, 15, 0].map((deg, i) => ({
      frame: makeExtRotFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_EXT_ROT);
    expect(state.repCount).toBe(0);
    expect(state.rejectedCount).toBe(1);
  });

  test('Negative: Wrong movement direction (internal rotation inward across stomach) keeps count at 0', () => {
    const inwardFrames = [0, -25, -55, -75, -40, 0].map((deg, i) => ({
      frame: makeExtRotFrame(100 + i * 250, deg),
    }));
    const state = runSequence(inwardFrames, EX_EXT_ROT);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Random erratic movement keeps count at 0', () => {
    const erratic = [0, 35, 16, 48, 25, 78, 40, 65, 30, 55, 0].map((deg, i) => ({
      frame: makeExtRotFrame(100 + i * 200, deg),
    }));
    const state = runSequence(erratic, EX_EXT_ROT);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Tracking loss before completion resets cycle and preserves prior valid rep', () => {
    let state = runSequence(
      validExtAngles.map((deg, i) => ({ frame: makeExtRotFrame(100 + i * 250, deg) })),
      EX_EXT_ROT,
    );
    expect(state.repCount).toBe(1);

    state = runSequence(
      [
        { frame: makeExtRotFrame(2500, 30) },
        { frame: makeExtRotFrame(2750, 80) },
        { frame: makeExtRotFrame(3000, 80), gate: LOST_GATE },
        { frame: makeExtRotFrame(3250, 0), gate: READY_GATE },
      ],
      EX_EXT_ROT,
      state,
    );
    expect(state.repCount).toBe(1);
  });

  test('Negative: Switching from External Rotation mid-rep to Shoulder Abduction counts 0 stale reps', () => {
    let state = runSequence(
      [0, 30, 80].map((deg, i) => ({ frame: makeExtRotFrame(100 + i * 250, deg) })),
      EX_EXT_ROT,
    );
    expect(state.phase).toBe('PEAK');

    state = runSequence(
      [35, 5].map((deg, i) => ({ frame: makeAbductionFrame(1000 + i * 250, deg) })),
      EX_ABDUCTION,
      state,
    );
    expect(state.exerciseId).toBe(1);
    expect(state.repCount).toBe(0);
  });
});

// ============================================================================
// 3. SHOULDER CIRCUMDUCTION (Exercise ID 3)
// ============================================================================
describe('Exercise 3 — Shoulder Circumduction Repetition Validation', () => {
  function buildFullCircle(startMs: number, steps: number = 12, ccw: boolean = false) {
    return Array.from({ length: steps + 1 }, (_, i) => {
      const deg = ccw ? (360 - (i / steps) * 360) % 360 : (i / steps) * 360;
      return { frame: makeCircumductionCircleFrame(startMs + i * 150, deg) };
    });
  }

  test('Positive: One correct complete shoulder circle increases count by exactly 1', () => {
    const state = runSequence(buildFullCircle(100, 12, false), EX_CIRCUMDUCTION);
    expect(state.repCount).toBe(1);
    expect(state.rejectedCount).toBe(0);
  });

  test('Positive: Two correct consecutive circles increase count by exactly 2', () => {
    const frames = Array.from({ length: 25 }, (_, i) => ({
      frame: makeCircumductionCircleFrame(100 + i * 150, (i / 12) * 360),
    }));
    const state = runSequence(frames, EX_CIRCUMDUCTION);
    expect(state.repCount).toBe(2);
    expect(state.rejectedCount).toBe(0);
  });

  test('Negative: Partial circle (210° arc) keeps count at 0', () => {
    const frames = Array.from({ length: 8 }, (_, i) => ({
      frame: makeCircumductionCircleFrame(100 + i * 150, i * 30),
    }));
    const state = runSequence(frames, EX_CIRCUMDUCTION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Wrist-only circle (elbow stationary at side) keeps count at 0', () => {
    const frames = Array.from({ length: 13 }, (_, i) => ({
      frame: makeCircumductionCircleFrame(100 + i * 150, (i / 12) * 360, {
        wristOnly: true,
      }),
    }));
    const state = runSequence(frames, EX_CIRCUMDUCTION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Reversed / incorrect sequence (+180° CW then -180° CCW) keeps count at 0', () => {
    const reversedAngles = [0, 30, 60, 90, 120, 150, 180, 150, 120, 90, 60, 30, 0];
    const frames = reversedAngles.map((deg, i) => ({
      frame: makeCircumductionCircleFrame(100 + i * 150, deg),
    }));
    const state = runSequence(frames, EX_CIRCUMDUCTION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Unrelated shoulder movement (Shoulder Abduction up and down repeatedly) keeps count at 0', () => {
    const repeatedAbduction = [
      5, 45, 90, 135, 90, 45, 5, 45, 90, 135, 90, 45, 5,
    ].map((deg, i) => ({
      frame: makeAbductionFrame(100 + i * 180, deg),
    }));
    const state = runSequence(repeatedAbduction, EX_CIRCUMDUCTION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Random erratic arm movement keeps count at 0', () => {
    const randomAngles = [10, 75, 25, 110, 40, 195, 130, 260, 180, 310, 220, 20];
    const frames = randomAngles.map((deg, i) => ({
      frame: makeCircumductionCircleFrame(100 + i * 150, deg),
    }));
    const state = runSequence(frames, EX_CIRCUMDUCTION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Tracking loss mid-circle resets pending sweep & preserves prior valid circle', () => {
    let state = runSequence(buildFullCircle(100, 12), EX_CIRCUMDUCTION);
    expect(state.repCount).toBe(1);

    // Go 240° into circle 2 -> tracking lost -> remaining 120° alone must NOT count
    const interrupted = [
      ...Array.from({ length: 9 }, (_, i) => ({
        frame: makeCircumductionCircleFrame(3000 + i * 150, i * 30),
      })),
      { frame: makeCircumductionCircleFrame(4500, 240), gate: LOST_GATE },
      ...Array.from({ length: 5 }, (_, i) => ({
        frame: makeCircumductionCircleFrame(4700 + i * 150, 240 + i * 30),
      })),
    ];
    state = runSequence(interrupted, EX_CIRCUMDUCTION, state);
    expect(state.repCount).toBe(1);
  });

  test('Negative: Exercise switching mid-circle cannot carry stale sweep to another exercise', () => {
    let state = runSequence(
      Array.from({ length: 11 }, (_, i) => ({
        frame: makeCircumductionCircleFrame(100 + i * 150, i * 30),
      })),
      EX_CIRCUMDUCTION,
    );
    expect(state.phase).toBe('ECCENTRIC');

    state = runSequence(
      [45, 5].map((deg, i) => ({ frame: makeAbductionFrame(2000 + i * 250, deg) })),
      EX_ABDUCTION,
      state,
    );
    expect(state.exerciseId).toBe(1);
    expect(state.repCount).toBe(0);
  });
});

// ============================================================================
// 4. HIP FLEXION (Exercise ID 5) — Required Supine Position
// ============================================================================
describe('Exercise 4 — Hip Flexion (Supine) Repetition Validation', () => {
  const validHipAngles = [2, 25, 55, 80, 50, 20, 3];

  test('Positive: One correct complete supine hip flexion repetition increases count by exactly 1', () => {
    const frames = validHipAngles.map((deg, i) => ({
      frame: makeSupineHipFlexionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_HIP_FLEXION);
    expect(state.repCount).toBe(1);
    expect(state.rejectedCount).toBe(0);
  });

  test('Positive: Two correct consecutive supine hip flexion repetitions increase count by exactly 2', () => {
    const seq = [2, 28, 60, 82, 48, 20, 3, 3, 30, 62, 84, 45, 18, 2];
    const frames = seq.map((deg, i) => ({
      frame: makeSupineHipFlexionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_HIP_FLEXION);
    expect(state.repCount).toBe(2);
    expect(state.rejectedCount).toBe(0);
  });

  test('Negative: Knee-only movement (thigh flat on mat, only shin bends) keeps count at 0', () => {
    const kneeOnlyFrames = [0, 30, 70, 95, 60, 25, 0].map((kDeg, i) => ({
      frame: makeSupineHipFlexionFrame(100 + i * 250, 2, { kneeFlexionOnlyDeg: kDeg }),
    }));
    const state = runSequence(kneeOnlyFrames, EX_HIP_FLEXION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Incorrect exercise movement (supine sit-up / standing leg lift) keeps count at 0', () => {
    // 1. Supine crunch/sit-up (trunk lifts off mat while thigh stays flat)
    const sitUpFrames = [0, 25, 55, 75, 45, 20, 0].map((tDeg, i) => ({
      frame: makeSupineHipFlexionFrame(100 + i * 250, 2, { trunkLiftDeg: tDeg }),
    }));
    expect(runSequence(sitUpFrames, EX_HIP_FLEXION).repCount).toBe(0);

    // 2. Standing movement (NOT in required supine position)
    const standingFrames = [0, 30, 65, 85, 50, 20, 0].map((deg, i) => ({
      frame: makeStandingLumbarFlexionFrame(100 + i * 250, 0, {
        liftLegInsteadDeg: deg,
      }),
    }));
    expect(runSequence(standingFrames, EX_HIP_FLEXION).repCount).toBe(0);
  });

  test('Negative: Incomplete movement (stops at 32° below peak) keeps count at 0', () => {
    const frames = [2, 22, 32, 20, 2].map((deg, i) => ({
      frame: makeSupineHipFlexionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_HIP_FLEXION);
    expect(state.repCount).toBe(0);
    expect(state.rejectedCount).toBe(1);
  });

  test('Negative: Wrong direction (pressing leg downward) & starting mid-lift keep count at 0', () => {
    const downwardFrames = [0, 20, 45, 65, 35, 0].map((d, i) => ({
      frame: makeSupineHipFlexionFrame(100 + i * 250, 0, { downwardDeg: d }),
    }));
    expect(runSequence(downwardFrames, EX_HIP_FLEXION).repCount).toBe(0);

    const midLiftStart = [80, 50, 20, 2].map((deg, i) => ({
      frame: makeSupineHipFlexionFrame(100 + i * 250, deg),
    }));
    expect(runSequence(midLiftStart, EX_HIP_FLEXION).repCount).toBe(0);
  });

  test('Negative: Random erratic leg motion keeps count at 0', () => {
    const erratic = [2, 42, 22, 50, 30, 80, 45, 70, 35, 60, 2].map((deg, i) => ({
      frame: makeSupineHipFlexionFrame(100 + i * 200, deg),
    }));
    const state = runSequence(erratic, EX_HIP_FLEXION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Tracking loss before completion resets cycle & preserves prior valid rep', () => {
    let state = runSequence(
      validHipAngles.map((deg, i) => ({ frame: makeSupineHipFlexionFrame(100 + i * 250, deg) })),
      EX_HIP_FLEXION,
    );
    expect(state.repCount).toBe(1);

    state = runSequence(
      [
        { frame: makeSupineHipFlexionFrame(2500, 30) },
        { frame: makeSupineHipFlexionFrame(2750, 80) },
        { frame: makeSupineHipFlexionFrame(3000, 80), gate: LOST_GATE },
        { frame: makeSupineHipFlexionFrame(3250, 2), gate: READY_GATE },
      ],
      EX_HIP_FLEXION,
      state,
    );
    expect(state.repCount).toBe(1);
  });

  test('Negative: Exercise switching mid-rep from Hip Flexion to Lumbar Flexion counts 0 stale reps', () => {
    let state = runSequence(
      [2, 35, 80].map((deg, i) => ({ frame: makeSupineHipFlexionFrame(100 + i * 250, deg) })),
      EX_HIP_FLEXION,
    );
    expect(state.phase).toBe('PEAK');

    state = runSequence(
      [30, 2].map((deg, i) => ({ frame: makeSupineHipFlexionFrame(1000 + i * 250, deg) })),
      EX_LUMBAR_FLEXION,
      state,
    );
    expect(state.exerciseId).toBe(10);
    expect(state.repCount).toBe(0);
  });
});

// ============================================================================
// 5. LUMBAR FLEXION (Exercise ID 10)
// ============================================================================
describe('Exercise 5 — Lumbar Flexion Repetition Validation', () => {
  const validStandingBendAngles = [0, 20, 42, 58, 35, 18, 2];

  test('Positive: One correct complete standing Lumbar Flexion repetition increases count by exactly 1', () => {
    const frames = validStandingBendAngles.map((deg, i) => ({
      frame: makeStandingLumbarFlexionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_LUMBAR_FLEXION);
    expect(state.repCount).toBe(1);
    expect(state.rejectedCount).toBe(0);
  });

  test('Positive: Two correct consecutive Lumbar Flexion repetitions increase count by exactly 2', () => {
    const seq = [0, 22, 48, 58, 32, 14, 2, 2, 24, 50, 60, 30, 12, 2];
    const frames = seq.map((deg, i) => ({
      frame: makeStandingLumbarFlexionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_LUMBAR_FLEXION);
    expect(state.repCount).toBe(2);
    expect(state.rejectedCount).toBe(0);
  });

  test('Negative: Incorrect exercise movement (Squatting, Standing Leg Lift, or Shoulder Abduction) keeps count at 0', () => {
    // 1. Squatting (bending knees deeply instead of lumbar flexion)
    const squatFrames = [0, 20, 45, 65, 35, 15, 0].map((kDeg, i) => ({
      frame: makeStandingLumbarFlexionFrame(100 + i * 250, 10, { kneeBendDeg: kDeg }),
    }));
    expect(runSequence(squatFrames, EX_LUMBAR_FLEXION).repCount).toBe(0);

    // 2. Lifting a leg while standing upright (trunk stays upright, no trunk flexion)
    const standingLegLift = [0, 25, 50, 75, 45, 20, 0].map((legDeg, i) => ({
      frame: makeStandingLumbarFlexionFrame(100 + i * 250, 0, {
        liftLegInsteadDeg: legDeg,
      }),
    }));
    expect(runSequence(standingLegLift, EX_LUMBAR_FLEXION).repCount).toBe(0);

    // 3. Shoulder Abduction while standing upright
    const shoulderAbduction = [5, 40, 85, 95, 45, 5].map((deg, i) => ({
      frame: makeAbductionFrame(100 + i * 250, deg),
    }));
    expect(runSequence(shoulderAbduction, EX_LUMBAR_FLEXION).repCount).toBe(0);
  });

  test('Negative: Incomplete flexion (stops at 24° below peak) keeps count at 0', () => {
    const frames = [0, 18, 24, 15, 2].map((deg, i) => ({
      frame: makeStandingLumbarFlexionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_LUMBAR_FLEXION);
    expect(state.repCount).toBe(0);
    expect(state.rejectedCount).toBe(1);
  });

  test('Negative: Wrong sequence (starting already bent forward without upright start) keeps count at 0', () => {
    const frames = [58, 35, 18, 2].map((deg, i) => ({
      frame: makeStandingLumbarFlexionFrame(100 + i * 250, deg),
    }));
    const state = runSequence(frames, EX_LUMBAR_FLEXION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Random erratic movement keeps count at 0', () => {
    const erratic = [0, 32, 16, 40, 22, 58, 30, 50, 25, 45, 2].map((deg, i) => ({
      frame: makeStandingLumbarFlexionFrame(100 + i * 200, deg),
    }));
    const state = runSequence(erratic, EX_LUMBAR_FLEXION);
    expect(state.repCount).toBe(0);
  });

  test('Negative: Tracking loss before completion resets cycle & preserves prior valid rep', () => {
    let state = runSequence(
      validStandingBendAngles.map((deg, i) => ({
        frame: makeStandingLumbarFlexionFrame(100 + i * 250, deg),
      })),
      EX_LUMBAR_FLEXION,
    );
    expect(state.repCount).toBe(1);

    state = runSequence(
      [
        { frame: makeStandingLumbarFlexionFrame(2500, 25) },
        { frame: makeStandingLumbarFlexionFrame(2750, 58) },
        { frame: makeStandingLumbarFlexionFrame(3000, 58), gate: LOST_GATE },
        { frame: makeStandingLumbarFlexionFrame(3250, 2), gate: READY_GATE },
      ],
      EX_LUMBAR_FLEXION,
      state,
    );
    expect(state.repCount).toBe(1);
  });

  test('Negative: Switching back and forth between exercises preserves prior completed reps without stale counts', () => {
    // 1. Complete 1 valid Lumbar Flexion rep
    let state = runSequence(
      validStandingBendAngles.map((deg, i) => ({
        frame: makeStandingLumbarFlexionFrame(100 + i * 250, deg),
      })),
      EX_LUMBAR_FLEXION,
    );
    expect(state.repCount).toBe(1);

    // 2. Start rep 2 (enter PEAK), then switch to Shoulder Abduction
    state = runSequence(
      [25, 58].map((deg, i) => ({
        frame: makeStandingLumbarFlexionFrame(2500 + i * 250, deg),
      })),
      EX_LUMBAR_FLEXION,
      state,
    );
    expect(state.phase).toBe('PEAK');

    // Switch to Shoulder Abduction: must start clean at 0 reps, REST phase
    state = runSequence(
      [5].map((deg, i) => ({ frame: makeAbductionFrame(3500 + i * 250, deg) })),
      EX_ABDUCTION,
      state,
    );
    expect(state.exerciseId).toBe(1);
    expect(state.repCount).toBe(0);
    expect(state.phase).toBe('REST');

    // Switch back to Lumbar Flexion: prior completed rep (1) is preserved, old pending PEAK is GONE
    state = runSequence(
      [2].map((deg, i) => ({
        frame: makeStandingLumbarFlexionFrame(4500 + i * 250, deg),
      })),
      EX_LUMBAR_FLEXION,
      state,
    );
    expect(state.exerciseId).toBe(10);
    expect(state.repCount).toBe(1);
    expect(state.phase).toBe('REST');
  });
});

// ============================================================================
// 6. DUPLICATE & RAPID INCREMENT PROTECTION
// ============================================================================
describe('Anti-Duplicate & Rapid Repetition Guard', () => {
  test('Duplicate timestamps and rapid sub-250ms spikes cannot double-count repetitions', () => {
    // Rapid 100ms spike from REST -> PEAK -> REST must NOT count
    const spikeFrames = [
      { frame: makeAbductionFrame(100, 5) },
      { frame: makeAbductionFrame(130, 45) },
      { frame: makeAbductionFrame(160, 95) },
      { frame: makeAbductionFrame(190, 45) },
      { frame: makeAbductionFrame(220, 5) },
    ];
    expect(runSequence(spikeFrames, EX_ABDUCTION).repCount).toBe(0);

    // Repeated boundary frame with identical timestamp after a valid rep must NOT double-count
    const validWithDuplicateFinalFrame = [
      { frame: makeAbductionFrame(100, 5) },
      { frame: makeAbductionFrame(350, 45) },
      { frame: makeAbductionFrame(600, 95) },
      { frame: makeAbductionFrame(850, 45) },
      { frame: makeAbductionFrame(1100, 5) },
      { frame: makeAbductionFrame(1100, 5) },
    ];
    expect(runSequence(validWithDuplicateFinalFrame, EX_ABDUCTION).repCount).toBe(1);
  });
});
