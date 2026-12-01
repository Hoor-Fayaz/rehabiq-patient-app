import {
  CAPTURE_QUALITY_CONSTANTS,
  COMMON_17_JOINTS,
  MEDIAPIPE_TO_17_JOINT_MAP,
  YOLO26N_TO_17_JOINT_MAP,
} from '../../constants/pose';
import {
  DetectedPersonCandidate,
  Joint17Name,
  Joint17Point,
  NormalizedPoseFrame,
  PoseSourceType,
} from '../../types';
import { AnatomicalValidator } from './anatomicalValidator';

const defaultValidator = new AnatomicalValidator();

export interface RawLandmarkInput {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  confidence?: number;
}

/**
 * Maps MediaPipe Pose Landmarker (33 landmarks) or YOLO26n-Pose (17 keypoints)
 * into the standardized RehabIQ Common 17-Joint representation (OBJ-01, FR-01).
 * Enforces anatomical left/right limb consistency to prevent swapping during arm movements.
 */
export function normalizeToCommon17Joints(
  rawLandmarks: RawLandmarkInput[],
  source: PoseSourceType,
  frameIndex: number,
  timestampMs: number,
  personId: string = 'patient-primary',
  minConfidence: number = CAPTURE_QUALITY_CONSTANTS.MIN_JOINT_CONFIDENCE,
  validator: AnatomicalValidator = defaultValidator,
  namedJoints?: Partial<Record<Joint17Name, { x: number; y: number; confidence: number }>>,
): NormalizedPoseFrame {
  const indexMap =
    source === 'MediaPipe' ? MEDIAPIPE_TO_17_JOINT_MAP : YOLO26N_TO_17_JOINT_MAP;

  const rawJoints = {} as Record<Joint17Name, Joint17Point>;
  const missingMask: boolean[] = [];

  COMMON_17_JOINTS.forEach((jointName, idx) => {
    let x = 0;
    let y = 0;
    let z = 0;
    let conf = 0;

    // 1. Prefer semantic named joint if available
    if (namedJoints && namedJoints[jointName]) {
      const nj = namedJoints[jointName]!;
      x = nj.x;
      y = nj.y;
      conf = nj.confidence;
      const sourceIndex = indexMap[jointName];
      const rawForZ =
        (rawLandmarks && rawLandmarks[sourceIndex]) ||
        (rawLandmarks && rawLandmarks.length === 17 ? rawLandmarks[idx] : undefined);
      if (rawForZ && typeof rawForZ.z === 'number' && Number.isFinite(rawForZ.z)) {
        z = rawForZ.z;
      }
    } else {
      // 2. Fallback to array indexing
      const sourceIndex = indexMap[jointName];
      const raw = (rawLandmarks && rawLandmarks[sourceIndex]) || (rawLandmarks && rawLandmarks.length === 17 ? rawLandmarks[idx] : undefined);
      if (raw) {
        x = raw.x;
        y = raw.y;
        z = typeof raw.z === 'number' && Number.isFinite(raw.z) ? raw.z : 0;
        conf =
          typeof raw.visibility === 'number'
            ? raw.visibility
            : typeof raw.confidence === 'number'
              ? raw.confidence
              : 0;
      }
    }

    const outOfFrame = x < 0 || x > 1 || y < 0 || y > 1;
    const isMissing = conf < minConfidence || outOfFrame;

    rawJoints[jointName] = {
      index: idx,
      name: jointName,
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, y)),
      z,
      confidence: Number(conf.toFixed(3)),
      isMissing,
      isInterpolated: false,
    };
    missingMask.push(isMissing);
  });

  // Apply anatomical identity sanitation
  const joints = validator.sanitizeLimbIdentities(rawJoints);

  if (frameIndex % 15 === 0) {
    const lw = joints['left_wrist'];
    const rw = joints['right_wrist'];
    const la = joints['left_ankle'];
    const ra = joints['right_ankle'];
    console.log(
      `[Stage 3-Normalized] Frame #${frameIndex}: ` +
      `L-Wrist=(${lw && !lw.isMissing ? lw.x.toFixed(3) : '--'}, ${lw && !lw.isMissing ? lw.y.toFixed(3) : '--'}, c=${lw ? lw.confidence.toFixed(2) : '--'}), ` +
      `R-Wrist=(${rw && !rw.isMissing ? rw.x.toFixed(3) : '--'}, ${rw && !rw.isMissing ? rw.y.toFixed(3) : '--'}, c=${rw ? rw.confidence.toFixed(2) : '--'}), ` +
      `L-Ankle=(${la && !la.isMissing ? la.x.toFixed(3) : '--'}, ${la && !la.isMissing ? la.y.toFixed(3) : '--'}), ` +
      `R-Ankle=(${ra && !ra.isMissing ? ra.x.toFixed(3) : '--'}, ${ra && !ra.isMissing ? ra.y.toFixed(3) : '--'})`
    );
  }

  return {
    timestampMs,
    frameIndex,
    source,
    personId,
    joints,
    missingMask,
  };
}

