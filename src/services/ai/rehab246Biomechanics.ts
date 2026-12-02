import { NormalizedPoseFrame } from '../../types';
import {
  REHAB246_17_JOINT_ORDER,
  REHAB246_COCO17_SWAP,
  REHAB246_MODEL_CONFIG,
} from './rehab246ModelConfig';

/**
 * RehabIQ — REHAB24-6 Biomechanical Feature & Mirroring Engine (TypeScript Port)
 * ===============================================================================
 * Bit-exact port of `D:\Hoor\FYP\RehabIQ_training\scripts\rehab24_6_biomechanics.py`.
 *
 * Computes:
 *  - COCO-17 left-right pose mirroring (`mirrorPoseSequence`)
 *  - 80-channel biomechanical sequence per frame (`extractBiomechSequence`):
 *      * 36 static 2D/3D joint angles, trunk lean, pelvic/shoulder tilt, knee valgus proxy,
 *        stance geometry, and symmetric min/max joint features
 *      * 36 start-frame-relative delta features (baseline offset removal using first <=3 valid frames)
 *      *  8 temporal velocity features on `VEL_IDX = [12, 14, 20, 28, 30, 31, 32, 33]`
 *      * Padded (`!validMask[t]`) frames strictly zeroed
 *  - 882-dim phase-aware repetition tabular kinematic summary (`extractTabularKinematicSummary`):
 *      * vmin(80), q10(80), q50(80), vmean(80), q90(80), vmax(80), vstd(80), vrom(80),
 *        p1(80), p2(80), p3(80), dur(2) = [L / 25.0, L / T]
 */

const EPS = 1e-6;
const NUM_JOINTS = REHAB246_MODEL_CONFIG.NUM_JOINTS; // 17
const CHANNELS = REHAB246_MODEL_CONFIG.CHANNELS_PER_JOINT; // 4
const FRAME_STRIDE = NUM_JOINTS * CHANNELS; // 68
const STATIC_DIM = 36;
const VEL_IDX = [12, 14, 20, 28, 30, 31, 32, 33] as const;
const BIOMECH_DIM = REHAB246_MODEL_CONFIG.BIOMECH_FEATURE_DIM; // 80
const TABULAR_DIM = REHAB246_MODEL_CONFIG.TABULAR_SUMMARY_DIM; // 882

const LEFT_SHOULDER_IDX = 5;
const RIGHT_SHOULDER_IDX = 6;
const LEFT_HIP_IDX = 11;
const RIGHT_HIP_IDX = 12;
const LEFT_KNEE_IDX = 13;
const RIGHT_KNEE_IDX = 14;
const LEFT_ANKLE_IDX = 15;
const RIGHT_ANKLE_IDX = 16;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function angle3Pts3D(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): number {
  const v1x = ax - bx;
  const v1y = ay - by;
  const v1z = az - bz;
  const v2x = cx - bx;
  const v2y = cy - by;
  const v2z = cz - bz;
  const n1 = Math.sqrt(v1x * v1x + v1y * v1y + v1z * v1z) + EPS;
  const n2 = Math.sqrt(v2x * v2x + v2y * v2y + v2z * v2z) + EPS;
  const cosT = clamp((v1x * v2x + v1y * v2y + v1z * v2z) / (n1 * n2), -1.0, 1.0);
  return Math.acos(cosT) / Math.PI;
}

function angle3Pts2D(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  const v1x = ax - bx;
  const v1y = ay - by;
  const v2x = cx - bx;
  const v2y = cy - by;
  const n1 = Math.sqrt(v1x * v1x + v1y * v1y) + EPS;
  const n2 = Math.sqrt(v2x * v2x + v2y * v2y) + EPS;
  const cosT = clamp((v1x * v2x + v1y * v2y) / (n1 * n2), -1.0, 1.0);
  return Math.acos(cosT) / Math.PI;
}

