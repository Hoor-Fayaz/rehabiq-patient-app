import { Joint17Name, NormalizedPoseFrame } from '../../types';
import {
  getMobiPhysioExerciseByAppId,
  MOBIPHYSIO_17_JOINT_ORDER,
  MOBIPHYSIO_QUALITY_MODEL_CONFIG,
} from './mobiphysioModelConfig';

export type PoseCoordinateSpace = 'image_normalized' | 'mobiphysio_normalized_v3';

export interface PoseBufferPushResult {
  accepted: boolean;
  bufferedFrames: number;
  requiredFrames: number;
  isReady: boolean;
  didReset: boolean;
  resetReason?:
    | 'exercise_changed'
    | 'person_changed'
    | 'frame_gap_exceeded'
    | 'consecutive_invalid_exceeded'
    | 'unsupported_exercise';
  rejectionReason?:
    | 'unsupported_exercise'
    | 'missing_landmarks'
    | 'non_finite_landmark'
    | 'invalid_confidence'
    | 'invalid_frame';
  missingJoints?: Joint17Name[];
}

export interface PoseSequenceBufferOptions {
  /** Number of consecutive valid frames required by the ONNX model (default: 144). */
  sequenceLength?: number;
  /** Maximum allowed time gap between buffered frames before resetting stale history (ms). */
  maxFrameGapMs?: number;
  /** Consecutive invalid/missing frames tolerated before clearing stale history. */
  maxConsecutiveInvalidFrames?: number;
  /** Minimum torso length in image-normalized units required to avoid division instability. */
  minTorsoScale?: number;
  /**
   * Coordinate space of pushed NormalizedPoseFrame objects:
   * - 'image_normalized': standard RehabIQ app frames (x,y in [0,1]); converted via mid-hip centering
   *   and sequence median torso scaling (MobiPhysio normalized_v3) without feature-wise Z-score.
   * - 'mobiphysio_normalized_v3': already in MobiPhysio body-normalized coordinates; packed directly
   *   with zero extra coordinate transformation.
   */
  coordinateSpace?: PoseCoordinateSpace;
}

export interface BuiltPoseTensor {
  data: Float32Array;
  dims: [1, 144, 17, 4];
  appExerciseId: number;
  onnxExerciseId: 0 | 1 | 2 | 3 | 4;
  personId: string;
  coordinateSpace: PoseCoordinateSpace;
  /** Indicates whether input frames carried non-zero 3D Z depth (MobiPhysio NPZ includes 3D Z). */
  hasNonZeroDepthZ: boolean;
  /** Sequence median torso length used when normalizing image-space coordinates (1.0 if pre-normalized). */
  appliedTorsoScale: number;
}

const LEFT_HIP_INDEX = 11;
const RIGHT_HIP_INDEX = 12;
const LEFT_SHOULDER_INDEX = 5;
const RIGHT_SHOULDER_INDEX = 6;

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

const CORE_TORSO_ANCHOR_JOINTS: readonly Joint17Name[] = [
  'left_shoulder',
  'right_shoulder',
  'left_hip',
  'right_hip',
];

function isSideViewSupineExercise(appExerciseId?: number): boolean {
  return appExerciseId === 5 || appExerciseId === 10;
}

/**
 * Validates a single NormalizedPoseFrame for ONNX sequence buffering.
 * Explicitly rejects missing landmarks and non-finite coordinates without fabricating values.
 * For side-view supine exercises (Hip Flexion #5, Lumbar Flexion #10), allows far-side
 * peripheral joints with low visibility (> 0) and finite coordinates, matching the MobiPhysio
 * training NPZ distribution (where occluded far-side arms carry low confidence 0.03-0.30),
 * while strictly requiring core torso anchors and at least one visible sagittal leg chain.
 */
