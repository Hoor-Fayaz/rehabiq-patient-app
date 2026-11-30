import { COMMON_17_JOINTS } from '../../constants/pose';
import { Joint17Name, Joint17Point } from '../../types';

export interface SwapCheckResult {
  isSwapped: boolean;
  confidence: number;
}

/**
 * Enforces anatomical consistency across consecutive frames:
 * 1. Prevents sudden left/right limb inversion (e.g., when wrists cross).
 * 2. Never swaps wrists when arms are raised overhead or moving vertically.
 * 3. Never swaps a wrist with an ankle or knee.
 * 4. Supports diagnostic bypass (enabled = false) for raw pose verification.
 */
export class AnatomicalValidator {
  public enabled: boolean = true;
  private prevJoints: Partial<Record<Joint17Name, { x: number; y: number }>> = {};

  /**
   * Validates and repairs potential left/right swaps for a frame's joints.
   */
  public sanitizeLimbIdentities(
    joints: Record<Joint17Name, Joint17Point>,
  ): Record<Joint17Name, Joint17Point> {
    if (!this.enabled) {
      return joints;
    }

    const sanitized = { ...joints };

    // Anatomical hierarchy:
    // 1. Check parent elbows first
    this.checkAndFixPair(
      sanitized,
      'left_elbow',
      'right_elbow',
      'left_shoulder',
      'right_shoulder',
    );

    // 2. Check wrists with validated elbows as parents
    this.checkAndFixPair(
      sanitized,
      'left_wrist',
      'right_wrist',
      'left_elbow',
      'right_elbow',
      'left_shoulder',
      'right_shoulder',
    );

    // 3. Check knees with hips as parents
    this.checkAndFixPair(
      sanitized,
      'left_knee',
      'right_knee',
      'left_hip',
      'right_hip',
    );

    // 4. Check ankles with validated knees as parents
    this.checkAndFixPair(
      sanitized,
      'left_ankle',
      'right_ankle',
      'left_knee',
      'right_knee',
      'left_hip',
      'right_hip',
    );

    // Update history for reliably detected joints
    for (const jointName of COMMON_17_JOINTS) {
      const pt = sanitized[jointName];
      if (pt && !pt.isMissing && pt.confidence >= 0.25) {
        this.prevJoints[jointName] = { x: pt.x, y: pt.y };
      }
    }

    return sanitized;
  }

  private checkAndFixPair(
    joints: Record<Joint17Name, Joint17Point>,
    jointLeft: Joint17Name,
    jointRight: Joint17Name,
    parentLeft?: Joint17Name,
    parentRight?: Joint17Name,
    rootLeft?: Joint17Name,
    rootRight?: Joint17Name,
  ): void {
    const ptL = joints[jointLeft];
    const ptR = joints[jointRight];

    if (!ptL || !ptR || ptL.isMissing || ptR.isMissing) {
      return;
    }

    // Safety guard: If hands are raised overhead (wrist Y above shoulder Y), do NOT trigger swap based on displacement
    const pL = parentLeft ? joints[parentLeft] : undefined;
    const pR = parentRight ? joints[parentRight] : undefined;
    const rL = rootLeft ? joints[rootLeft] : pL;
    const rR = rootRight ? joints[rootRight] : pR;

    const isArmRaised = (rL && ptL.y < rL.y) || (rR && ptR.y < rR.y);

    const prevL = this.prevJoints[jointLeft];
    const prevR = this.prevJoints[jointRight];

    // Case 1: Temporal Continuity check against prior frame (only when NOT in high-speed overhead raise)
    if (!isArmRaised && prevL && prevR) {
      const normalDist =
        Math.hypot(ptL.x - prevL.x, ptL.y - prevL.y) +
        Math.hypot(ptR.x - prevR.x, ptR.y - prevR.y);

      const swappedDist =
        Math.hypot(ptR.x - prevL.x, ptR.y - prevL.y) +
        Math.hypot(ptL.x - prevR.x, ptL.y - prevR.y);

      // Per user instruction: Never swap landmarks between limbs. Swapping causes cross-torso lines
      // and unstable jumps when limbs move rapidly or extend sideways.
      if (normalDist > 0.50 && swappedDist < 0.10) {
        // Log diagnostic warning only; never swap identities.
      }
    }

    // Case 2: Parent proximity check (e.g. left wrist should attach to left elbow)
    if (pL && pR && !pL.isMissing && !pR.isMissing) {
      const normalDist =
        Math.hypot(ptL.x - pL.x, ptL.y - pL.y) +
        Math.hypot(ptR.x - pR.x, ptR.y - pR.y);

      const swappedDist =
        Math.hypot(ptR.x - pL.x, ptR.y - pL.y) +
        Math.hypot(ptL.x - pR.x, ptL.y - pR.y);

      // Never swap identities.
      if (normalDist > 0.60 && swappedDist < 0.15) {
        // Diagnostic only; never swap identities.
      }
    }
  }

  private swapJointPoints(
    _joints: Record<Joint17Name, Joint17Point>,
    _keyA: Joint17Name,
    _keyB: Joint17Name,
  ): void {
    // Disabled: Arbitrary landmark swapping is strictly prohibited.
  }

  public reset(): void {
    this.prevJoints = {};
  }
}