/**
 * Interpolates brief missing intervals only within the validated short-gap limit (Section 10.1 & 10.2).
 * Prolonged gaps (> maxShortGapFrames) are kept marked as missing (`isMissing: true`) and never concealed.
 */
export function interpolateShortPoseGaps(
  sequence: NormalizedPoseFrame[],
  maxShortGapFrames: number = CAPTURE_QUALITY_CONSTANTS.MAX_SHORT_GAP_FRAMES,
): NormalizedPoseFrame[] {
  if (sequence.length < 3) {
    return sequence;
  }

  // Deep clone frames so original observations are not mutated unexpectedly
  const result: NormalizedPoseFrame[] = sequence.map(frame => ({
    ...frame,
    missingMask: [...frame.missingMask],
    joints: Object.fromEntries(
      COMMON_17_JOINTS.map(name => [name, { ...frame.joints[name] }]),
    ) as Record<Joint17Name, Joint17Point>,
  }));

  COMMON_17_JOINTS.forEach((jointName, jointIdx) => {
    let i = 0;
    while (i < result.length) {
      if (!result[i].joints[jointName].isMissing) {
        i++;
        continue;
      }

      // Start of a missing gap at index i
      const gapStart = i;
      while (i < result.length && result[i].joints[jointName].isMissing) {
        i++;
      }
      const gapEnd = i - 1;
      const gapLength = gapEnd - gapStart + 1;

      const prevValidIdx = gapStart - 1;
      const nextValidIdx = i < result.length ? i : -1;

      if (
        gapLength <= maxShortGapFrames &&
        prevValidIdx >= 0 &&
        nextValidIdx !== -1
      ) {
        const startJoint = result[prevValidIdx].joints[jointName];
        const endJoint = result[nextValidIdx].joints[jointName];

        for (let k = gapStart; k <= gapEnd; k++) {
          const alpha = (k - prevValidIdx) / (nextValidIdx - prevValidIdx);
          result[k].joints[jointName] = {
            index: jointIdx,
            name: jointName,
            x: Number((startJoint.x + alpha * (endJoint.x - startJoint.x)).toFixed(4)),
            y: Number((startJoint.y + alpha * (endJoint.y - startJoint.y)).toFixed(4)),
            z: Number(
              ((startJoint.z ?? 0) + alpha * ((endJoint.z ?? 0) - (startJoint.z ?? 0))).toFixed(4),
            ),
            confidence: Number(
              (Math.min(startJoint.confidence, endJoint.confidence) * 0.85).toFixed(3),
            ),
            isMissing: false,
            isInterpolated: true, // Explicit indicator that coordinate is interpolated, not directly observed
          };
          result[k].missingMask[jointIdx] = false;
        }
      }
    }
  });

  return result;
}

/**
 * Matches the patient-selected person across consecutive frames in multi-person scenes (Section 10.2).
 * Returns null if tracking becomes ambiguous or the selected person disappears.
 */
export function matchLockedPersonCandidate(
  candidates: DetectedPersonCandidate[],
  lockedPersonId: string | null,
  lastCenter: { x: number; y: number } | null,
): { matched: DetectedPersonCandidate | null; isAmbiguous: boolean } {
  if (!candidates || candidates.length === 0) {
    return { matched: null, isAmbiguous: false };
  }

  // Single person in frame is always the patient
  if (candidates.length === 1) {
    return { matched: candidates[0], isAmbiguous: false };
  }

  // Multiple people in frame: match by locked ID first
  if (lockedPersonId) {
    const exactId = candidates.find(c => c.personId === lockedPersonId);
    if (exactId) {
      return { matched: exactId, isAmbiguous: false };
    }
  }

  // Otherwise match by spatial proximity to last known center
  if (lastCenter) {
    const sorted = [...candidates].sort(
      (a, b) =>
        Math.hypot(a.centerX - lastCenter.x, a.centerY - lastCenter.y) -
        Math.hypot(b.centerX - lastCenter.x, b.centerY - lastCenter.y),
    );
    const closestDist = Math.hypot(
      sorted[0].centerX - lastCenter.x,
      sorted[0].centerY - lastCenter.y,
    );
    if (closestDist <= 0.35) {
      return { matched: sorted[0], isAmbiguous: false };
    }
  }

  return { matched: null, isAmbiguous: true };
}