export function validatePoseFrameForOnnx(
  frame: NormalizedPoseFrame | null | undefined,
  appExerciseId?: number,
): {
  valid: boolean;
  reason?:
    | 'invalid_frame'
    | 'missing_landmarks'
    | 'non_finite_landmark'
    | 'invalid_confidence';
  missingJoints: Joint17Name[];
} {
  if (!frame || !frame.joints || typeof frame.timestampMs !== 'number' || !Number.isFinite(frame.timestampMs)) {
    return { valid: false, reason: 'invalid_frame', missingJoints: [] };
  }

  const allowSideOccludedPeripherals = isSideViewSupineExercise(appExerciseId);
  const missingJoints: Joint17Name[] = [];

  for (let i = 0; i < MOBIPHYSIO_17_JOINT_ORDER.length; i++) {
    const jointName = MOBIPHYSIO_17_JOINT_ORDER[i];
    const joint = frame.joints[jointName];
    const maskedMissing = Array.isArray(frame.missingMask) && frame.missingMask[i] === true;

    if (!joint) {
      missingJoints.push(jointName);
      continue;
    }

    const zVal = joint.z === undefined ? 0 : joint.z;
    if (
      !Number.isFinite(joint.x) ||
      !Number.isFinite(joint.y) ||
      !Number.isFinite(zVal) ||
      !Number.isFinite(joint.confidence)
    ) {
      return { valid: false, reason: 'non_finite_landmark', missingJoints: [jointName] };
    }

    if (joint.confidence < 0 || joint.confidence > 1) {
      return { valid: false, reason: 'invalid_confidence', missingJoints: [jointName] };
    }

    const isJointMarkedMissing = joint.isMissing || maskedMissing;
    if (isJointMarkedMissing) {
      const isCoreAnchor = CORE_TORSO_ANCHOR_JOINTS.includes(jointName);
      const hasUsableLowConfObservation =
        allowSideOccludedPeripherals && !isCoreAnchor && joint.confidence > 0;
      if (!hasUsableLowConfObservation) {
        missingJoints.push(jointName);
      }
    }
  }

  if (allowSideOccludedPeripherals && missingJoints.length === 0) {
    const leftLegOk =
      !frame.joints.left_knee.isMissing && !frame.joints.left_ankle.isMissing;
    const rightLegOk =
      !frame.joints.right_knee.isMissing && !frame.joints.right_ankle.isMissing;
    if (!leftLegOk && !rightLegOk) {
      return {
        valid: false,
        reason: 'missing_landmarks',
        missingJoints: ['left_knee', 'left_ankle', 'right_knee', 'right_ankle'],
      };
    }
  }

  if (missingJoints.length > 0) {
    return { valid: false, reason: 'missing_landmarks', missingJoints };
  }

  return { valid: true, missingJoints: [] };
}

/**
 * Packs 144 pre-normalized MobiPhysio frames (already in normalized_v3 coordinate space)
 * into a Float32Array of shape [1, 144, 17, 4] without any extra normalization or alteration.
 */
export function packPreNormalizedSequenceToTensor(
  frames: number[][][] | Float32Array,
): { data: Float32Array; dims: [1, 144, 17, 4] } {
  const { SEQUENCE_LENGTH, NUM_JOINTS, CHANNELS_PER_JOINT, TOTAL_POSE_ELEMENTS } =
    MOBIPHYSIO_QUALITY_MODEL_CONFIG;

  if (frames instanceof Float32Array) {
    if (frames.length !== TOTAL_POSE_ELEMENTS) {
      throw new Error(
        `Expected Float32Array of length ${TOTAL_POSE_ELEMENTS} ([1, 144, 17, 4]), received ${frames.length}.`,
      );
    }
    for (let i = 0; i < frames.length; i++) {
      if (!Number.isFinite(frames[i])) {
        throw new Error(`Non-finite value detected in pose tensor at flat index ${i}.`);
      }
    }
    return {
      data: new Float32Array(frames),
      dims: [1, 144, 17, 4],
    };
  }

  if (!Array.isArray(frames) || frames.length !== SEQUENCE_LENGTH) {
    throw new Error(
      `Expected ${SEQUENCE_LENGTH} frames for pose_sequence, received ${Array.isArray(frames) ? frames.length : typeof frames}.`,
    );
  }

  const out = new Float32Array(TOTAL_POSE_ELEMENTS);
  let offset = 0;
  for (let t = 0; t < SEQUENCE_LENGTH; t++) {
    const frame = frames[t];
    if (!Array.isArray(frame) || frame.length !== NUM_JOINTS) {
      throw new Error(`Frame ${t} must contain exactly ${NUM_JOINTS} joints.`);
    }
    for (let j = 0; j < NUM_JOINTS; j++) {
      const joint = frame[j];
      if (!Array.isArray(joint) || joint.length !== CHANNELS_PER_JOINT) {
        throw new Error(`Frame ${t}, joint ${j} must contain exactly ${CHANNELS_PER_JOINT} channels [x, y, z, confidence].`);
      }
      for (let c = 0; c < CHANNELS_PER_JOINT; c++) {
        const val = joint[c];
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          throw new Error(`Non-finite coordinate at frame ${t}, joint ${j}, channel ${c}.`);
        }
        out[offset++] = val;
      }
    }
  }

  return { data: out, dims: [1, 144, 17, 4] };
}

