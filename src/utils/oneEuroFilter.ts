import { COMMON_17_JOINTS } from '../constants/pose';
import { Joint17Name, Joint17Point } from '../types';

export interface OneEuroConfig {
  minCutoff: number; // fc_min: lower value removes more jitter when stationary (Hz)
  beta: number; // beta: higher value reduces lag during high-velocity movements
  dCutoff: number; // fc_d: cutoff for derivative (velocity) filter (Hz)
}

export const DEFAULT_ONE_EURO_CONFIG: OneEuroConfig = {
  minCutoff: 1.0, // 1 Hz cutoff at zero velocity = rock-solid stabilization
  beta: 0.05, // Adaptive velocity gain = smooth transition to higher cutoff during fast motion
  dCutoff: 1.0,
};

function alphaFromCutoff(cutoffHz: number, dtSec: number): number {
  const tau = 1.0 / (2.0 * Math.PI * cutoffHz);
  return 1.0 / (1.0 + tau / dtSec);
}

/**
 * 1D Adaptive One Euro Filter (Casiez et al., CHI 2012).
 * Dynamically adjusts cutoff frequency based on movement speed:
 * - Low speed: low cutoff -> heavy filtering, elimination of jitter.
 * - High speed: high cutoff -> low filtering, elimination of lag.
 */
export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;

  private xPrev: number | null = null;
  private dxPrev: number = 0;
  private tPrev: number | null = null;

  constructor(config: Partial<OneEuroConfig> = {}) {
    this.minCutoff = config.minCutoff ?? DEFAULT_ONE_EURO_CONFIG.minCutoff;
    this.beta = config.beta ?? DEFAULT_ONE_EURO_CONFIG.beta;
    this.dCutoff = config.dCutoff ?? DEFAULT_ONE_EURO_CONFIG.dCutoff;
  }

  public filter(x: number, timestampMs: number): number {
    if (this.tPrev === null || this.xPrev === null || (timestampMs - this.tPrev) > 300) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = timestampMs;
      return x;
    }

    const dt = Math.max(0.001, (timestampMs - this.tPrev) / 1000.0);
    this.tPrev = timestampMs;

    // Estimate raw derivative (velocity)
    const dx = (x - this.xPrev) / dt;

    // Filter derivative using fixed dCutoff
    const alphaD = alphaFromCutoff(this.dCutoff, dt);
    const dxHat = alphaD * dx + (1.0 - alphaD) * this.dxPrev;
    this.dxPrev = dxHat;

    // Compute adaptive cutoff frequency based on velocity magnitude
    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);

    // Filter position using adaptive cutoff
    const alpha = alphaFromCutoff(cutoff, dt);
    const xHat = alpha * x + (1.0 - alpha) * this.xPrev;
    this.xPrev = xHat;

    return xHat;
  }

  public reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }
}

/**
 * 2D One Euro Filter for smoothing (x, y) coordinates.
 */
export class Point2DOneEuroFilter {
  private filterX: OneEuroFilter;
  private filterY: OneEuroFilter;

  constructor(config: Partial<OneEuroConfig> = {}) {
    this.filterX = new OneEuroFilter(config);
    this.filterY = new OneEuroFilter(config);
  }

  public filter(x: number, y: number, timestampMs: number): { x: number; y: number } {
    return {
      x: this.filterX.filter(x, timestampMs),
      y: this.filterY.filter(y, timestampMs),
    };
  }

  public reset(): void {
    this.filterX.reset();
    this.filterY.reset();
  }
}

export interface FilteredJointOutput {
  x: number;
  y: number;
  confidence: number;
  isMissing: boolean;
  isInterpolated: boolean;
}

/**
 * Full 17-Joint Skeleton Adaptive One Euro Filter.
 * Smooths all 17 anatomical joints independently with confidence-weighted retention.
 */
export class SkeletonOneEuroFilter {
  public enabled: boolean = true;
  private jointFilters: Record<Joint17Name, Point2DOneEuroFilter>;
  private lastKnownJoints: Partial<Record<Joint17Name, { x: number; y: number; confidence: number }>>;
  private missingFrameCounts: Record<Joint17Name, number>;
  private maxDropoutFrames: number;

  constructor(config: Partial<OneEuroConfig> = {}, maxDropoutFrames: number = 4) {
    this.maxDropoutFrames = maxDropoutFrames;
    this.jointFilters = {} as Record<Joint17Name, Point2DOneEuroFilter>;
    this.lastKnownJoints = {};
    this.missingFrameCounts = {} as Record<Joint17Name, number>;

    for (const jointName of COMMON_17_JOINTS) {
      this.jointFilters[jointName] = new Point2DOneEuroFilter(config);
      this.missingFrameCounts[jointName] = 0;
    }
  }

  public filterSkeleton(
    joints: Record<Joint17Name, Joint17Point>,
    timestampMs: number,
  ): Record<Joint17Name, FilteredJointOutput> {
    const result = {} as Record<Joint17Name, FilteredJointOutput>;

    if (!this.enabled) {
      for (const jointName of COMMON_17_JOINTS) {
        const raw = joints[jointName];
        result[jointName] = {
          x: raw ? raw.x : 0.5,
          y: raw ? raw.y : 0.5,
          confidence: raw ? raw.confidence : 0,
          isMissing: raw ? raw.isMissing : true,
          isInterpolated: raw ? (raw.isInterpolated ?? false) : false,
        };
      }
      return result;
    }

    for (const jointName of COMMON_17_JOINTS) {
      const raw = joints[jointName];
      const filter = this.jointFilters[jointName];

      const isReliable = raw && !raw.isMissing && raw.confidence >= 0.15;

      if (isReliable) {
        // Active observation: feed into One Euro filter
        this.missingFrameCounts[jointName] = 0;
        const smoothed = filter.filter(raw.x, raw.y, timestampMs);
        this.lastKnownJoints[jointName] = {
          x: smoothed.x,
          y: smoothed.y,
          confidence: raw.confidence,
        };

        result[jointName] = {
          x: smoothed.x,
          y: smoothed.y,
          confidence: raw.confidence,
          isMissing: false,
          isInterpolated: raw.isInterpolated ?? false,
        };
      } else {
        // Detection dropout
        this.missingFrameCounts[jointName] = (this.missingFrameCounts[jointName] || 0) + 1;
        const lostFrames = this.missingFrameCounts[jointName];
        const lastKnown = this.lastKnownJoints[jointName];

        if (lostFrames <= this.maxDropoutFrames && lastKnown) {
          // Bounded retention: retain last position with decaying confidence
          const decayedConfidence = lastKnown.confidence * Math.pow(0.85, lostFrames);
          result[jointName] = {
            x: lastKnown.x,
            y: lastKnown.y,
            confidence: decayedConfidence,
            isMissing: false,
            isInterpolated: true,
          };
        } else {
          // Beyond dropout limit: mark missing and reset filter
          filter.reset();
          delete this.lastKnownJoints[jointName];
          result[jointName] = {
            x: lastKnown?.x ?? 0.5,
            y: lastKnown?.y ?? 0.5,
            confidence: 0,
            isMissing: true,
            isInterpolated: false,
          };
        }
      }
    }

    return result;
  }

  public reset(): void {
    for (const jointName of COMMON_17_JOINTS) {
      this.jointFilters[jointName].reset();
      this.missingFrameCounts[jointName] = 0;
    }
    this.lastKnownJoints = {};
  }
}
