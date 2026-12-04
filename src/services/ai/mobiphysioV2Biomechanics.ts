import { NormalizedPoseFrame } from '../../types';
import {
  MOBIPHYSIO_17_JOINT_ORDER,
  MobiPhysioExerciseKey,
} from './mobiphysioModelConfig';

/**
 * Bit-accurate TypeScript port of `D:\Hoor\FYP\RehabIQ_training\scripts\mobiphysio_biomechanics.py`.
 *
 * Extracts the exact 486-dimensional pure-2D EAAQ biomechanical & temporal feature vector
 * from a (T, 17, 4) normalized COCO-17 pose sequence + timestamps_ms:
 *   - 392 frame kinematics distribution stats (56 channels x 7 stats: min, q10, q50, mean, q90, max, std)
 *   -  48 start-relative baseline-removed delta stats (16 core channels x 3 stats)
 *   -  12 primary movement rep-count, tempo, peak consistency, hold & FFT periodicity features
 *   -  12 secondary movement rep/control features
 *   -   8 real-time angular velocity, acceleration, and smoothness/jerk features
 *   -   8 2D wrist orbit / circularity features
 *   -   6 temporal & capture quality context features
 * Total = 486 float32 features, zero 3D Z-depth dependency.
 */

export interface ExpertManifoldParams {
  n_posture_dims: number;
  robust_center: number[];
  robust_scale: number[];
  pca_mean: number[];
  pca_components: number[][];
  expert_centroid: number[];
  expert_pca_points: number[][];
}

const EPS = 1e-6;
const LEFT_SHOULDER = 5;
const RIGHT_SHOULDER = 6;
const LEFT_HIP = 11;
const RIGHT_HIP = 12;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function norm2(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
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
  const cosVal = clamp((v1x * v2x + v1y * v2y) / (n1 * n2), -1, 1);
  return Math.acos(cosVal) / Math.PI;
}

function angleWithVertical2D(vx: number, vy: number): number {
  const nv = Math.sqrt(vx * vx + vy * vy) + EPS;
  return Math.acos(clamp(vy / nv, -1, 1)) / Math.PI;
}

function percentileLinear(sorted: Float64Array, p: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0];
  const idx = (p / 100) * (n - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

function medianOf(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = Float64Array.from(arr).sort();
  return percentileLinear(s, 50);
}

function smooth1D(sig: Float64Array, win: number = 5): Float64Array {
  const n = sig.length;
  if (n < win || win < 3) return Float64Array.from(sig);
  const pad = Math.floor(win / 2);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -pad; k <= pad; k++) {
      const idx = clamp(i + k, 0, n - 1);
      sum += sig[idx];
    }
    out[i] = sum / win;
  }
  return out;
}

function realFftPowerSpectrum(centered: Float64Array): Float64Array {
  const n = centered.length;
  const numBins = Math.floor(n / 2) + 1;
  const power = new Float64Array(numBins);
  const twoPiOverN = (2 * Math.PI) / n;
  for (let k = 0; k < numBins; k++) {
    let re = 0;
    let im = 0;
    const freq = twoPiOverN * k;
    for (let t = 0; t < n; t++) {
      const angle = freq * t;
      re += centered[t] * Math.cos(angle);
      im -= centered[t] * Math.sin(angle);
    }
    power[k] = re * re + im * im;
  }
  return power;
}