/**
 * Converts a 144-frame sequence of validated NormalizedPoseFrames into the exact
 * [1, 144, 17, 4] float32 tensor layout expected by rehabiq_mobiphysio_quality_v1.onnx.
 *
 * When coordinateSpace === 'image_normalized':
 * - Translates each frame so mid-hip = (left_hip + right_hip) / 2 = (0, 0, 0)
 * - Divides (x, y) by the sequence median 2D torso length ||mid_shoulder_xy - mid_hip_xy||
 * - Centers z relative to mid-hip z WITHOUT dividing by torso length (matching MobiPhysio normalized_v3)
 * - Preserves joint confidence values completely unchanged
 * - Does NOT apply feature-wise Z-score normalization
 */
export function buildPoseSequenceTensorFromFrames(
  frames: NormalizedPoseFrame[],
  appExerciseId: number,
  options: {
    coordinateSpace?: PoseCoordinateSpace;
    minTorsoScale?: number;
  } = {},
): BuiltPoseTensor {
  const { SEQUENCE_LENGTH, NUM_JOINTS, CHANNELS_PER_JOINT, TOTAL_POSE_ELEMENTS } =
    MOBIPHYSIO_QUALITY_MODEL_CONFIG;
  const coordinateSpace = options.coordinateSpace ?? 'image_normalized';
  const minTorsoScale = options.minTorsoScale ?? 1e-4;

  const exerciseMapping = getMobiPhysioExerciseByAppId(appExerciseId);
  if (!exerciseMapping) {
    throw new Error(
      `Exercise app ID ${appExerciseId} is not supported by the 5-exercise MobiPhysio ONNX model.`,
    );
  }

  if (frames.length !== SEQUENCE_LENGTH) {
    throw new Error(
      `Expected exactly ${SEQUENCE_LENGTH} valid frames to build pose_sequence tensor, received ${frames.length}.`,
    );
  }

  const personId = frames[0].personId;
  for (let t = 0; t < SEQUENCE_LENGTH; t++) {
    const f = frames[t];
    if (f.personId !== personId) {
      throw new Error(
        `Mixed person IDs detected in pose sequence ('${personId}' vs '${f.personId}' at frame ${t}).`,
      );
    }
    const validation = validatePoseFrameForOnnx(f, appExerciseId);
    if (!validation.valid) {
      throw new Error(
        `Invalid pose frame at index ${t}: ${validation.reason} (${validation.missingJoints.join(', ')}).`,
      );
    }
  }

  // Extract raw [144, 17, 4] values in canonical joint & channel order
  const rawData = new Float32Array(TOTAL_POSE_ELEMENTS);
  let hasNonZeroDepthZ = false;

  for (let t = 0; t < SEQUENCE_LENGTH; t++) {
    const frame = frames[t];
    for (let j = 0; j < NUM_JOINTS; j++) {
      const jointName = MOBIPHYSIO_17_JOINT_ORDER[j];
      const pt = frame.joints[jointName];
      const z = pt.z ?? 0;
      if (Math.abs(z) > 1e-7) {
        hasNonZeroDepthZ = true;
      }
      const base = (t * NUM_JOINTS + j) * CHANNELS_PER_JOINT;
      rawData[base] = pt.x;
      rawData[base + 1] = pt.y;
      rawData[base + 2] = z;
      rawData[base + 3] = pt.confidence; // Strictly unaltered
    }
  }

  if (coordinateSpace === 'mobiphysio_normalized_v3') {
    return {
      data: rawData,
      dims: [1, 144, 17, 4],
      appExerciseId,
      onnxExerciseId: exerciseMapping.onnxExerciseId,
      personId,
      coordinateSpace,
      hasNonZeroDepthZ,
      appliedTorsoScale: 1.0,
    };
  }

  // Body-relative normalization matching MobiPhysio normalized_v3:
  // 1) Mid-hip centering per frame on (x, y, z)
  // 2) Sequence-level median 2D torso scale applied to (x, y) only
  // 3) Z centered relative to mid-hip Z without dividing by torso length
  // 4) Confidence preserved unaltered; no feature-wise Z-score normalization
  const torsoLengths2D: number[] = new Array(SEQUENCE_LENGTH);

  for (let t = 0; t < SEQUENCE_LENGTH; t++) {
    const lhBase = (t * NUM_JOINTS + LEFT_HIP_INDEX) * CHANNELS_PER_JOINT;
    const rhBase = (t * NUM_JOINTS + RIGHT_HIP_INDEX) * CHANNELS_PER_JOINT;
    const lsBase = (t * NUM_JOINTS + LEFT_SHOULDER_INDEX) * CHANNELS_PER_JOINT;
    const rsBase = (t * NUM_JOINTS + RIGHT_SHOULDER_INDEX) * CHANNELS_PER_JOINT;

    const midHipX = (rawData[lhBase] + rawData[rhBase]) / 2;
    const midHipY = (rawData[lhBase + 1] + rawData[rhBase + 1]) / 2;

    const midShX = (rawData[lsBase] + rawData[rsBase]) / 2;
    const midShY = (rawData[lsBase + 1] + rawData[rsBase + 1]) / 2;

    const dx = midShX - midHipX;
    const dy = midShY - midHipY;
    torsoLengths2D[t] = Math.sqrt(dx * dx + dy * dy);
  }

  const medianTorsoScale = computeMedian(torsoLengths2D);
  if (!Number.isFinite(medianTorsoScale) || medianTorsoScale < minTorsoScale) {
    throw new Error(
      `Degenerate torso length (${medianTorsoScale}) encountered during MobiPhysio body normalization.`,
    );
  }

  const normalizedData = new Float32Array(TOTAL_POSE_ELEMENTS);
  for (let t = 0; t < SEQUENCE_LENGTH; t++) {
    const lhBase = (t * NUM_JOINTS + LEFT_HIP_INDEX) * CHANNELS_PER_JOINT;
    const rhBase = (t * NUM_JOINTS + RIGHT_HIP_INDEX) * CHANNELS_PER_JOINT;

    const midHipX = (rawData[lhBase] + rawData[rhBase]) / 2;
    const midHipY = (rawData[lhBase + 1] + rawData[rhBase + 1]) / 2;
    const midHipZ = (rawData[lhBase + 2] + rawData[rhBase + 2]) / 2;

    for (let j = 0; j < NUM_JOINTS; j++) {
      const base = (t * NUM_JOINTS + j) * CHANNELS_PER_JOINT;
      normalizedData[base] = (rawData[base] - midHipX) / medianTorsoScale;
      normalizedData[base + 1] = (rawData[base + 1] - midHipY) / medianTorsoScale;
      normalizedData[base + 2] = rawData[base + 2] - midHipZ;
      normalizedData[base + 3] = rawData[base + 3]; // Confidence preserved unaltered
    }
  }

  return {
    data: normalizedData,
    dims: [1, 144, 17, 4],
    appExerciseId,
    onnxExerciseId: exerciseMapping.onnxExerciseId,
    personId,
    coordinateSpace,
    hasNonZeroDepthZ,
    appliedTorsoScale: medianTorsoScale,
  };
}