function angleWithVertical3D(vx: number, vy: number, vz: number): number {
  const nv = Math.sqrt(vx * vx + vy * vy + vz * vz) + EPS;
  return Math.acos(clamp(vy / nv, -1.0, 1.0)) / Math.PI;
}

function angleWithVertical2D(vx: number, vy: number): number {
  const nv = Math.sqrt(vx * vx + vy * vy) + EPS;
  return Math.acos(clamp(vy / nv, -1.0, 1.0)) / Math.PI;
}

/**
 * Matches `numpy.percentile(sortedArr, q, method='linear')` identically.
 */
function numpyLinearPercentile(sortedValues: number[], q: number): number {
  const n = sortedValues.length;
  if (n === 0) {
    return 0;
  }
  if (n === 1) {
    return sortedValues[0];
  }
  const pos = (q / 100.0) * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) {
    return sortedValues[lo];
  }
  const frac = pos - lo;
  return sortedValues[lo] + frac * (sortedValues[hi] - sortedValues[lo]);
}

function computeMedian(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

/**
 * Horizontally mirrors a single hip-centered COCO-17 pose sequence `(T, 68)` and swaps L/R joints.
 * Mirrors `mirror_pose_sequences` in `rehab24_6_biomechanics.py`.
 */
export function mirrorPoseSequence(
  poseSeqFlat: Float32Array,
  validMask: readonly boolean[],
): Float32Array {
  const T = validMask.length;
  if (poseSeqFlat.length !== T * FRAME_STRIDE) {
    throw new Error(
      `Expected poseSeqFlat length ${T * FRAME_STRIDE} (${T}x${FRAME_STRIDE}), received ${poseSeqFlat.length}.`,
    );
  }
  const out = new Float32Array(T * FRAME_STRIDE);
  for (let t = 0; t < T; t++) {
    if (!validMask[t]) {
      continue;
    }
    const frameBase = t * FRAME_STRIDE;
    for (let j = 0; j < NUM_JOINTS; j++) {
      const srcJ = REHAB246_COCO17_SWAP[j];
      const srcBase = frameBase + srcJ * CHANNELS;
      const dstBase = frameBase + j * CHANNELS;
      out[dstBase] = -poseSeqFlat[srcBase]; // flip X
      out[dstBase + 1] = poseSeqFlat[srcBase + 1];
      out[dstBase + 2] = poseSeqFlat[srcBase + 2];
      out[dstBase + 3] = poseSeqFlat[srcBase + 3];
    }
  }
  return out;
}

/**
 * Computes `(T, 80)` biomechanical kinematic sequence for a single hip-centered COCO-17 sequence.
 * Bit-exact port of `extract_biomech_sequences` in `rehab24_6_biomechanics.py`.
 */
export function extractBiomechSequence(
  poseSeqFlat: Float32Array,
  validMask: readonly boolean[],
): Float32Array {
  const T = validMask.length;
  if (poseSeqFlat.length !== T * FRAME_STRIDE) {
    throw new Error(
      `Expected poseSeqFlat length ${T * FRAME_STRIDE} (${T}x${FRAME_STRIDE}), received ${poseSeqFlat.length}.`,
    );
  }

  // Step 1: 36 static features per frame (stored as float32 matching numpy float32)
  const staticFeats = new Float32Array(T * STATIC_DIM);

  for (let t = 0; t < T; t++) {
    const fb = t * FRAME_STRIDE;
    const jx = (j: number) => poseSeqFlat[fb + j * CHANNELS];
    const jy = (j: number) => poseSeqFlat[fb + j * CHANNELS + 1];
    const jz = (j: number) => poseSeqFlat[fb + j * CHANNELS + 2];

    const lShX = jx(LEFT_SHOULDER_IDX), lShY = jy(LEFT_SHOULDER_IDX), lShZ = jz(LEFT_SHOULDER_IDX);
    const rShX = jx(RIGHT_SHOULDER_IDX), rShY = jy(RIGHT_SHOULDER_IDX), rShZ = jz(RIGHT_SHOULDER_IDX);
    const lHipX = jx(LEFT_HIP_IDX), lHipY = jy(LEFT_HIP_IDX), lHipZ = jz(LEFT_HIP_IDX);
    const rHipX = jx(RIGHT_HIP_IDX), rHipY = jy(RIGHT_HIP_IDX), rHipZ = jz(RIGHT_HIP_IDX);
    const lKnX = jx(LEFT_KNEE_IDX), lKnY = jy(LEFT_KNEE_IDX), lKnZ = jz(LEFT_KNEE_IDX);
    const rKnX = jx(RIGHT_KNEE_IDX), rKnY = jy(RIGHT_KNEE_IDX), rKnZ = jz(RIGHT_KNEE_IDX);
    const lAnX = jx(LEFT_ANKLE_IDX), lAnY = jy(LEFT_ANKLE_IDX), lAnZ = jz(LEFT_ANKLE_IDX);
    const rAnX = jx(RIGHT_ANKLE_IDX), rAnY = jy(RIGHT_ANKLE_IDX), rAnZ = jz(RIGHT_ANKLE_IDX);

    const midShX = 0.5 * (lShX + rShX);
    const midShY = 0.5 * (lShY + rShY);
    const midShZ = 0.5 * (lShZ + rShZ);
    const midHipX = 0.5 * (lHipX + rHipX);
    const midHipY = 0.5 * (lHipY + rHipY);
    const midHipZ = 0.5 * (lHipZ + rHipZ);

    const lKnee3d = angle3Pts3D(lHipX, lHipY, lHipZ, lKnX, lKnY, lKnZ, lAnX, lAnY, lAnZ);
    const rKnee3d = angle3Pts3D(rHipX, rHipY, rHipZ, rKnX, rKnY, rKnZ, rAnX, rAnY, rAnZ);
    const lKnee2d = angle3Pts2D(lHipX, lHipY, lKnX, lKnY, lAnX, lAnY);
    const rKnee2d = angle3Pts2D(rHipX, rHipY, rKnX, rKnY, rAnX, rAnY);

    const lHip3d = angle3Pts3D(lShX, lShY, lShZ, lHipX, lHipY, lHipZ, lKnX, lKnY, lKnZ);
    const rHip3d = angle3Pts3D(rShX, rShY, rShZ, rHipX, rHipY, rHipZ, rKnX, rKnY, rKnZ);
    const lHip2d = angle3Pts2D(lShX, lShY, lHipX, lHipY, lKnX, lKnY);
    const rHip2d = angle3Pts2D(rShX, rShY, rHipX, rHipY, rKnX, rKnY);

    const lLegVert2d = angleWithVertical2D(lAnX - lHipX, lAnY - lHipY);
    const rLegVert2d = angleWithVertical2D(rAnX - rHipX, rAnY - rHipY);
    const lLegVert3d = angleWithVertical3D(lAnX - lHipX, lAnY - lHipY, lAnZ - lHipZ);
    const rLegVert3d = angleWithVertical3D(rAnX - rHipX, rAnY - rHipY, rAnZ - rHipZ);
    const interLeg3d = angle3Pts3D(lAnX, lAnY, lAnZ, midHipX, midHipY, midHipZ, rAnX, rAnY, rAnZ);
    const interLeg2d = angle3Pts2D(lAnX, lAnY, midHipX, midHipY, rAnX, rAnY);

    const trunkLean3d = angleWithVertical3D(midHipX - midShX, midHipY - midShY, midHipZ - midShZ);
    const trunkLean2d = angleWithVertical2D(midHipX - midShX, midHipY - midShY);

    const dShHipX = midShX - midHipX;
    const dShHipY = midShY - midHipY;
    const dShHipZ = midShZ - midHipZ;
    const trunkLatSigned =
      dShHipX / (Math.sqrt(dShHipX * dShHipX + dShHipY * dShHipY) + EPS);
    const trunkSagSigned =
      dShHipZ / (Math.sqrt(dShHipX * dShHipX + dShHipY * dShHipY + dShHipZ * dShHipZ) + EPS);

    const pelvicTiltY = lHipY - rHipY;
    const shoulderTiltY = lShY - rShY;

    const hipToAnkleY = 0.5 * (lAnY + rAnY) - midHipY;
    const kneeToHipY = 0.5 * (lKnY + rKnY) - midHipY;
    const ankleYDiff = Math.abs(lAnY - rAnY);
    const ankleXSpread = Math.abs(lAnX - rAnX);
    const ankleZSpread = Math.abs(lAnZ - rAnZ);
    const kneeXSpread = Math.abs(lKnX - rKnX);

    const lValgus = lKnX - 0.5 * (lHipX + lAnX);
    const rValgus = -(rKnX - 0.5 * (rHipX + rAnX));

    const minKnee3d = Math.min(lKnee3d, rKnee3d);
    const maxKnee3d = Math.max(lKnee3d, rKnee3d);
    const minKnee2d = Math.min(lKnee2d, rKnee2d);
    const minHip3d = Math.min(lHip3d, rHip3d);
    const maxLegVert2d = Math.max(lLegVert2d, rLegVert2d);
    const maxLegVert3d = Math.max(lLegVert3d, rLegVert3d);
    const kneeAsym = Math.abs(lKnee3d - rKnee3d);
    const hipAsym = Math.abs(lHip3d - rHip3d);

    const sb = t * STATIC_DIM;
    staticFeats[sb + 0] = lKnee3d;
    staticFeats[sb + 1] = rKnee3d;
    staticFeats[sb + 2] = lKnee2d;
    staticFeats[sb + 3] = rKnee2d;
    staticFeats[sb + 4] = lHip3d;
    staticFeats[sb + 5] = rHip3d;
    staticFeats[sb + 6] = lHip2d;
    staticFeats[sb + 7] = rHip2d;
    staticFeats[sb + 8] = lLegVert2d;
    staticFeats[sb + 9] = rLegVert2d;
    staticFeats[sb + 10] = lLegVert3d;
    staticFeats[sb + 11] = rLegVert3d;
    staticFeats[sb + 12] = interLeg3d;
    staticFeats[sb + 13] = interLeg2d;
    staticFeats[sb + 14] = trunkLean3d;
    staticFeats[sb + 15] = trunkLean2d;
    staticFeats[sb + 16] = Math.abs(trunkLatSigned);
    staticFeats[sb + 17] = trunkSagSigned;
    staticFeats[sb + 18] = Math.abs(pelvicTiltY);
    staticFeats[sb + 19] = Math.abs(shoulderTiltY);
    staticFeats[sb + 20] = hipToAnkleY;
    staticFeats[sb + 21] = kneeToHipY;
    staticFeats[sb + 22] = ankleYDiff;
    staticFeats[sb + 23] = ankleXSpread;
    staticFeats[sb + 24] = ankleZSpread;
    staticFeats[sb + 25] = kneeXSpread;
    staticFeats[sb + 26] = lValgus;
    staticFeats[sb + 27] = rValgus;
    staticFeats[sb + 28] = minKnee3d;
    staticFeats[sb + 29] = maxKnee3d;
    staticFeats[sb + 30] = minKnee2d;
    staticFeats[sb + 31] = minHip3d;
    staticFeats[sb + 32] = maxLegVert2d;
    staticFeats[sb + 33] = maxLegVert3d;
    staticFeats[sb + 34] = kneeAsym;
    staticFeats[sb + 35] = hipAsym;
  }

  // Step 2: Baseline pose = mean of first min(3, numValid) valid frames
  const validIndices: number[] = [];
  for (let t = 0; t < T; t++) {
    if (validMask[t]) {
      validIndices.push(t);
    }
  }
  const basePose = new Float32Array(STATIC_DIM);
  const baseCount = Math.min(3, validIndices.length);
  if (baseCount > 0) {
    for (let k = 0; k < baseCount; k++) {
      const sb = validIndices[k] * STATIC_DIM;
      for (let f = 0; f < STATIC_DIM; f++) {
        basePose[f] += staticFeats[sb + f];
      }
    }
    for (let f = 0; f < STATIC_DIM; f++) {
      basePose[f] /= baseCount;
    }
  }

  // Step 3: Assemble [static(36), delta(36), vel(8)] = 80 channels, zeroing invalid frames
  const out = new Float32Array(T * BIOMECH_DIM);
  for (let t = 0; t < T; t++) {
    if (!validMask[t]) {
      continue; // strictly zeroed
    }
    const sb = t * STATIC_DIM;
    const ob = t * BIOMECH_DIM;

    for (let f = 0; f < STATIC_DIM; f++) {
      const val = staticFeats[sb + f];
      out[ob + f] = val;
      out[ob + STATIC_DIM + f] = baseCount > 0 ? val - basePose[f] : 0;
    }

    if (t > 0) {
      const prevSb = (t - 1) * STATIC_DIM;
      for (let vi = 0; vi < VEL_IDX.length; vi++) {
        const ch = VEL_IDX[vi];
        out[ob + 72 + vi] = staticFeats[sb + ch] - staticFeats[prevSb + ch];
      }
    }
  }

  return out;
}

/**
 * Aggregates `(T, 80)` biomechanical sequence over valid frames into the exact 882-dim
 * repetition summary vector expected by the exported REHAB24-6 classifiers.
 * Bit-exact port of `extract_tabular_kinematic_summary` in `rehab24_6_biomechanics.py`.
 */
export function extractTabularKinematicSummary(
  biomechSeq: Float32Array,
  validMask: readonly boolean[],
): Float32Array {
  const T = validMask.length;
  if (biomechSeq.length !== T * BIOMECH_DIM) {
    throw new Error(
      `Expected biomechSeq length ${T * BIOMECH_DIM} (${T}x${BIOMECH_DIM}), received ${biomechSeq.length}.`,
    );
  }

  const validRowIndices: number[] = [];
  for (let t = 0; t < T; t++) {
    if (validMask[t]) {
      validRowIndices.push(t);
    }
  }

  // Fallback matching Python: if L < 3, use first 3 frames
  const rowsToUse =
    validRowIndices.length >= 3
      ? validRowIndices
      : [0, Math.min(1, T - 1), Math.min(2, T - 1)];
  const L = rowsToUse.length;

  const s1 = Math.floor(L / 3);
  const s2 = Math.floor((2 * L) / 3);
  const p1End = Math.max(1, s1);
  const p2Start = p1End;
  const p2End = Math.max(2, s2);
  const p3Start = p2End;

  const summary = new Float32Array(TABULAR_DIM);
  const colValues = new Array<number>(L);

  for (let f = 0; f < BIOMECH_DIM; f++) {
    let minVal = Infinity;
    let maxVal = -Infinity;
    let sum = 0;

    for (let i = 0; i < L; i++) {
      const v = biomechSeq[rowsToUse[i] * BIOMECH_DIM + f];
      colValues[i] = v;
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
      sum += v;
    }

    const mean = sum / L;
    let sqDiffSum = 0;
    for (let i = 0; i < L; i++) {
      const d = colValues[i] - mean;
      sqDiffSum += d * d;
    }
    const std = Math.sqrt(sqDiffSum / L);
    const rom = maxVal - minVal;

    // 3-phase means over original chronological order
    let p1Sum = 0;
    for (let i = 0; i < p1End; i++) p1Sum += colValues[i];
    const p1Mean = p1Sum / p1End;

    let p2Sum = 0;
    const p2Len = Math.max(1, p2End - p2Start);
    for (let i = p2Start; i < p2End; i++) p2Sum += colValues[i];
    const p2Mean = p2End > p2Start ? p2Sum / p2Len : 0;

    let p3Sum = 0;
    const p3Len = Math.max(1, L - p3Start);
    for (let i = p3Start; i < L; i++) p3Sum += colValues[i];
    const p3Mean = L > p3Start ? p3Sum / p3Len : 0;

    // Sort copy for exact linear percentiles [10, 50, 90]
    const sorted = [...colValues].sort((a, b) => a - b);
    const q10 = numpyLinearPercentile(sorted, 10);
    const q50 = numpyLinearPercentile(sorted, 50);
    const q90 = numpyLinearPercentile(sorted, 90);

    // Exact concatenation layout:
    // [vmin(0), q10(1), q50(2), vmean(3), q90(4), vmax(5), vstd(6), vrom(7), p1(8), p2(9), p3(10), dur(880..881)]
    summary[0 * BIOMECH_DIM + f] = minVal;
    summary[1 * BIOMECH_DIM + f] = q10;
    summary[2 * BIOMECH_DIM + f] = q50;
    summary[3 * BIOMECH_DIM + f] = mean;
    summary[4 * BIOMECH_DIM + f] = q90;
    summary[5 * BIOMECH_DIM + f] = maxVal;
    summary[6 * BIOMECH_DIM + f] = std;
    summary[7 * BIOMECH_DIM + f] = rom;
    summary[8 * BIOMECH_DIM + f] = p1Mean;
    summary[9 * BIOMECH_DIM + f] = p2Mean;
    summary[10 * BIOMECH_DIM + f] = p3Mean;
  }

  // Duration features
  summary[880] = L / 25.0;
  summary[881] = L / T;

  return summary;
}

export interface PreparedRehab246PoseSequence {
  poseSeqFlat: Float32Array; // length 144 * 68
  validMask: boolean[]; // length 144
  validFrameCount: number;
  appliedTorsoScale: number;
  wasResampled: boolean;
}

/**
 * Converts a sequence of live image-normalized `NormalizedPoseFrame` objects into the
 * exact `(144, 68)` hip-centered, torso-normalized COCO-17 pose tensor + `(144,)` valid mask
 * expected by the trained REHAB24-6 biomechanical classifiers.
 *
 * - If `frames.length <= 144`: places all valid frames sequentially at `0..L-1` and strictly
 *   zero-pads `L..143` with `validMask[t] = false` (matching training padding).
 * - If `frames.length > 144`: uniformly resamples down to 144 frames with `validMask[t] = true`.
 * - Centers `(x, y, z)` at `mid_hip = 0.5 * (left_hip + right_hip)` per frame.
 * - Scales `(x, y)` by the sequence median 2D torso length `||mid_shoulder - mid_hip||`
 *   so standing `hip_to_ankle_y ≈ 1.4` matches the REHAB24-6 training distribution.
 */
export function prepareRehab246SequenceFromFrames(
  frames: readonly NormalizedPoseFrame[],
  options?: {
    minTorsoScale?: number;
    alreadyHipCentered?: boolean;
  },
): PreparedRehab246PoseSequence {
  const T = REHAB246_MODEL_CONFIG.SEQUENCE_LENGTH; // 144
  const minTorsoScale = options?.minTorsoScale ?? 1e-4;
  const alreadyHipCentered = options?.alreadyHipCentered ?? false;

  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error('Cannot prepare REHAB24-6 pose sequence from an empty frame array.');
  }

  // Uniformly downsample if repetition exceeded 144 frames; otherwise preserve exact length + zero-pad
  const wasResampled = frames.length > T;
  const selectedFrames: NormalizedPoseFrame[] = wasResampled
    ? Array.from({ length: T }, (_, t) => {
        const srcIdx = Math.min(
          frames.length - 1,
          Math.round((t * (frames.length - 1)) / (T - 1)),
        );
        return frames[srcIdx];
      })
    : [...frames];

  const L = selectedFrames.length;
  const validMask: boolean[] = new Array(T).fill(false);
  const rawFlat = new Float32Array(T * FRAME_STRIDE);

  for (let t = 0; t < L; t++) {
    const frame = selectedFrames[t];
    if (!frame || !frame.joints) {
      throw new Error(`Invalid pose frame at index ${t}.`);
    }
    validMask[t] = true;
    const fb = t * FRAME_STRIDE;

    for (let j = 0; j < NUM_JOINTS; j++) {
      const jointName = REHAB246_17_JOINT_ORDER[j];
      const pt = frame.joints[jointName];
      if (!pt) {
        throw new Error(`Missing joint '${jointName}' at frame ${t}.`);
      }
      const z = pt.z ?? 0;
      if (
        !Number.isFinite(pt.x) ||
        !Number.isFinite(pt.y) ||
        !Number.isFinite(z) ||
        !Number.isFinite(pt.confidence)
      ) {
        throw new Error(`Non-finite coordinates for joint '${jointName}' at frame ${t}.`);
      }
      const jb = fb + j * CHANNELS;
      rawFlat[jb] = pt.x;
      rawFlat[jb + 1] = pt.y;
      rawFlat[jb + 2] = z;
      rawFlat[jb + 3] = pt.confidence;
    }
  }

  if (alreadyHipCentered) {
    return {
      poseSeqFlat: rawFlat,
      validMask,
      validFrameCount: L,
      appliedTorsoScale: 1.0,
      wasResampled,
    };
  }

  // Compute sequence median 2D torso length across valid frames
  const torsoLengths: number[] = new Array(L);
  for (let t = 0; t < L; t++) {
    const fb = t * FRAME_STRIDE;
    const lh = fb + LEFT_HIP_IDX * CHANNELS;
    const rh = fb + RIGHT_HIP_IDX * CHANNELS;
    const ls = fb + LEFT_SHOULDER_IDX * CHANNELS;
    const rs = fb + RIGHT_SHOULDER_IDX * CHANNELS;

    const midHipX = 0.5 * (rawFlat[lh] + rawFlat[rh]);
    const midHipY = 0.5 * (rawFlat[lh + 1] + rawFlat[rh + 1]);
    const midShX = 0.5 * (rawFlat[ls] + rawFlat[rs]);
    const midShY = 0.5 * (rawFlat[ls + 1] + rawFlat[rs + 1]);

    const dx = midShX - midHipX;
    const dy = midShY - midHipY;
    torsoLengths[t] = Math.sqrt(dx * dx + dy * dy);
  }

  const medianTorsoScale = computeMedian(torsoLengths);
  if (!Number.isFinite(medianTorsoScale) || medianTorsoScale < minTorsoScale) {
    throw new Error(
      `Degenerate torso length (${medianTorsoScale}) encountered during REHAB24-6 hip-centered normalization.`,
    );
  }

  const normalizedFlat = new Float32Array(T * FRAME_STRIDE);
  for (let t = 0; t < L; t++) {
    const fb = t * FRAME_STRIDE;
    const lh = fb + LEFT_HIP_IDX * CHANNELS;
    const rh = fb + RIGHT_HIP_IDX * CHANNELS;

    const midHipX = 0.5 * (rawFlat[lh] + rawFlat[rh]);
    const midHipY = 0.5 * (rawFlat[lh + 1] + rawFlat[rh + 1]);
    const midHipZ = 0.5 * (rawFlat[lh + 2] + rawFlat[rh + 2]);

    for (let j = 0; j < NUM_JOINTS; j++) {
      const jb = fb + j * CHANNELS;
      normalizedFlat[jb] = (rawFlat[jb] - midHipX) / medianTorsoScale;
      normalizedFlat[jb + 1] = (rawFlat[jb + 1] - midHipY) / medianTorsoScale;
      normalizedFlat[jb + 2] = (rawFlat[jb + 2] - midHipZ) / medianTorsoScale;
      normalizedFlat[jb + 3] = rawFlat[jb + 3];
    }
  }

  return {
    poseSeqFlat: normalizedFlat,
    validMask,
    validFrameCount: L,
    appliedTorsoScale: medianTorsoScale,
    wasResampled,
  };
}