function detectRepMetrics(
  sig: Float64Array,
  timesSec: Float64Array,
  invert: boolean = false,
): Float32Array {
  const T = sig.length;
  const raw = new Float64Array(T);
  for (let t = 0; t < T; t++) {
    raw[t] = invert ? -sig[t] : sig[t];
  }
  const s = smooth1D(raw, 5);
  const dur = Math.max(timesSec[T - 1] - timesSec[0], 1e-3);

  const sortedS = Float64Array.from(s).sort();
  const sMin = percentileLinear(sortedS, 5);
  const sMax = percentileLinear(sortedS, 95);
  const amp = Math.max(sMax - sMin, 1e-4);

  const threshHigh = sMin + 0.55 * amp;
  const threshLow = sMin + 0.30 * amp;
  const minSepFrames = Math.max(3, Math.round((0.7 * T) / Math.max(dur, 1.0)));

  const peaks: number[] = [];
  let inPeak = false;
  let curBestIdx = -1;
  let curBestVal = -1e9;

  for (let t = 1; t < T - 1; t++) {
    const val = s[t];
    if (!inPeak) {
      if (val >= threshHigh) {
        inPeak = true;
        curBestIdx = t;
        curBestVal = val;
      }
    } else {
      if (val > curBestVal) {
        curBestIdx = t;
        curBestVal = val;
      }
      if (val <= threshLow) {
        if (peaks.length === 0 || curBestIdx - peaks[peaks.length - 1] >= minSepFrames) {
          peaks.push(curBestIdx);
        }
        inPeak = false;
        curBestIdx = -1;
        curBestVal = -1e9;
      }
    }
  }
  if (inPeak && curBestIdx >= 0) {
    if (peaks.length === 0 || curBestIdx - peaks[peaks.length - 1] >= minSepFrames) {
      peaks.push(curBestIdx);
    }
  }

  const nReps = peaks.length;
  const repsPerMin = dur > 0.5 ? nReps / (dur / 60.0) : 0.0;

  let meanRepDur = dur;
  let stdRepDur = 0.0;
  let cvRepDur = nReps === 1 ? 0.0 : 1.0;

  if (nReps >= 2) {
    const intervals = new Float64Array(nReps - 1);
    let sumI = 0;
    for (let i = 0; i < nReps - 1; i++) {
      intervals[i] = timesSec[peaks[i + 1]] - timesSec[peaks[i]];
      sumI += intervals[i];
    }
    meanRepDur = sumI / intervals.length;
    let sqI = 0;
    for (let i = 0; i < intervals.length; i++) {
      const d = intervals[i] - meanRepDur;
      sqI += d * d;
    }
    stdRepDur = Math.sqrt(sqI / intervals.length);
    cvRepDur = stdRepDur / (meanRepDur + 1e-4);
  }

  let meanPeak = sMax;
  let minPeak = sMin;
  let stdPeak = 0.0;
  let fatigueDrop = 0.0;

  if (nReps >= 1) {
    const pv = new Float64Array(nReps);
    let sumP = 0;
    minPeak = Infinity;
    for (let i = 0; i < nReps; i++) {
      pv[i] = s[peaks[i]];
      sumP += pv[i];
      if (pv[i] < minPeak) minPeak = pv[i];
    }
    meanPeak = sumP / nReps;
    let sqP = 0;
    for (let i = 0; i < nReps; i++) {
      const d = pv[i] - meanPeak;
      sqP += d * d;
    }
    stdPeak = Math.sqrt(sqP / nReps);

    const midK = Math.max(1, Math.floor(nReps / 2));
    let firstSum = 0;
    for (let i = 0; i < midK; i++) firstSum += pv[i];
    let secondSum = 0;
    const secondCount = nReps - midK;
    if (secondCount > 0) {
      for (let i = midK; i < nReps; i++) secondSum += pv[i];
      fatigueDrop = secondSum / secondCount - firstSum / midK;
    } else {
      fatigueDrop = 0.0;
    }
  }

  let holdCnt = 0;
  let activeCnt = 0;
  let meanS = 0;
  for (let t = 0; t < T; t++) {
    if (s[t] >= sMin + 0.75 * amp) holdCnt++;
    if (s[t] >= sMin + 0.25 * amp) activeCnt++;
    meanS += s[t];
  }
  meanS /= T;
  const holdFrac = holdCnt / T;
  const activeFrac = activeCnt / T;

  const centered = new Float64Array(T);
  for (let t = 0; t < T; t++) centered[t] = s[t] - meanS;
  const power = realFftPowerSpectrum(centered);
  let peakPowerRatio = 0.0;
  if (power.length > 2) {
    let acEnergy = 1e-8;
    let maxP = 0;
    for (let k = 1; k < power.length; k++) {
      acEnergy += power[k];
      if (power[k] > maxP) maxP = power[k];
    }
    peakPowerRatio = maxP / acEnergy;
  }

  return Float32Array.from([
    nReps,
    repsPerMin,
    meanRepDur,
    stdRepDur,
    cvRepDur,
    meanPeak,
    minPeak,
    stdPeak,
    fatigueDrop,
    holdFrac,
    activeFrac,
    peakPowerRatio,
  ]);
}

/**
 * Extracts (T, 56) pure-2D biomechanical sequence channels from flat pose [T * 68] + timestampsMs [T].
 */