/**
 * Rolling 144-frame pose sequence buffer for live on-device ONNX inference.
 *
 * Guarantees:
 * - Holds strictly valid frames with no arbitrary filling of missing landmarks.
 * - Never mixes frames across exercises or tracked people.
 * - Clears automatically on tracking loss, person switch, exercise change, or prolonged gaps.
 * - Never marks ready until exactly 144 valid frames are buffered.
 */
export class PoseSequenceBuffer {
  private readonly sequenceLength: number;
  private readonly maxFrameGapMs: number;
  private readonly maxConsecutiveInvalidFrames: number;
  private readonly minTorsoScale: number;
  private readonly coordinateSpace: PoseCoordinateSpace;

  private frames: NormalizedPoseFrame[] = [];
  private activeAppExerciseId: number | null = null;
  private activePersonId: string | null = null;
  private lastAcceptedTimestampMs: number | null = null;
  private consecutiveInvalidFrames: number = 0;

  constructor(options: PoseSequenceBufferOptions = {}) {
    this.sequenceLength =
      options.sequenceLength ?? MOBIPHYSIO_QUALITY_MODEL_CONFIG.SEQUENCE_LENGTH;
    this.maxFrameGapMs = options.maxFrameGapMs ?? 1500;
    this.maxConsecutiveInvalidFrames = options.maxConsecutiveInvalidFrames ?? 15;
    this.minTorsoScale = options.minTorsoScale ?? 1e-4;
    this.coordinateSpace = options.coordinateSpace ?? 'image_normalized';
  }

  public get length(): number {
    return this.frames.length;
  }

  public get requiredLength(): number {
    return this.sequenceLength;
  }

  public get exerciseId(): number | null {
    return this.activeAppExerciseId;
  }

  public get personId(): string | null {
    return this.activePersonId;
  }

  public isReady(): boolean {
    return (
      this.frames.length === this.sequenceLength &&
      this.activeAppExerciseId !== null &&
      getMobiPhysioExerciseByAppId(this.activeAppExerciseId) !== null
    );
  }

