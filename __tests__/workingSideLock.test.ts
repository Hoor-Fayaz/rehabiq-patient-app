import { COMMON_17_JOINTS } from '../src/constants/pose';
import { legAbductionProtocol, forwardLungeProtocol, shoulderCircumductionProtocol } from '../src/data/exerciseProtocols';
import { NormalizedPoseFrame } from '../src/types';
import { analyzeForwardLungeFrame } from '../src/services/exerciseAnalysis/forwardLungeAnalyzer';
import { analyzeLegAbductionFrame } from '../src/services/exerciseAnalysis/legAbductionAnalyzer';
import { analyzeShoulderCircumductionFrame } from '../src/services/exerciseAnalysis/shoulderCircumductionAnalyzer';
import {
  createWorkingSideLock,
  isSideAllowedByPrescription,
} from '../src/services/pose/laterality';

describe('anatomical working-side lock', () => {
  it('locks LEFT_ONLY and RIGHT_ONLY to the anatomical side, regardless of requested opposite side', () => {
    expect(createWorkingSideLock({ exerciseId: 9, prescribedLaterality: 'LEFT_ONLY', selectedWorkingSide: 'left' })?.lockedWorkingSide).toBe('left');
    expect(createWorkingSideLock({ exerciseId: 9, prescribedLaterality: 'LEFT_ONLY', selectedWorkingSide: 'right' })).toBeNull();
    expect(createWorkingSideLock({ exerciseId: 6, prescribedLaterality: 'RIGHT_ONLY', selectedWorkingSide: 'right' })?.lockedWorkingSide).toBe('right');
    expect(createWorkingSideLock({ exerciseId: 6, prescribedLaterality: 'RIGHT_ONLY', selectedWorkingSide: 'left' })).toBeNull();
  });

  it('requires an explicit side for legacy single-limb assignments and supports separate bilateral blocks', () => {
    expect(createWorkingSideLock({ exerciseId: 9, prescribedLaterality: null })).toBeNull();
    expect(createWorkingSideLock({ exerciseId: 9, prescribedLaterality: 'BILATERAL', selectedWorkingSide: 'left' })?.lockedWorkingSide).toBe('left');
    expect(createWorkingSideLock({ exerciseId: 9, prescribedLaterality: 'BILATERAL', selectedWorkingSide: 'right' })?.lockedWorkingSide).toBe('right');
    expect(createWorkingSideLock({ exerciseId: 7, selectedWorkingSide: 'left' })?.lockedWorkingSide).toBe('bilateral');
    expect(createWorkingSideLock({ exerciseId: 3, prescribedLaterality: 'BILATERAL', selectedWorkingSide: 'left' })?.lockedWorkingSide).toBe('left');
    expect(createWorkingSideLock({ exerciseId: 3, prescribedLaterality: 'BILATERAL', selectedWorkingSide: 'right' })?.lockedWorkingSide).toBe('right');
  });

  it('does not use opposite-leg confidence or elevation to replace the selected leg in Leg Abduction', () => {
    const frame = makeFrame({
      left_hip: [0.4, 0.5], left_knee: [0.4, 0.68], left_ankle: [0.4, 0.92],
      right_hip: [0.6, 0.5], right_knee: [0.72, 0.58], right_ankle: [0.9, 0.5],
    });
    const left = analyzeLegAbductionFrame(frame, { protocol: legAbductionProtocol, workingSide: 'left' });
    const right = analyzeLegAbductionFrame(frame, { protocol: legAbductionProtocol, workingSide: 'right' });
    expect(left.activeSide).toBe('left');
    expect(right.activeSide).toBe('right');
    expect(right.primaryAngleDeg).toBeGreaterThan(left.primaryAngleDeg ?? 0);
  });

  it('keeps the prescribed Forward Lunge lead leg even when the opposite side has greater apparent flexion', () => {
    const frame = makeFrame({
      left_shoulder: [0.4, 0.15], right_shoulder: [0.6, 0.15],
      left_hip: [0.42, 0.5], left_knee: [0.42, 0.68], left_ankle: [0.42, 0.91],
      right_hip: [0.58, 0.5], right_knee: [0.75, 0.68], right_ankle: [0.9, 0.58],
    });
    const analysis = analyzeForwardLungeFrame(frame, { protocol: forwardLungeProtocol, workingSide: 'left' });
    expect(analysis.activeSide).toBe('left');
  });

  it('enforces therapist side restrictions', () => {
    expect(isSideAllowedByPrescription('LEFT_ONLY', 'left')).toBe(true);
    expect(isSideAllowedByPrescription('LEFT_ONLY', 'right')).toBe(false);
    expect(isSideAllowedByPrescription('BILATERAL', 'right')).toBe(true);
  });

  it.each(['left', 'right'] as const)(
    'keeps Shoulder Circumduction on prescribed %s arm despite higher opposite-arm movement/confidence',
    side => {
      const opposite = side === 'left' ? 'right' : 'left';
      const frame = makeFrame({
        [`${side}_shoulder`]: [0.4, 0.18], [`${side}_elbow`]: [0.38, 0.3],
        [`${side}_wrist`]: [0.36, 0.42],
        [`${opposite}_shoulder`]: [0.6, 0.18], [`${opposite}_elbow`]: [0.62, 0.3],
        [`${opposite}_wrist`]: [0.85, 0.18],
      });
      frame.joints[`${opposite}_wrist`].confidence = 1;
      const result = analyzeShoulderCircumductionFrame(frame, {
        protocol: shoulderCircumductionProtocol,
        workingSide: side,
      });
      expect(result.activeSide).toBe(side);
      expect(result.primaryAngleDeg).toBeGreaterThanOrEqual(0);
    },
  );

  it('pauses on selected-arm occlusion and reacquires the same arm without substituting the opposite arm', () => {
    const frame = makeFrame({ right_wrist: [0.85, 0.2] });
    frame.joints.left_wrist.isMissing = true;
    const lost = analyzeShoulderCircumductionFrame(frame, {
      protocol: shoulderCircumductionProtocol,
      workingSide: 'left',
    });
    expect(lost.isReliable).toBe(false);
    expect(lost.missingJoints).toContain('left_wrist');

    frame.joints.left_wrist.isMissing = false;
    const reacquired = analyzeShoulderCircumductionFrame(frame, {
      protocol: shoulderCircumductionProtocol,
      workingSide: 'left',
    });
    expect(reacquired.isReliable).toBe(true);
    expect(reacquired.activeSide).toBe('left');
  });
});