export function extractMobiPhysioV2FrameKinematics(
  poseFlat: Float32Array,
  T: number,
  timestampsMs: ArrayLike<number>,
): Float32Array {
  const F = 56;
  const out = new Float32Array(T * F);

  const torsoUx = new Float64Array(T);
  const torsoUy = new Float64Array(T);
  const torsoLenArr = new Float64Array(T);
  const perpUx = new Float64Array(T);
  const perpUy = new Float64Array(T);
  const perpUySamples: number[] = new Array(T);

  for (let t = 0; t < T; t++) {
    const base = t * 68;
    const midShX = 0.5 * (poseFlat[base + 5 * 4] + poseFlat[base + 6 * 4]);
    const midShY = 0.5 * (poseFlat[base + 5 * 4 + 1] + poseFlat[base + 6 * 4 + 1]);
    const midHipX = 0.5 * (poseFlat[base + 11 * 4] + poseFlat[base + 12 * 4]);
    const midHipY = 0.5 * (poseFlat[base + 11 * 4 + 1] + poseFlat[base + 12 * 4 + 1]);
    const tvx = midShX - midHipX;
    const tvy = midShY - midHipY;
    const tl = norm2(tvx, tvy) + EPS;
    torsoLenArr[t] = tl;
    torsoUx[t] = tvx / tl;
    torsoUy[t] = tvy / tl;
    perpUx[t] = -torsoUy[t];
    perpUy[t] = torsoUx[t];
    perpUySamples[t] = perpUy[t];
  }

  if (medianOf(perpUySamples) > 0) {
    for (let t = 0; t < T; t++) {
      perpUx[t] = -perpUx[t];
      perpUy[t] = -perpUy[t];
    }
  }

  for (let t = 0; t < T; t++) {
    const b = t * 68;
    const jx = (j: number) => poseFlat[b + j * 4];
    const jy = (j: number) => poseFlat[b + j * 4 + 1];

    const noseX = jx(0);
    const lEarX = jx(3), lEarY = jy(3);
    const rEarX = jx(4), rEarY = jy(4);
    const lShX = jx(5), lShY = jy(5);
    const rShX = jx(6), rShY = jy(6);
    const lElX = jx(7), lElY = jy(7);
    const rElX = jx(8), rElY = jy(8);
    const lWrX = jx(9), lWrY = jy(9);
    const rWrX = jx(10), rWrY = jy(10);
    const lHipX = jx(11), lHipY = jy(11);
    const rHipX = jx(12), rHipY = jy(12);
    const lKnX = jx(13), lKnY = jy(13);
    const rKnX = jx(14), rKnY = jy(14);
    const lAnX = jx(15), lAnY = jy(15);
    const rAnX = jx(16), rAnY = jy(16);

    const midShX = 0.5 * (lShX + rShX);
    const midShY = 0.5 * (lShY + rShY);
    const midHipX = 0.5 * (lHipX + rHipX);
    const midHipY = 0.5 * (lHipY + rHipY);
    const midEarX = 0.5 * (lEarX + rEarX);
    const midEarY = 0.5 * (lEarY + rEarY);
    const tl = torsoLenArr[t];

    const lShAbd = angle3Pts2D(lHipX, lHipY, lShX, lShY, lElX, lElY);
    const rShAbd = angle3Pts2D(rHipX, rHipY, rShX, rShY, rElX, rElY);
    const lArmElev = angle3Pts2D(lHipX, lHipY, lShX, lShY, lWrX, lWrY);
    const rArmElev = angle3Pts2D(rHipX, rHipY, rShX, rShY, rWrX, rWrY);
    const lElbow = angle3Pts2D(lShX, lShY, lElX, lElY, lWrX, lWrY);
    const rElbow = angle3Pts2D(rShX, rShY, rElX, rElY, rWrX, rWrY);

    const lWrRelX = (lWrX - lShX) / tl;
    const lWrRelY = (lWrY - lShY) / tl;
    const rWrRelX = (rWrX - rShX) / tl;
    const rWrRelY = (rWrY - rShY) / tl;
    const lWrRad = norm2(lWrRelX, lWrRelY);
    const rWrRad = norm2(rWrRelX, rWrRelY);

    const lForearmDx = Math.abs(lWrX - lElX) / tl;
    const rForearmDx = Math.abs(rWrX - rElX) / tl;
    const lForearmDy = (lElY - lWrY) / tl;
    const rForearmDy = (rElY - rWrY) / tl;
    const lElTuck = Math.abs(lElX - lShX) / tl;
    const rElTuck = Math.abs(rElX - rShX) / tl;

    const maxShAbd = Math.max(lShAbd, rShAbd);
    const minShAbd = Math.min(lShAbd, rShAbd);
    const maxArmElev = Math.max(lArmElev, rArmElev);
    const armAbdAsym = Math.abs(lShAbd - rShAbd);
    const elbowAsym = Math.abs(lElbow - rElbow);
    const maxForearmDx = Math.max(lForearmDx, rForearmDx);
    const maxWrYAboveSh = Math.max(-lWrRelY, -rWrRelY);
    const maxWrRad = Math.max(lWrRad, rWrRad);

    const lHipAng = angle3Pts2D(lShX, lShY, lHipX, lHipY, lKnX, lKnY);
    const rHipAng = angle3Pts2D(rShX, rShY, rHipX, rHipY, rKnX, rKnY);
    const lLegAng = angle3Pts2D(lShX, lShY, lHipX, lHipY, lAnX, lAnY);
    const rLegAng = angle3Pts2D(rShX, rShY, rHipX, rHipY, rAnX, rAnY);
    const lKneeAng = angle3Pts2D(lHipX, lHipY, lKnX, lKnY, lAnX, lAnY);
    const rKneeAng = angle3Pts2D(rHipX, rHipY, rKnX, rKnY, rAnX, rAnY);

    const minHipAng = Math.min(lHipAng, rHipAng);
    const maxHipAng = Math.max(lHipAng, rHipAng);
    const minKneeAng = Math.min(lKneeAng, rKneeAng);
    const maxKneeAng = Math.max(lKneeAng, rKneeAng);
    const hipAsym = Math.abs(lHipAng - rHipAng);
    const kneeAsym = Math.abs(lKneeAng - rKneeAng);

    const pux = perpUx[t];
    const puy = perpUy[t];
    const lKnLift = ((lKnX - midHipX) * pux + (lKnY - midHipY) * puy) / tl;
    const rKnLift = ((rKnX - midHipX) * pux + (rKnY - midHipY) * puy) / tl;
    const lAnLift = ((lAnX - midHipX) * pux + (lAnY - midHipY) * puy) / tl;
    const rAnLift = ((rAnX - midHipX) * pux + (rAnY - midHipY) * puy) / tl;
    const maxKnLift = Math.max(lKnLift, rKnLift);
    const minKnLift = Math.min(lKnLift, rKnLift);
    const maxAnLift = Math.max(lAnLift, rAnLift);
    const minAnLift = Math.min(lAnLift, rAnLift);

    const trunkVert = angleWithVertical2D(midHipX - midShX, midHipY - midShY);
    const trunkLatLean = Math.abs(torsoUx[t]);
    const shoulderTilt = Math.abs(lShY - rShY) / tl;
    const hipTilt = Math.abs(lHipY - rHipY) / tl;
    const neckCompress = norm2(midEarX - midShX, midEarY - midShY) / tl;
    const headOffsetX = Math.abs(noseX - midShX) / tl;
    let confSum = 0;
    for (let j = 0; j < 17; j++) confSum += poseFlat[b + j * 4 + 3];
    const meanConf = confSum / 17;
    const wrSpanX = Math.abs(lWrRelX - rWrRelX);

    const row = t * F;
    out[row + 0] = lShAbd;
    out[row + 1] = rShAbd;
    out[row + 2] = lArmElev;
    out[row + 3] = rArmElev;
    out[row + 4] = lElbow;
    out[row + 5] = rElbow;
    out[row + 6] = lWrRad;
    out[row + 7] = rWrRad;
    out[row + 8] = lForearmDx;
    out[row + 9] = rForearmDx;
    out[row + 10] = lForearmDy;
    out[row + 11] = rForearmDy;
    out[row + 12] = lElTuck;
    out[row + 13] = rElTuck;
    out[row + 14] = maxShAbd;
    out[row + 15] = minShAbd;
    out[row + 16] = maxArmElev;
    out[row + 17] = armAbdAsym;
    out[row + 18] = elbowAsym;
    out[row + 19] = maxForearmDx;
    out[row + 20] = maxWrYAboveSh;
    out[row + 21] = maxWrRad;
    out[row + 22] = lHipAng;
    out[row + 23] = rHipAng;
    out[row + 24] = lLegAng;
    out[row + 25] = rLegAng;
    out[row + 26] = lKneeAng;
    out[row + 27] = rKneeAng;
    out[row + 28] = minHipAng;
    out[row + 29] = maxHipAng;
    out[row + 30] = minKneeAng;
    out[row + 31] = maxKneeAng;
    out[row + 32] = hipAsym;
    out[row + 33] = kneeAsym;
    out[row + 34] = maxKnLift;
    out[row + 35] = minKnLift;
    out[row + 36] = maxAnLift;
    out[row + 37] = minAnLift;
    out[row + 38] = trunkVert;
    out[row + 39] = trunkLatLean;
    out[row + 40] = shoulderTilt;
    out[row + 41] = hipTilt;
    out[row + 42] = neckCompress;
    out[row + 43] = headOffsetX;
    out[row + 44] = meanConf;
    out[row + 45] = wrSpanX;
  }

  // Real-time velocities on 10 key channels (46..55)
  const timesSec = new Float64Array(T);
  for (let t = 0; t < T; t++) timesSec[t] = (timestampsMs[t] ?? t * 33.333) / 1000.0;
  const posDts: number[] = [];
  for (let t = 1; t < T; t++) {
    const d = timesSec[t] - timesSec[t - 1];
    if (d > 1e-4) posDts.push(d);
  }
  const medDt = posDts.length > 0 ? medianOf(posDts) : 1.0 / 30.0;
  const velIdx = [14, 16, 4, 5, 19, 20, 28, 30, 34, 38];

  for (let t = 1; t < T; t++) {
    const rawDt = timesSec[t] - timesSec[t - 1];
    const dtSafe = rawDt > 1e-4 ? rawDt : medDt;
    const cur = t * F;
    const prev = (t - 1) * F;
    for (let k = 0; k < velIdx.length; k++) {
      const ch = velIdx[k];
      out[cur + 46 + k] = clamp((out[cur + ch] - out[prev + ch]) / dtSafe, -20.0, 20.0);
    }
  }

  return out;
}