  /**
   * Clears all buffered frames and session/person tracking metadata.
   * Must be called when a new exercise/session starts or when the patient leaves the frame.
   */
  public reset(newAppExerciseId?: number | null): void {
    this.frames = [];
    this.activePersonId = null;
    this.lastAcceptedTimestampMs = null;
    this.consecutiveInvalidFrames = 0;
    if (newAppExerciseId !== undefined) {
      this.activeAppExerciseId = newAppExerciseId;
    }
  }

  /**
   * Explicitly invoked when the camera/tracker reports the patient left the frame
   * or focus was lost, preventing stale landmarks from being retained.
   */
  public markTrackingLost(): void {
    this.frames = [];
    this.activePersonId = null;
    this.lastAcceptedTimestampMs = null;
    this.consecutiveInvalidFrames = 0;
  }

  /**
   * Attempts to append a live NormalizedPoseFrame for the specified RehabIQ appExerciseId.
   */
  public push(
    frame: NormalizedPoseFrame | null | undefined,
    appExerciseId: number,
  ): PoseBufferPushResult {
    let didReset = false;
    let resetReason: PoseBufferPushResult['resetReason'];

    // Unsupported exercises must never be buffered for the 5-exercise model
    if (!getMobiPhysioExerciseByAppId(appExerciseId)) {
      if (this.frames.length > 0 || this.activeAppExerciseId !== appExerciseId) {
        this.reset(appExerciseId);
        didReset = true;
        resetReason = 'unsupported_exercise';
      }
      return {
        accepted: false,
        bufferedFrames: 0,
        requiredFrames: this.sequenceLength,
        isReady: false,
        didReset,
        resetReason,
        rejectionReason: 'unsupported_exercise',
      };
    }

    // Reset immediately if exercise switched
    if (this.activeAppExerciseId !== null && this.activeAppExerciseId !== appExerciseId) {
      this.reset(appExerciseId);
      didReset = true;
      resetReason = 'exercise_changed';
    } else if (this.activeAppExerciseId === null) {
      this.activeAppExerciseId = appExerciseId;
    }

    // Validate frame and landmarks explicitly (no arbitrary filling)
    const validation = validatePoseFrameForOnnx(frame, appExerciseId);
    if (!validation.valid || !frame) {
      this.consecutiveInvalidFrames += 1;
      if (
        this.frames.length > 0 &&
        this.consecutiveInvalidFrames >= this.maxConsecutiveInvalidFrames
      ) {
        this.reset(appExerciseId);
        didReset = true;
        resetReason = 'consecutive_invalid_exceeded';
      }
      return {
        accepted: false,
        bufferedFrames: this.frames.length,
        requiredFrames: this.sequenceLength,
        isReady: this.isReady(),
        didReset,
        resetReason,
        rejectionReason: validation.reason ?? 'invalid_frame',
        missingJoints: validation.missingJoints,
      };
    }

    // Reset immediately if tracked person changed so sequences never mix two people
    if (this.activePersonId !== null && this.activePersonId !== frame.personId) {
      this.reset(appExerciseId);
      didReset = true;
      resetReason = 'person_changed';
    }

    // Reset if there was a prolonged time gap since last accepted frame (stale landmarks)
    if (
      this.lastAcceptedTimestampMs !== null &&
      frame.timestampMs - this.lastAcceptedTimestampMs > this.maxFrameGapMs
    ) {
      this.reset(appExerciseId);
      didReset = true;
      resetReason = 'frame_gap_exceeded';
    }

    this.activeAppExerciseId = appExerciseId;
    this.activePersonId = frame.personId;
    this.lastAcceptedTimestampMs = frame.timestampMs;
    this.consecutiveInvalidFrames = 0;

    // Maintain fixed-size rolling window of the most recent sequenceLength valid frames
    if (this.frames.length >= this.sequenceLength) {
      this.frames.shift();
    }
    this.frames.push(frame);

    return {
      accepted: true,
      bufferedFrames: this.frames.length,
      requiredFrames: this.sequenceLength,
      isReady: this.isReady(),
      didReset,
      resetReason,
    };
  }

  /**
   * Builds the [1, 144, 17, 4] float32 tensor from the current rolling window.
   * Returns null if fewer than 144 valid frames are buffered.
   */
  public buildTensor(): BuiltPoseTensor | null {
    if (!this.isReady() || this.activeAppExerciseId === null) {
      return null;
    }
    return buildPoseSequenceTensorFromFrames(this.frames, this.activeAppExerciseId, {
      coordinateSpace: this.coordinateSpace,
      minTorsoScale: this.minTorsoScale,
    });
  }
}
