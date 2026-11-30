import { Joint17Name, MovementRuleViolation } from '../types';

export interface SkeletonHighlightResult {
  highlightedJoints: Set<Joint17Name>;
  highlightedBones: Set<string>; // Stored as symmetric keys "jointA-jointB"
  hasViolations: boolean;
}

/**
 * Maps real-time movement rule violations to specific anatomical joints and bones.
 * - Correct joints and skeleton lines remain WHITE (#FFFFFF).
 * - Incorrect joints and their relevant connecting anatomical lines turn RED (#EF4444).
 * - Unaffected joints and lines remain WHITE.
 * - Multiple simultaneous violations highlight all affected regions while leaving others WHITE.
 * - Once violations clear, all elements return to WHITE.
 */
export function getAnatomicalViolationHighlights(
  violations: MovementRuleViolation[] | undefined | null,
): SkeletonHighlightResult {
  const highlightedJoints = new Set<Joint17Name>();
  const highlightedBones = new Set<string>();

  if (!violations || violations.length === 0) {
    return {
      highlightedJoints,
      highlightedBones,
      hasViolations: false,
    };
  }

  const addBone = (j1: Joint17Name, j2: Joint17Name) => {
    highlightedBones.add(`${j1}-${j2}`);
    highlightedBones.add(`${j2}-${j1}`);
  };

  for (const v of violations) {
    // If the violation already carries structured anatomical elements from the rule engine, use them directly
    if (v.affectedJoints && v.affectedJoints.length > 0) {
      v.affectedJoints.forEach(j => highlightedJoints.add(j));
    }
    if (v.affectedBones && v.affectedBones.length > 0) {
      v.affectedBones.forEach(([j1, j2]) => addBone(j1, j2));
      continue;
    }

    const code = (v.code || '').toUpperCase();
    const title = (v.title_en || '').toLowerCase();

    // 1. Trunk Lateral Lean / Spine / Torso Posture
    if (
      code.includes('TRUNK') ||
      code.includes('SPINE') ||
      code.includes('LEAN') ||
      code.includes('TORSO')
    ) {
      const torsoJoints: Joint17Name[] = [
        'left_shoulder',
        'right_shoulder',
        'left_hip',
        'right_hip',
      ];
      torsoJoints.forEach(j => highlightedJoints.add(j));
      addBone('left_shoulder', 'right_shoulder');
      addBone('left_shoulder', 'left_hip');
      addBone('right_shoulder', 'right_hip');
      addBone('left_hip', 'right_hip');
    }

    // 2. Shoulder Elevation / Asymmetry / Shrug / Hiking
    if (
      code.includes('SHOULDER') &&
      (code.includes('ASYMMETRY') ||
        code.includes('SHRUG') ||
        code.includes('HIKING') ||
        code.includes('ELEVATION') ||
        code.includes('TILT'))
    ) {
      const isRight = code.includes('RIGHT') || title.includes('right');
      const isLeft = code.includes('LEFT') || title.includes('left');

      if (isRight) {
        highlightedJoints.add('right_shoulder');
        highlightedJoints.add('nose');
        addBone('left_shoulder', 'right_shoulder');
      } else if (isLeft) {
        highlightedJoints.add('left_shoulder');
        highlightedJoints.add('nose');
        addBone('left_shoulder', 'right_shoulder');
      } else {
        highlightedJoints.add('left_shoulder');
        highlightedJoints.add('right_shoulder');
        highlightedJoints.add('nose');
        addBone('left_shoulder', 'right_shoulder');
      }
    }

    // 3. Knee Alignment / Knee Bent Inward / Valgus
    if (code.includes('KNEE')) {
      const isRight = code.includes('RIGHT') || title.includes('right');
      const isLeft = code.includes('LEFT') || title.includes('left');

      if (isRight) {
        highlightedJoints.add('right_hip');
        highlightedJoints.add('right_knee');
        highlightedJoints.add('right_ankle');
        addBone('right_hip', 'right_knee');
        addBone('right_knee', 'right_ankle');
      } else if (isLeft) {
        highlightedJoints.add('left_hip');
        highlightedJoints.add('left_knee');
        highlightedJoints.add('left_ankle');
        addBone('left_hip', 'left_knee');
        addBone('left_knee', 'left_ankle');
      } else {
        // Bilateral knees (e.g. squats)
        highlightedJoints.add('left_hip');
        highlightedJoints.add('left_knee');
        highlightedJoints.add('left_ankle');
        highlightedJoints.add('right_hip');
        highlightedJoints.add('right_knee');
        highlightedJoints.add('right_ankle');
        addBone('left_hip', 'left_knee');
        addBone('left_knee', 'left_ankle');
        addBone('right_hip', 'right_knee');
        addBone('right_knee', 'right_ankle');
      }
    }

    // 4. Elbow Bend / Flare / Arm Flexion
    if (code.includes('ELBOW')) {
      const isRight = code.includes('RIGHT') || title.includes('right');
      const isLeft = code.includes('LEFT') || title.includes('left');

      if (isRight) {
        highlightedJoints.add('right_shoulder');
        highlightedJoints.add('right_elbow');
        highlightedJoints.add('right_wrist');
        addBone('right_shoulder', 'right_elbow');
        addBone('right_elbow', 'right_wrist');
      } else if (isLeft) {
        highlightedJoints.add('left_shoulder');
        highlightedJoints.add('left_elbow');
        highlightedJoints.add('left_wrist');
        addBone('left_shoulder', 'left_elbow');
        addBone('left_elbow', 'left_wrist');
      } else {
        highlightedJoints.add('left_shoulder');
        highlightedJoints.add('left_elbow');
        highlightedJoints.add('left_wrist');
        highlightedJoints.add('right_shoulder');
        highlightedJoints.add('right_elbow');
        highlightedJoints.add('right_wrist');
        addBone('left_shoulder', 'left_elbow');
        addBone('left_elbow', 'left_wrist');
        addBone('right_shoulder', 'right_elbow');
        addBone('right_elbow', 'right_wrist');
      }
    }

    // 5. Hip / Pelvis Instability
    if (code.includes('HIP') || code.includes('PELVIS')) {
      highlightedJoints.add('left_hip');
      highlightedJoints.add('right_hip');
      addBone('left_hip', 'right_hip');
      addBone('left_shoulder', 'left_hip');
      addBone('right_shoulder', 'right_hip');
    }

    // 6. Incomplete ROM / Target Range
    if (code.includes('ROM') || code.includes('RANGE')) {
      if (highlightedJoints.size === 0) {
        // Fallback highlight active limb
        highlightedJoints.add('left_shoulder');
        highlightedJoints.add('left_elbow');
        highlightedJoints.add('left_wrist');
        addBone('left_shoulder', 'left_elbow');
        addBone('left_elbow', 'left_wrist');
      }
    }
  }

  return {
    highlightedJoints,
    highlightedBones,
    hasViolations: highlightedJoints.size > 0 || highlightedBones.size > 0,
  };
}

export function isBoneHighlighted(
  j1: Joint17Name,
  j2: Joint17Name,
  highlightedBones: Set<string>,
): boolean {
  return highlightedBones.has(`${j1}-${j2}`);
}

export function isJointHighlighted(
  joint: Joint17Name,
  highlightedJoints: Set<Joint17Name>,
): boolean {
  return highlightedJoints.has(joint);
}