function circumductionTrajectoryFeatures(poseFlat: Float32Array, T: number): Float32Array {
  const tlSamples: number[] = new Array(T);
  for (let t = 0; t < T; t++) {
    const b = t * 68;
    const midShX = 0.5 * (poseFlat[b + 5 * 4] + poseFlat[b + 6 * 4]);
    const midShY = 0.5 * (poseFlat[b + 5 * 4 + 1] + poseFlat[b + 6 * 4 + 1]);
    const midHipX = 0.5 * (poseFlat[b + 11 * 4] + poseFlat[b + 12 * 4]);
    const midHipY = 0.5 * (poseFlat[b + 11 * 4 + 1] + poseFlat[b + 12 * 4 + 1]);
    tlSamples[t] = norm2(midShX - midHipX, midShY - midHipY);
  }
  const tlen = medianOf(tlSamples) + EPS;

  const sideStats: Array<[number, number, number, number]> = [];
  for (const [shI, wrI] of [
    [5, 9],
    [6, 10],
  ]) {
    const rx = new Float64Array(T);
    const ry = new Float64Array(T);
    let mx = 0;
    let my = 0;
    for (let t = 0; t < T; t++) {
      const b = t * 68;
      rx[t] = (poseFlat[b + wrI * 4] - poseFlat[b + shI * 4]) / tlen;
      ry[t] = (poseFlat[b + wrI * 4 + 1] - poseFlat[b + shI * 4 + 1]) / tlen;
      mx += rx[t];
      my += ry[t];
    }
    mx /= T;
    my /= T;

    const r = new Float64Array(T);
    const ang = new Float64Array(T);
    let rSum = 0;
    let pathLen = 0;
    for (let t = 0; t < T; t++) {
      const dx = rx[t] - mx;
      const dy = ry[t] - my;
      r[t] = norm2(dx, dy);
      rSum += r[t];
      ang[t] = Math.atan2(dy, dx);
      if (t > 0) {
        pathLen += norm2(rx[t] - rx[t - 1], ry[t] - ry[t - 1]);
      }
    }
    const rMean = rSum / T;
    let rSq = 0;
    for (let t = 0; t < T; t++) {
      const d = r[t] - rMean;
      rSq += d * d;
    }
    const rCv = Math.sqrt(rSq / T) / (rMean + 1e-4);

    // Unwrap angles
    let unwrappedEnd = ang[0];
    let prevA = ang[0];
    for (let t = 1; t < T; t++) {
      let diff = ang[t] - prevA;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      unwrappedEnd += diff;
      prevA = ang[t];
    }
    const sweptTurns = Math.abs(unwrappedEnd - ang[0]) / (2 * Math.PI);
    sideStats.push([rMean, rCv, pathLen, sweptTurns]);
  }

  const [active, passive] =
    sideStats[0][2] >= sideStats[1][2]
      ? [sideStats[0], sideStats[1]]
      : [sideStats[1], sideStats[0]];

  return Float32Array.from([...active, ...passive]);
}

