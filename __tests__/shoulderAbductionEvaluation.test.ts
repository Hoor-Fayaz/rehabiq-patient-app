import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import {
  evaluateShoulderAbductionFrame,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
} from '../src/services/pose/shoulderAbductionEvaluator';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
} from '../src/services/pose/ruleEngine';
import { evaluateCaptureQualityGate } from '../src/services/pose/qualityGate';
import { getAnatomicalViolationHighlights } from '../src/utils/skeletonHighlight';
import { Joint17Name, Joint17Point, NormalizedPoseFrame } from '../src/types';

describe('RehabIQ Shoulder Abduction Evaluation & Joint-Level Feedback Suite', () => {
  const shoulderEx = FIXED_12_EXERCISES[0]; // Shoulder Abduction (exercise_id: 1)

  /**
   * Helper to build a clean 17-joint frame with customizable left/right arm coordinates,
   * head/ear positions, and trunk lean.
   */
  function create17JointFrame(options?: {
    timestampMs?: number;
    leftArm?: { shoulderY?: number; elbowX: number; elbowY: number; wristX: number; wristY: number };
    rightArm?: { shoulderY?: number; elbowX: number; elbowY: number; wristX: number; wristY: number };
    leftShoulderHikeY?: number;
    rightShoulderHikeY?: number;
    trunkLeanOffset?: number;
    missingJoints?: string[];
  }): NormalizedPoseFrame {
    const ts = options?.timestampMs ?? 100;
    const lean = options?.trunkLeanOffset ?? 0;
    const missing = new Set(options?.missingJoints ?? []);

    let jointIdx = 0;
    const mk = (
      name: Joint17Name,
      x: number,
      y: number,
      c: number = 0.98,
    ): Joint17Point => ({
      index: jointIdx++,
      name,
      x,
      y,
      confidence: missing.has(name) ? 0 : c,
      isMissing: missing.has(name),
      isInterpolated: false,
    });

    // Default neutral standing anatomy:
    // Shoulders y=0.35, Ears y=0.22, Nose y=0.20, Hips y=0.65, Knees y=0.80, Ankles y=0.95
    const lShY = options?.leftShoulderHikeY ?? options?.leftArm?.shoulderY ?? 0.35;
    const rShY = options?.rightShoulderHikeY ?? options?.rightArm?.shoulderY ?? 0.35;

    // Left arm default (resting at side):
    const lElX = options?.leftArm?.elbowX ?? 0.39;
    const lElY = options?.leftArm?.elbowY ?? 0.50;
    const lWrX = options?.leftArm?.wristX ?? 0.39;
    const lWrY = options?.leftArm?.wristY ?? 0.65;

    // Right arm default (resting at side):
    const rElX = options?.rightArm?.elbowX ?? 0.61;
    const rElY = options?.rightArm?.elbowY ?? 0.50;
    const rWrX = options?.rightArm?.wristX ?? 0.61;
    const rWrY = options?.rightArm?.wristY ?? 0.65;

    const joints: Record<Joint17Name, Joint17Point> = {
      nose: mk('nose', 0.50 + lean, 0.20),
      left_eye: mk('left_eye', 0.48 + lean, 0.21),
      right_eye: mk('right_eye', 0.52 + lean, 0.21),
      left_ear: mk('left_ear', 0.45 + lean, 0.22),
      right_ear: mk('right_ear', 0.55 + lean, 0.22),
      left_shoulder: mk('left_shoulder', 0.40 + lean, lShY),
      right_shoulder: mk('right_shoulder', 0.60 + lean, rShY),
      left_elbow: mk('left_elbow', lElX, lElY),
      right_elbow: mk('right_elbow', rElX, rElY),
      left_wrist: mk('left_wrist', lWrX, lWrY),
      right_wrist: mk('right_wrist', rWrX, rWrY),
      left_hip: mk('left_hip', 0.42, 0.65),
      right_hip: mk('right_hip', 0.58, 0.65),
      left_knee: mk('left_knee', 0.42, 0.80),
      right_knee: mk('right_knee', 0.58, 0.80),
      left_ankle: mk('left_ankle', 0.42, 0.95),
      right_ankle: mk('right_ankle', 0.58, 0.95),
    };

    return {
      timestampMs: ts,
      frameIndex: Math.round(ts / 33),
      source: 'MediaPipe',
      personId: 'patient-primary',
      joints,
      missingMask: Array.from({ length: 17 }, () => false),
    };
  }

  const qualityGatePass = (frame: NormalizedPoseFrame) =>
    evaluateCaptureQualityGate(frame, shoulderEx, {
      brightness: 0.8,
      sharpness: 0.85,
      detectedPeopleCount: 1,
      patientSelected: true,
      selectedPersonId: 'patient-primary',
      consecutiveMissingRequiredFrames: 0,
    });

  // =========================================================================
  // SCENARIO A: Correct Shoulder Abduction (Clean Form, Repetition Accepted)
  // =========================================================================
  test('Scenario A: Correct clean Shoulder Abduction completes and increments repCount', () => {
    let state = createInitialRuleEngineState(1);

    // Frame 1: Rest position (arms at sides)
    const f1 = create17JointFrame({ timestampMs: 100 });
    state = processFrameWithRuleEngine(state, f1, shoulderEx, 90, qualityGatePass(f1)).state;
    expect(state.phase).toBe('REST');
    expect(state.repCount).toBe(0);

    // Frame 2: Concentric movement (arm elevated straight to ~45°)
    const f2 = create17JointFrame({
      timestampMs: 300,
      leftArm: { elbowX: 0.30, elbowY: 0.45, wristX: 0.20, wristY: 0.55 },
    });
    state = processFrameWithRuleEngine(state, f2, shoulderEx, 90, qualityGatePass(f2)).state;
    expect(state.phase).toBe('CONCENTRIC');

    // Frame 3: Peak elevation (arm horizontal at ~90°, straight elbow 180°, level shoulders)
    const f3 = create17JointFrame({
      timestampMs: 600,
      leftArm: { elbowX: 0.25, elbowY: 0.35, wristX: 0.10, wristY: 0.35 },
    });
    const s3 = processFrameWithRuleEngine(state, f3, shoulderEx, 90, qualityGatePass(f3));
    state = s3.state;
    expect(state.phase).toBe('PEAK');
    expect(s3.state.activeViolations.length).toBe(0);

    // Check highlights during peak: All joints and bones must be clean (empty error set)
    const highlights = getAnatomicalViolationHighlights(s3.state.activeViolations);
    expect(highlights.highlightedJoints.size).toBe(0);
    expect(highlights.highlightedBones.size).toBe(0);

    // Frame 4: Eccentric lowering (arm descending under control)
    const f4 = create17JointFrame({
      timestampMs: 900,
      leftArm: { elbowX: 0.30, elbowY: 0.45, wristX: 0.20, wristY: 0.55 },
    });
    state = processFrameWithRuleEngine(state, f4, shoulderEx, 90, qualityGatePass(f4)).state;
    expect(state.phase).toBe('ECCENTRIC');

    // Frame 5: Return to rest position (baseline reached)
    const f5 = create17JointFrame({ timestampMs: 1200 });
    const repStep = processFrameWithRuleEngine(state, f5, shoulderEx, 90, qualityGatePass(f5));

    // VERIFICATION: Repetition MUST be accepted!
    expect(repStep.completedRepetition).not.toBeNull();
    expect(repStep.completedRepetition?.isAccepted).toBe(true);
    expect(repStep.completedRepetition?.repNo).toBe(1);
    expect(repStep.completedRepetition?.violations.length).toBe(0);
    expect(repStep.state.repCount).toBe(1);
    expect(repStep.state.rejectedCount).toBe(0);
    expect(repStep.state.attemptState).toBe('COMPLETED_ACCEPTED');
  });

  // =========================================================================
  // SCENARIO B: Shoulder Hiking Error (Excessive Shrug Toward Ear)
  // =========================================================================
  test('Scenario B: Shoulder hiking highlights ONLY shoulder/neck in red and REJECTS rep', () => {
    let state = createInitialRuleEngineState(1);

    // Frame 1: Rest
    const f1 = create17JointFrame({ timestampMs: 100 });
    state = processFrameWithRuleEngine(state, f1, shoulderEx, 90, qualityGatePass(f1)).state;

    // Frame 2: Abduction WITH Left Shoulder Hiked (shoulder lifted to y=0.25 near ear y=0.22)
    const f2 = create17JointFrame({
      timestampMs: 400,
      leftShoulderHikeY: 0.24, // Hiked up significantly
      leftArm: { shoulderY: 0.24, elbowX: 0.25, elbowY: 0.28, wristX: 0.10, wristY: 0.30 },
    });
    const s2 = processFrameWithRuleEngine(state, f2, shoulderEx, 90, qualityGatePass(f2));
    state = s2.state;

    // Must detect SHOULDER_HIKING_LEFT
    const hasHiking = s2.state.activeViolations.some(v => v.code === 'SHOULDER_HIKING_LEFT');
    expect(hasHiking).toBe(true);

    // Anatomical Joint-Level Highlight Verification:
    const highlights = getAnatomicalViolationHighlights(s2.state.activeViolations);
    // Affected joints MUST include left_shoulder
    expect(highlights.highlightedJoints.has('left_shoulder')).toBe(true);
    // Unaffected joints MUST NOT be red:
    expect(highlights.highlightedJoints.has('left_wrist')).toBe(false);
    expect(highlights.highlightedJoints.has('right_shoulder')).toBe(false);
    expect(highlights.highlightedJoints.has('left_hip')).toBe(false);
    expect(highlights.highlightedJoints.has('left_knee')).toBe(false);

    // Frame 3: Lower back to rest
    const f3 = create17JointFrame({ timestampMs: 800 });
    const repStep = processFrameWithRuleEngine(state, f3, shoulderEx, 90, qualityGatePass(f3));

    // Repetition MUST BE REJECTED!
    expect(repStep.completedRepetition).not.toBeNull();
    expect(repStep.completedRepetition?.isAccepted).toBe(false);
    expect(repStep.completedRepetition?.violations.some(v => v.code === 'SHOULDER_HIKING_LEFT')).toBe(true);
    expect(repStep.state.repCount).toBe(0);
    expect(repStep.state.rejectedCount).toBe(1);
    expect(repStep.state.attemptState).toBe('COMPLETED_REJECTED');
  });

  // =========================================================================
  // SCENARIO C: Bent Elbow Error (Flexed Elbow During Abduction)
  // =========================================================================
  test('Scenario C: Bent elbow highlights ONLY arm limb in red and REJECTS rep', () => {
    let state = createInitialRuleEngineState(1);

    // Frame 1: Rest
    const f1 = create17JointFrame({ timestampMs: 100 });
    state = processFrameWithRuleEngine(state, f1, shoulderEx, 90, qualityGatePass(f1)).state;

    // Frame 2: Abducting arm with heavily bent elbow (<150°)
    // Shoulder=(0.40, 0.35), Elbow=(0.25, 0.35), Wrist=(0.25, 0.20) -> 90° bend at elbow!
    const f2 = create17JointFrame({
      timestampMs: 400,
      leftArm: { elbowX: 0.25, elbowY: 0.35, wristX: 0.25, wristY: 0.20 },
    });
    const s2 = processFrameWithRuleEngine(state, f2, shoulderEx, 90, qualityGatePass(f2));
    state = s2.state;

    // Must detect BENT_ELBOW_LEFT
    const hasBentElbow = s2.state.activeViolations.some(v => v.code === 'BENT_ELBOW_LEFT');
    expect(hasBentElbow).toBe(true);

    // Anatomical Joint-Level Highlight Verification:
    const highlights = getAnatomicalViolationHighlights(s2.state.activeViolations);
    expect(highlights.highlightedJoints.has('left_elbow')).toBe(true);
    expect(highlights.highlightedJoints.has('left_wrist')).toBe(true);
    expect(highlights.highlightedBones.has('left_shoulder-left_elbow')).toBe(true);
    expect(highlights.highlightedBones.has('left_elbow-left_wrist')).toBe(true);

    // Crucial: Opposite arm, torso, and legs MUST REMAIN WHITE
    expect(highlights.highlightedJoints.has('right_elbow')).toBe(false);
    expect(highlights.highlightedJoints.has('right_shoulder')).toBe(false);
    expect(highlights.highlightedJoints.has('left_hip')).toBe(false);
    expect(highlights.highlightedBones.has('left_shoulder-neck')).toBe(false);

    // Frame 3: Lower back to rest
    const f3 = create17JointFrame({ timestampMs: 800 });
    const repStep = processFrameWithRuleEngine(state, f3, shoulderEx, 90, qualityGatePass(f3));

    // Repetition MUST BE REJECTED!
    expect(repStep.completedRepetition).not.toBeNull();
    expect(repStep.completedRepetition?.isAccepted).toBe(false);
    expect(repStep.completedRepetition?.violations.some(v => v.code === 'BENT_ELBOW_LEFT')).toBe(true);
    expect(repStep.state.repCount).toBe(0);
    expect(repStep.state.rejectedCount).toBe(1);
  });

  // =========================================================================
  // SCENARIO D: Insufficient Arm Elevation (Incomplete ROM)
  // =========================================================================
  test('Scenario D: Early return without reaching target peak REJECTS rep for INCOMPLETE_ROM', () => {
    let state = createInitialRuleEngineState(1);

    // Frame 1: Rest
    const f1 = create17JointFrame({ timestampMs: 100 });
    state = processFrameWithRuleEngine(state, f1, shoulderEx, 90, qualityGatePass(f1)).state;

    // Frame 2: Lifts arm only to ~40° (insufficient for 90° target, peakThreshold is 70°)
    const f2 = create17JointFrame({
      timestampMs: 300,
      leftArm: { elbowX: 0.32, elbowY: 0.46, wristX: 0.24, wristY: 0.57 },
    });
    state = processFrameWithRuleEngine(state, f2, shoulderEx, 90, qualityGatePass(f2)).state;
    expect(state.phase).toBe('CONCENTRIC');

    // Frame 3: Abandons rep early and returns to rest
    const f3 = create17JointFrame({ timestampMs: 600 });
    const repStep = processFrameWithRuleEngine(state, f3, shoulderEx, 90, qualityGatePass(f3));

    // Repetition MUST be rejected for INCOMPLETE_ROM!
    expect(repStep.completedRepetition).not.toBeNull();
    expect(repStep.completedRepetition?.isAccepted).toBe(false);
    expect(repStep.completedRepetition?.violations.some(v => v.code === 'INCOMPLETE_ROM')).toBe(true);
    expect(repStep.state.repCount).toBe(0);
    expect(repStep.state.rejectedCount).toBe(1);
  });

  // =========================================================================
  // SCENARIO E: Trunk Compensation (Lateral Leaning)
  // =========================================================================
  test('Scenario E: Lateral trunk lean during abduction REJECTS rep and highlights torso', () => {
    let state = createInitialRuleEngineState(1);

    // Frame 1: Rest
    const f1 = create17JointFrame({ timestampMs: 100 });
    state = processFrameWithRuleEngine(state, f1, shoulderEx, 90, qualityGatePass(f1)).state;

    // Frame 2: Abducting arm while leaning torso heavily to the right (+0.08 offset)
    const f2 = create17JointFrame({
      timestampMs: 400,
      trunkLeanOffset: 0.08,
      leftArm: { elbowX: 0.33, elbowY: 0.35, wristX: 0.18, wristY: 0.35 },
    });
    const s2 = processFrameWithRuleEngine(state, f2, shoulderEx, 90, qualityGatePass(f2));
    state = s2.state;

    // Must detect TRUNK_LEAN
    const hasTrunkLean = s2.state.activeViolations.some(v => v.code === 'TRUNK_LEAN');
    expect(hasTrunkLean).toBe(true);

    // Highlight verification: Torso joints flagged
    const highlights = getAnatomicalViolationHighlights(s2.state.activeViolations);
    expect(highlights.highlightedJoints.has('left_shoulder')).toBe(true);
    expect(highlights.highlightedJoints.has('right_shoulder')).toBe(true);
    // Lower extremities remain white
    expect(highlights.highlightedJoints.has('left_knee')).toBe(false);
    expect(highlights.highlightedJoints.has('right_ankle')).toBe(false);

    // Frame 3: Return to rest
    const f3 = create17JointFrame({ timestampMs: 800 });
    const repStep = processFrameWithRuleEngine(state, f3, shoulderEx, 90, qualityGatePass(f3));

    // Repetition MUST be rejected!
    expect(repStep.completedRepetition?.isAccepted).toBe(false);
    expect(repStep.completedRepetition?.violations.some(v => v.code === 'TRUNK_LEAN')).toBe(true);
    expect(repStep.state.repCount).toBe(0);
    expect(repStep.state.rejectedCount).toBe(1);
  });

  // =========================================================================
  // SCENARIO F: Form Correction & Recovery
  // =========================================================================
  test('Scenario F: When patient corrects form, highlight returns to clean and rep is accepted', () => {
    let state = createInitialRuleEngineState(1);

    // --- Rep 1: Flawed (Bent elbow) ---
    const f1 = create17JointFrame({ timestampMs: 100 });
    state = processFrameWithRuleEngine(state, f1, shoulderEx, 90, qualityGatePass(f1)).state;

    const f2 = create17JointFrame({
      timestampMs: 300,
      leftArm: { elbowX: 0.25, elbowY: 0.35, wristX: 0.25, wristY: 0.20 }, // bent
    });
    state = processFrameWithRuleEngine(state, f2, shoulderEx, 90, qualityGatePass(f2)).state;

    const f3 = create17JointFrame({ timestampMs: 600 }); // return
    const rep1 = processFrameWithRuleEngine(state, f3, shoulderEx, 90, qualityGatePass(f3));
    state = rep1.state;
    expect(rep1.state.repCount).toBe(0);
    expect(rep1.state.rejectedCount).toBe(1);

    // --- Rep 2: Corrected (Straight arm, proper elevation, no lean) ---
    const f4 = create17JointFrame({ timestampMs: 800 }); // rest
    state = processFrameWithRuleEngine(state, f4, shoulderEx, 90, qualityGatePass(f4)).state;

    // Concentric
    const f5a = create17JointFrame({
      timestampMs: 1000,
      leftArm: { elbowX: 0.30, elbowY: 0.45, wristX: 0.20, wristY: 0.55 },
    });
    state = processFrameWithRuleEngine(state, f5a, shoulderEx, 90, qualityGatePass(f5a)).state;

    // Peak
    const f5 = create17JointFrame({
      timestampMs: 1200,
      leftArm: { elbowX: 0.25, elbowY: 0.35, wristX: 0.10, wristY: 0.35 }, // straight 180° arm
    });
    const s5 = processFrameWithRuleEngine(state, f5, shoulderEx, 90, qualityGatePass(f5));
    state = s5.state;
    expect(s5.state.activeViolations.length).toBe(0);

    // Highlights immediately clear
    const highlights = getAnatomicalViolationHighlights(s5.state.activeViolations);
    expect(highlights.highlightedJoints.size).toBe(0);
    expect(highlights.highlightedBones.size).toBe(0);

    // Eccentric
    const f6 = create17JointFrame({
      timestampMs: 1400,
      leftArm: { elbowX: 0.30, elbowY: 0.45, wristX: 0.20, wristY: 0.55 },
    });
    state = processFrameWithRuleEngine(state, f6, shoulderEx, 90, qualityGatePass(f6)).state;

    // Return to rest
    const f7 = create17JointFrame({ timestampMs: 1600 });
    const rep2 = processFrameWithRuleEngine(state, f7, shoulderEx, 90, qualityGatePass(f7));

    // ACCEPTED REPETITION!
    expect(rep2.completedRepetition?.isAccepted).toBe(true);
    expect(rep2.state.repCount).toBe(1);
    expect(rep2.state.rejectedCount).toBe(1);
  });

  // =========================================================================
  // SCENARIO G: Tracking Lost / Occlusion
  // =========================================================================
  test('Scenario G: Lost landmarks pause evaluation and leave zero stale red highlights', () => {
    let state = createInitialRuleEngineState(1);

    // Frame with missing left shoulder and left elbow
    const occludedFrame = create17JointFrame({
      timestampMs: 100,
      missingJoints: ['left_shoulder', 'left_elbow'],
    });

    const step = processFrameWithRuleEngine(
      state,
      occludedFrame,
      shoulderEx,
      90,
      qualityGatePass(occludedFrame),
    );

    // Must pause evaluation cleanly
    expect(step.state.isPausedByQualityGate).toBe(true);
    expect(step.completedRepetition).toBeNull();
    expect(step.state.activeViolations.length).toBe(0);

    // No stale red joints or bones
    const highlights = getAnatomicalViolationHighlights(step.state.activeViolations);
    expect(highlights.highlightedJoints.size).toBe(0);
    expect(highlights.highlightedBones.size).toBe(0);
  });
});