function makeFrame(
  overrides: Partial<Record<string, [number, number]>> = {},
): NormalizedPoseFrame {
  const defaults: Record<string, [number, number]> = {
    nose: [0.5, 0.08], left_eye: [0.49, 0.08], right_eye: [0.51, 0.08],
    left_ear: [0.47, 0.1], right_ear: [0.53, 0.1],
    left_shoulder: [0.4, 0.18], right_shoulder: [0.6, 0.18],
    left_elbow: [0.35, 0.3], right_elbow: [0.65, 0.3],
    left_wrist: [0.32, 0.42], right_wrist: [0.68, 0.42],
    left_hip: [0.42, 0.5], right_hip: [0.58, 0.5],
    left_knee: [0.42, 0.68], right_knee: [0.58, 0.68],
    left_ankle: [0.42, 0.92], right_ankle: [0.58, 0.92],
  };
  const coordinates = { ...defaults, ...overrides };
  const joints = Object.fromEntries(COMMON_17_JOINTS.map((name, index) => {
    const [x, y] = coordinates[name] ?? [0.5, 0.5];
    return [name, { index, name, x, y, z: 0, confidence: 0.95, isMissing: false, isInterpolated: false }];
  })) as NormalizedPoseFrame['joints'];
  return {
    timestampMs: 1000,
    frameIndex: 1,
    source: 'MediaPipe',
    personId: 'patient-1',
    joints,
    missingMask: COMMON_17_JOINTS.map(() => false),
  };
}