/**
 * Extracts the exact 486-dim MobiPhysio v2 tabular EAAQ feature vector from flat normalized pose [T * 68].
 */
export function extractMobiPhysioV2TabularFeatures(
  poseFlat: Float32Array,
  T: number,
  timestampsMs: ArrayLike<number>,
  exerciseKey: MobiPhysioExerciseKey,
  validRatio: number = 1.0,
): Float32Array {
  const F = 56;
  const seq = extractMobiPhysioV2FrameKinematics(poseFlat, T, timestampsMs);

  const timesSec = new Float64Array(T);
  for (let t = 0; t < T; t++) {
    timesSec[t] = (timestampsMs[t] ?? t * 33.333) / 1000.0;
  }
  const dur = Math.max(timesSec[T - 1] - timesSec[0], 1e-3);

  const out = new Float32Array(486);
  let ptr = 0;

  // 1) Distribution stats (56 x 7 = 392): min, q10, q50, mean, q90, max, std
  const mins = new Float32Array(F);
  const q10s = new Float32Array(F);
  const q50s = new Float32Array(F);
  const means = new Float32Array(F);
  const q90s = new Float32Array(F);
  const maxs = new Float32Array(F);
  const stds = new Float32Array(F);

  const col = new Float64Array(T);
  for (let c = 0; c < F; c++) {
    let sum = 0;
    let mn = Infinity;
    let mx = -Infinity;
    for (let t = 0; t < T; t++) {
      const v = seq[t * F + c];
      col[t] = v;
      sum += v;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    const mean = sum / T;
    let sq = 0;
    for (let t = 0; t < T; t++) {
      const d = col[t] - mean;
      sq += d * d;
    }
    col.sort();
    mins[c] = mn;
    q10s[c] = percentileLinear(col, 10);
    q50s[c] = percentileLinear(col, 50);
    means[c] = mean;
    q90s[c] = percentileLinear(col, 90);
    maxs[c] = mx;
    stds[c] = Math.sqrt(sq / T);
  }
  for (const block of [mins, q10s, q50s, means, q90s, maxs, stds]) {
    out.set(block, ptr);
    ptr += F;
  }

  // 2) Baseline-removed delta stats on 16 core channels (16 x 3 = 48)
  const core16 = [14, 15, 16, 4, 5, 12, 13, 19, 20, 28, 29, 30, 34, 36, 38, 40];
  const baseCount = Math.min(5, T);
  const dRom = new Float32Array(16);
  const dAbsMean = new Float32Array(16);
  const dStd = new Float32Array(16);

  for (let i = 0; i < 16; i++) {
    const ch = core16[i];
    let baseVal = 0;
    for (let t = 0; t < baseCount; t++) baseVal += seq[t * F + ch];
    baseVal /= baseCount;

    let absSum = 0;
    let meanD = 0;
    for (let t = 0; t < T; t++) {
      const dv = seq[t * F + ch] - baseVal;
      col[t] = dv;
      absSum += Math.abs(dv);
      meanD += dv;
    }
    meanD /= T;
    let sq = 0;
    for (let t = 0; t < T; t++) {
      const dd = col[t] - meanD;
      sq += dd * dd;
    }
    col.sort();
    dRom[i] = percentileLinear(col, 95) - percentileLinear(col, 5);
    dAbsMean[i] = absSum / T;
    dStd[i] = Math.sqrt(sq / T);
  }
  out.set(dRom, ptr); ptr += 16;
  out.set(dAbsMean, ptr); ptr += 16;
  out.set(dStd, ptr); ptr += 16;

  // 3) Exercise-specific primary & secondary repetition/tempo features (12 + 12 = 24)
  const getCh = (ch: number) => {
    const s = new Float64Array(T);
    for (let t = 0; t < T; t++) s[t] = seq[t * F + ch];
    return s;
  };

  let repPrimary: Float32Array;
  let repSecondary: Float32Array;
  if (exerciseKey === 'Shoulder_Abduction') {
    repPrimary = detectRepMetrics(getCh(14), timesSec, false);
    repSecondary = detectRepMetrics(getCh(20), timesSec, false);
  } else if (exerciseKey === 'Shoulder_External_Rotation') {
    repPrimary = detectRepMetrics(getCh(19), timesSec, false);
    repSecondary = detectRepMetrics(getCh(14), timesSec, false);
  } else if (exerciseKey === 'Shoulder_Circumduction') {
    repPrimary = detectRepMetrics(getCh(20), timesSec, false);
    repSecondary = detectRepMetrics(getCh(14), timesSec, false);
  } else if (exerciseKey === 'Hip_Flexion') {
    repPrimary = detectRepMetrics(getCh(36), timesSec, false);
    repSecondary = detectRepMetrics(getCh(28), timesSec, true);
  } else {
    repPrimary = detectRepMetrics(getCh(34), timesSec, false);
    repSecondary = detectRepMetrics(getCh(30), timesSec, true);
  }
  out.set(repPrimary, ptr); ptr += 12;
  out.set(repSecondary, ptr); ptr += 12;

  // 4) Smoothness / jerk & speed summary (8)
  const speedMag = new Float64Array(T);
  let speedSum = 0;
  let activeMotionCnt = 0;
  for (let t = 0; t < T; t++) {
    let sq = 0;
    const base = t * F + 46;
    for (let k = 0; k < 10; k++) {
      const v = seq[base + k];
      sq += v * v;
    }
    const sm = Math.sqrt(sq);
    speedMag[t] = sm;
    speedSum += sm;
    if (sm > 0.25) activeMotionCnt++;
  }
  const speedMean = speedSum / T;
  let speedSq = 0;
  for (let t = 0; t < T; t++) {
    const d = speedMag[t] - speedMean;
    speedSq += d * d;
  }
  const speedSorted = Float64Array.from(speedMag).sort();

  const posDts: number[] = [];
  for (let t = 1; t < T; t++) {
    const d = timesSec[t] - timesSec[t - 1];
    if (d > 1e-4) posDts.push(d);
  }
  const medDt = posDts.length > 0 ? medianOf(posDts) : 1.0 / 30.0;
  const dtSafe = new Float64Array(Math.max(1, T - 1));
  const acc = new Float64Array(Math.max(1, T - 1));
  const absAcc = new Float64Array(Math.max(1, T - 1));
  let absAccSum = 0;
  for (let t = 1; t < T; t++) {
    const rawDt = timesSec[t] - timesSec[t - 1];
    const dt = rawDt > 1e-4 ? rawDt : medDt;
    dtSafe[t - 1] = dt;
    const a = (speedMag[t] - speedMag[t - 1]) / dt;
    acc[t - 1] = a;
    absAcc[t - 1] = Math.abs(a);
    absAccSum += absAcc[t - 1];
  }
  absAcc.sort();

  const jerkLen = Math.max(1, acc.length - 1);
  let absJerkSum = 0;
  let sqJerkSum = 0;
  if (acc.length > 1) {
    for (let i = 0; i < acc.length - 1; i++) {
      const jv = (acc[i + 1] - acc[i]) / dtSafe[i + 1];
      absJerkSum += Math.abs(jv);
      sqJerkSum += jv * jv;
    }
  }

  out.set(
    Float32Array.from([
      speedMean,
      percentileLinear(speedSorted, 90),
      Math.sqrt(speedSq / T),
      absAccSum / acc.length,
      percentileLinear(absAcc, 90),
      absJerkSum / jerkLen,
      Math.log1p(sqJerkSum / jerkLen),
      activeMotionCnt / T,
    ]),
    ptr,
  );
  ptr += 8;

  // 5) Wrist circularity / orbit geometry (8)
  out.set(circumductionTrajectoryFeatures(poseFlat, T), ptr);
  ptr += 8;

  // 6) Temporal & capture quality context (6)
  let confSum = 0;
  let confMin = Infinity;
  const totalJoints = T * 17;
  for (let t = 0; t < T; t++) {
    const b = t * 68;
    for (let j = 0; j < 17; j++) {
      const c = poseFlat[b + j * 4 + 3];
      confSum += c;
      if (c < confMin) confMin = c;
    }
  }
  const confMean = confSum / totalJoints;
  let confSq = 0;
  for (let t = 0; t < T; t++) {
    const b = t * 68;
    for (let j = 0; j < 17; j++) {
      const d = poseFlat[b + j * 4 + 3] - confMean;
      confSq += d * d;
    }
  }
  out.set(
    Float32Array.from([
      dur,
      Math.log1p(dur),
      validRatio,
      confMean,
      confMin,
      Math.sqrt(confSq / totalJoints),
    ]),
    ptr,
  );

  for (let i = 0; i < out.length; i++) {
    if (!Number.isFinite(out[i])) out[i] = 0;
  }
  return out;
}

/**
 * Applies domain subsetting + optional duration-free Phase-2 Expert Manifold projection
 * (exact bit-for-bit match to `apply_expert_manifold_np` in Python).
 */
export function buildDomainAndManifoldVector(
  raw486: Float32Array,
  domainIndices: number[],
  manifold: ExpertManifoldParams | null | undefined,
): Float64Array {
  const domLen = domainIndices.length;
  const extraLen = manifold ? 4 : 0;
  const out = new Float64Array(domLen + extraLen);

  for (let i = 0; i < domLen; i++) {
    out[i] = raw486[domainIndices[i]] ?? 0;
  }

  if (!manifold) {
    return out;
  }

  const nPost = manifold.n_posture_dims;
  const Z = new Float64Array(nPost);
  for (let i = 0; i < nPost; i++) {
    const sc = manifold.robust_scale[i] || 1;
    Z[i] = clamp((out[i] - manifold.robust_center[i]) / sc, -10.0, 10.0);
  }

  const nComp = manifold.pca_components.length;
  const P = new Float64Array(nComp);
  for (let k = 0; k < nComp; k++) {
    const comp = manifold.pca_components[k];
    let dot = 0;
    for (let i = 0; i < nPost; i++) {
      dot += (Z[i] - manifold.pca_mean[i]) * comp[i];
    }
    P[k] = dot;
  }

  // PCA reconstruction error
  let reconSqSum = 0;
  for (let i = 0; i < nPost; i++) {
    let rec = manifold.pca_mean[i];
    for (let k = 0; k < nComp; k++) {
      rec += P[k] * manifold.pca_components[k][i];
    }
    const diff = Z[i] - rec;
    reconSqSum += diff * diff;
  }
  const reconErr = reconSqSum / nPost;

  // Distance to expert centroid
  let cSq = 0;
  for (let k = 0; k < nComp; k++) {
    const d = P[k] - manifold.expert_centroid[k];
    cSq += d * d;
  }
  const distCentroid = Math.sqrt(cSq);

  // kNN distances (k=5, k=15) in PCA space
  const Pe = manifold.expert_pca_points;
  const dists = new Float64Array(Pe.length);
  for (let e = 0; e < Pe.length; e++) {
    const row = Pe[e];
    let s = 0;
    for (let k = 0; k < nComp; k++) {
      const d = P[k] - row[k];
      s += d * d;
    }
    dists[e] = Math.sqrt(s);
  }
  dists.sort();

  const k5 = Math.min(5, dists.length);
  let sum5 = 0;
  for (let i = 0; i < k5; i++) sum5 += dists[i];
  const k15 = Math.min(15, dists.length);
  let sum15 = 0;
  for (let i = 0; i < k15; i++) sum15 += dists[i];

  out[domLen] = reconErr;
  out[domLen + 1] = distCentroid;
  out[domLen + 2] = sum5 / k5;
  out[domLen + 3] = sum15 / k15;
  return out;
}

/**
 * Converts a live sequence of RehabIQ image-normalized NormalizedPoseFrames into
 * hip-centered, sequence-median-torso-scaled MobiPhysio normalized_v3 coordinates
 * (resampled uniformly to 144 frames if longer than 144 frames, preserving exact timestamps).
 */
export function packLiveFramesForMobiPhysioV2(frames: NormalizedPoseFrame[]): {
  poseFlat: Float32Array;
  T: number;
  timestampsMs: Float64Array;
  validRatio: number;
} {
  const nRaw = frames.length;
  if (nRaw === 0) {
    return {
      poseFlat: new Float32Array(0),
      T: 0,
      timestampsMs: new Float64Array(0),
      validRatio: 0,
    };
  }

  // Uniformly downsample to 144 frames when session buffer > 144 frames (matching full-set training!)
  const targetT = Math.min(144, nRaw);
  const sampled: NormalizedPoseFrame[] = new Array(targetT);
  if (targetT === nRaw) {
    for (let i = 0; i < targetT; i++) sampled[i] = frames[i];
  } else {
    for (let i = 0; i < targetT; i++) {
      const srcIdx = Math.round((i * (nRaw - 1)) / (targetT - 1));
      sampled[i] = frames[srcIdx];
    }
  }

  const torsoLengths: number[] = [];
  let validFramesCount = 0;
  for (let t = 0; t < targetT; t++) {
    const j = sampled[t].joints;
    const lh = j.left_hip;
    const rh = j.right_hip;
    const ls = j.left_shoulder;
    const rs = j.right_shoulder;
    if (lh && rh && ls && rs && !lh.isMissing && !rh.isMissing && !ls.isMissing && !rs.isMissing) {
      validFramesCount++;
      const midHipX = 0.5 * (lh.x + rh.x);
      const midHipY = 0.5 * (lh.y + rh.y);
      const midShX = 0.5 * (ls.x + rs.x);
      const midShY = 0.5 * (ls.y + rs.y);
      const tl = norm2(midShX - midHipX, midShY - midHipY);
      if (tl > 1e-4) torsoLengths.push(tl);
    }
  }

  const medTorso = torsoLengths.length > 0 ? medianOf(torsoLengths) : 0.25;
  const safeScale = Math.max(medTorso, 1e-4);

  const poseFlat = new Float32Array(targetT * 68);
  const timestampsMs = new Float64Array(targetT);
  const t0 = sampled[0].timestampMs;

  for (let t = 0; t < targetT; t++) {
    const f = sampled[t];
    timestampsMs[t] = Math.max(0, f.timestampMs - t0);
    const lh = f.joints.left_hip;
    const rh = f.joints.right_hip;
    const midHipX = lh && rh ? 0.5 * (lh.x + rh.x) : 0.5;
    const midHipY = lh && rh ? 0.5 * (lh.y + rh.y) : 0.5;

    const row = t * 68;
    for (let k = 0; k < MOBIPHYSIO_17_JOINT_ORDER.length; k++) {
      const pt = f.joints[MOBIPHYSIO_17_JOINT_ORDER[k]];
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
        poseFlat[row + k * 4] = (pt.x - midHipX) / safeScale;
        poseFlat[row + k * 4 + 1] = (pt.y - midHipY) / safeScale;
        poseFlat[row + k * 4 + 2] = 0; // Pure 2D model: zero Z-depth dependency!
        poseFlat[row + k * 4 + 3] = Number.isFinite(pt.confidence) ? pt.confidence : 0;
      }
    }
  }

  return {
    poseFlat,
    T: targetT,
    timestampsMs,
    validRatio: validFramesCount / Math.max(1, targetT),
  };
}
