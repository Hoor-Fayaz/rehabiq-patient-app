import {
  getMobiPhysioExerciseByAppId,
  getMobiPhysioExerciseByOnnxId,
  MOBIPHYSIO_QUALITY_MODEL_CONFIG,
  MobiPhysioExerciseKey,
} from './mobiphysioModelConfig';

export type OnnxRuntimeTensorLike = {
  type: string;
  data: Float32Array | BigInt64Array | Int32Array | ArrayLike<number | bigint>;
  dims: readonly number[];
};

export type OnnxRuntimeSessionLike = {
  inputNames?: readonly string[];
  outputNames?: readonly string[];
  run: (
    feeds: Record<string, OnnxRuntimeTensorLike>,
  ) => Promise<Record<string, OnnxRuntimeTensorLike>>;
  release?: () => Promise<void> | void;
};

export interface OnnxRuntimeModuleLike {
  InferenceSession: {
    create: (
      pathOrBuffer: string | Uint8Array,
      options?: { executionProviders?: string[] },
    ) => Promise<OnnxRuntimeSessionLike>;
  };
  Tensor: new (
    type: string,
    data: Float32Array | BigInt64Array,
    dims: readonly number[],
  ) => OnnxRuntimeTensorLike;
}

export interface RehabIQOnnxServiceOptions {
  /** Optional injected ONNX Runtime module (used in unit tests or custom runtimes). */
  ortModule?: OnnxRuntimeModuleLike | null;
  /** Optional custom model path resolver (used in unit tests or custom asset layouts). */
  resolveModelPath?: () => Promise<string> | string;
}

export type RehabIQQualityInferenceErrorCode =
  | 'UNSUPPORTED_EXERCISE'
  | 'INVALID_EXERCISE_ID'
  | 'INVALID_INPUT_SHAPE'
  | 'INVALID_INPUT_DATA'
  | 'NOT_INITIALIZED'
  | 'INFERENCE_IN_PROGRESS'
  | 'INVALID_OUTPUT'
  | 'RUNTIME_ERROR';

export interface RehabIQQualityPredictionResult {
  success: boolean;
  /** Raw un-clamped float32 model prediction on the original 0-100 scale. Null on failure. */
  predictedQualityScore: number | null;
  onnxExerciseId: 0 | 1 | 2 | 3 | 4 | null;
  exerciseKey: MobiPhysioExerciseKey | 'unsupported';
  latencyMs: number | null;
  isModelLoaded: boolean;
  errorCode?: RehabIQQualityInferenceErrorCode;
  errorMessage?: string;
}

export interface RehabIQQualityInitResult {
  success: boolean;
  alreadyInitialized: boolean;
  modelPath: string | null;
  initializationMs: number;
  errorMessage?: string;
}

export interface RehabIQQualitySessionStatus {
  isInitialized: boolean;
  isInitializing: boolean;
  isRunningInference: boolean;
  modelName: string;
  modelVersion: string;
  modelPath: string | null;
  inputNames: readonly string[];
  outputNames: readonly string[];
  lastError: string | null;
}

/**
 * Validates that a pose_sequence Float32Array and dims strictly match [1, 144, 17, 4]
 * with finite float32 values and no NaN/Infinity corruption.
 */
export function validatePoseSequenceInput(
  poseSequence: unknown,
  dims?: readonly number[],
): { valid: boolean; code?: RehabIQQualityInferenceErrorCode; message?: string } {
  const expectedDims = MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_POSE_SHAPE;
  const expectedLength = MOBIPHYSIO_QUALITY_MODEL_CONFIG.TOTAL_POSE_ELEMENTS;

  if (dims !== undefined) {
    if (
      !Array.isArray(dims) ||
      dims.length !== expectedDims.length ||
      dims[0] !== expectedDims[0] ||
      dims[1] !== expectedDims[1] ||
      dims[2] !== expectedDims[2] ||
      dims[3] !== expectedDims[3]
    ) {
      return {
        valid: false,
        code: 'INVALID_INPUT_SHAPE',
        message: `Expected pose_sequence dims [${expectedDims.join(', ')}], received [${Array.isArray(dims) ? dims.join(', ') : String(dims)}].`,
      };
    }
  }

  if (!(poseSequence instanceof Float32Array)) {
    return {
      valid: false,
      code: 'INVALID_INPUT_DATA',
      message: 'pose_sequence must be a Float32Array of shape [1, 144, 17, 4].',
    };
  }

  if (poseSequence.length !== expectedLength) {
    return {
      valid: false,
      code: 'INVALID_INPUT_SHAPE',
      message: `Expected pose_sequence length ${expectedLength} ([1, 144, 17, 4]), received ${poseSequence.length}.`,
    };
  }

  for (let i = 0; i < poseSequence.length; i++) {
    if (!Number.isFinite(poseSequence[i])) {
      return {
        valid: false,
        code: 'INVALID_INPUT_DATA',
        message: `Non-finite value (${poseSequence[i]}) found in pose_sequence at index ${i}.`,
      };
    }
  }

  return { valid: true };
}

/**
 * Reusable on-device ONNX Runtime service for the RehabIQ MobiPhysio Quality Regressor
 * (`rehabiq_mobiphysio_quality_v1.onnx`).
 *
 * Design guarantees:
 * - Initializes a single ONNX Runtime CPU session and reuses it across inferences.
 * - Loads the model exclusively from the local bundled app asset (no network upload/download).
 * - Strictly validates [1, 144, 17, 4] float32 pose_sequence and [1] int64 exercise_id (0..4).
 * - Prevents overlapping concurrent inference calls.
 * - Preserves raw float32 model output (no clamping, no extra denormalization, no Z-score).
 * - Releases native session resources cleanly via dispose().
 */
export class RehabIQQualityOnnxService {
  private session: OnnxRuntimeSessionLike | null = null;
  private loadedModelPath: string | null = null;
  private initPromise: Promise<RehabIQQualityInitResult> | null = null;
  private isRunningInference: boolean = false;
  private lastError: string | null = null;

  private readonly injectedOrtModule?: OnnxRuntimeModuleLike | null;
  private readonly customModelPathResolver?: () => Promise<string> | string;

  constructor(options: RehabIQOnnxServiceOptions = {}) {
    this.injectedOrtModule = options.ortModule;
    this.customModelPathResolver = options.resolveModelPath;
  }

  private getOrtModule(): OnnxRuntimeModuleLike | null {
    if (this.injectedOrtModule !== undefined) {
      return this.injectedOrtModule;
    }
    try {
      const ort = require('onnxruntime-react-native') as OnnxRuntimeModuleLike;
      if (ort && ort.InferenceSession && ort.Tensor) {
        return ort;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Resolves the local bundled model path for the active platform:
   * - iOS: Main app bundle via RehabIQModelAsset native module
   * - Android: APK asset copied to app-private storage via RehabIQModelAsset native module
   * - Node / Host tests: local repo file model/onnx/rehabiq_mobiphysio_quality_v1.onnx
   */
  public async resolveBundledModelPath(): Promise<string> {
    if (this.customModelPathResolver) {
      return await this.customModelPathResolver();
    }

    const { ONNX_BASENAME, ONNX_FILENAME } = MOBIPHYSIO_QUALITY_MODEL_CONFIG;

    try {
      const rn = require('react-native');
      const os = rn?.Platform?.OS;
      const assetModule = rn?.NativeModules?.RehabIQModelAsset;

      if (os === 'ios') {
        if (
          typeof assetModule?.mobiphysioQualityModelPath === 'string' &&
          assetModule.mobiphysioQualityModelPath.length > 0
        ) {
          return assetModule.mobiphysioQualityModelPath;
        }
        if (typeof assetModule?.getModelPath === 'function') {
          const resolved: string = await assetModule.getModelPath(ONNX_BASENAME, 'onnx');
          if (resolved && resolved.length > 0) {
            return resolved;
          }
        }
        return ONNX_FILENAME;
      }

      if (os === 'android') {
        if (typeof assetModule?.getModelPath === 'function') {
          const resolved: string = await assetModule.getModelPath(ONNX_BASENAME, 'onnx');
          if (resolved && resolved.length > 0) {
            return resolved;
          }
        }
        if (
          typeof assetModule?.mobiphysioQualityModelPath === 'string' &&
          assetModule.mobiphysioQualityModelPath.length > 0
        ) {
          return assetModule.mobiphysioQualityModelPath;
        }
        return `models/${ONNX_FILENAME}`;
      }
    } catch {
      // Non-React-Native / Node / Jest runtime
    }

    return `model/onnx/${ONNX_FILENAME}`;
  }

  public getStatus(): RehabIQQualitySessionStatus {
    return {
      isInitialized: this.session !== null,
      isInitializing: this.initPromise !== null,
      isRunningInference: this.isRunningInference,
      modelName: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_NAME,
      modelVersion: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_VERSION,
      modelPath: this.loadedModelPath,
      inputNames: this.session?.inputNames ?? [
        MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_POSE_NAME,
        MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_EXERCISE_ID_NAME,
      ],
      outputNames: this.session?.outputNames ?? [
        MOBIPHYSIO_QUALITY_MODEL_CONFIG.OUTPUT_SCORE_NAME,
      ],
      lastError: this.lastError,
    };
  }

  public isInitialized(): boolean {
    return this.session !== null;
  }

  public isInferenceBusy(): boolean {
    return this.isRunningInference;
  }

  /**
   * Initializes the ONNX Runtime CPU session once and caches it for the app lifecycle.
   * Concurrent calls share the same initialization promise and never create duplicate sessions.
   */
  public async initialize(customModelPath?: string): Promise<RehabIQQualityInitResult> {
    if (this.session !== null) {
      if (!customModelPath || customModelPath === this.loadedModelPath) {
        return {
          success: true,
          alreadyInitialized: true,
          modelPath: this.loadedModelPath,
          initializationMs: 0,
        };
      }
      // Explicitly requested a different model path: release previous session cleanly
      await this.dispose();
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async (): Promise<RehabIQQualityInitResult> => {
      const startMs = Date.now();
      try {
        const ort = this.getOrtModule();
        if (!ort) {
          const msg =
            'onnxruntime-react-native native module is unavailable in this environment.';
          this.lastError = msg;
          return {
            success: false,
            alreadyInitialized: false,
            modelPath: null,
            initializationMs: Date.now() - startMs,
            errorMessage: msg,
          };
        }

        const modelPath = customModelPath ?? (await this.resolveBundledModelPath());
        if (!modelPath || typeof modelPath !== 'string') {
          const msg = 'Unable to resolve bundled ONNX model asset path.';
          this.lastError = msg;
          return {
            success: false,
            alreadyInitialized: false,
            modelPath: null,
            initializationMs: Date.now() - startMs,
            errorMessage: msg,
          };
        }

        const createdSession = await ort.InferenceSession.create(modelPath, {
          executionProviders: [MOBIPHYSIO_QUALITY_MODEL_CONFIG.RECOMMENDED_PROVIDER],
        });

        this.session = createdSession;
        this.loadedModelPath = modelPath;
        this.lastError = null;

        return {
          success: true,
          alreadyInitialized: false,
          modelPath,
          initializationMs: Date.now() - startMs,
        };
      } catch (err) {
        this.session = null;
        this.loadedModelPath = null;
        const msg =
          err instanceof Error
            ? `Failed to initialize MobiPhysio ONNX session: ${err.message}`
            : 'Unknown error initializing MobiPhysio ONNX session.';
        this.lastError = msg;
        return {
          success: false,
          alreadyInitialized: false,
          modelPath: null,
          initializationMs: Date.now() - startMs,
          errorMessage: msg,
        };
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  /**
   * Runs quality score regression using a validated [1, 144, 17, 4] float32 pose sequence
   * and an exact ONNX integer exercise ID (0..4).
   *
   * Returns raw, un-clamped predicted_quality_score directly from the ONNX graph.
   */
  public async predictQualityScore(params: {
    poseSequence: Float32Array;
    dims?: readonly number[];
    onnxExerciseId: number;
  }): Promise<RehabIQQualityPredictionResult> {
    const { poseSequence, dims, onnxExerciseId } = params;

    const exerciseMapping = getMobiPhysioExerciseByOnnxId(onnxExerciseId);
    if (!exerciseMapping) {
      return {
        success: false,
        predictedQualityScore: null,
        onnxExerciseId: null,
        exerciseKey: 'unsupported',
        latencyMs: null,
        isModelLoaded: this.isInitialized(),
        errorCode: 'INVALID_EXERCISE_ID',
        errorMessage: `Invalid ONNX exercise_id (${onnxExerciseId}). Supported IDs are integers 0..4.`,
      };
    }

    const inputCheck = validatePoseSequenceInput(poseSequence, dims);
    if (!inputCheck.valid) {
      return {
        success: false,
        predictedQualityScore: null,
        onnxExerciseId: exerciseMapping.onnxExerciseId,
        exerciseKey: exerciseMapping.exerciseKey,
        latencyMs: null,
        isModelLoaded: this.isInitialized(),
        errorCode: inputCheck.code,
        errorMessage: inputCheck.message,
      };
    }

    if (!this.session) {
      return {
        success: false,
        predictedQualityScore: null,
        onnxExerciseId: exerciseMapping.onnxExerciseId,
        exerciseKey: exerciseMapping.exerciseKey,
        latencyMs: null,
        isModelLoaded: false,
        errorCode: 'NOT_INITIALIZED',
        errorMessage:
          'MobiPhysio ONNX session is not initialized. Call initialize() before running inference.',
      };
    }

    if (this.isRunningInference) {
      return {
        success: false,
        predictedQualityScore: null,
        onnxExerciseId: exerciseMapping.onnxExerciseId,
        exerciseKey: exerciseMapping.exerciseKey,
        latencyMs: null,
        isModelLoaded: true,
        errorCode: 'INFERENCE_IN_PROGRESS',
        errorMessage: 'An ONNX inference request is already in progress.',
      };
    }

    const ort = this.getOrtModule();
    if (!ort) {
      return {
        success: false,
        predictedQualityScore: null,
        onnxExerciseId: exerciseMapping.onnxExerciseId,
        exerciseKey: exerciseMapping.exerciseKey,
        latencyMs: null,
        isModelLoaded: false,
        errorCode: 'RUNTIME_ERROR',
        errorMessage: 'ONNX Runtime module became unavailable.',
      };
    }

    this.isRunningInference = true;
    const startMs = Date.now();

    try {
      const poseTensor = new ort.Tensor(
        'float32',
        poseSequence,
        MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_POSE_SHAPE,
      );
      const exerciseTensor = new ort.Tensor(
        'int64',
        BigInt64Array.from([BigInt(exerciseMapping.onnxExerciseId)]),
        MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_EXERCISE_ID_SHAPE,
      );

      const feeds: Record<string, OnnxRuntimeTensorLike> = {
        [MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_POSE_NAME]: poseTensor,
        [MOBIPHYSIO_QUALITY_MODEL_CONFIG.INPUT_EXERCISE_ID_NAME]: exerciseTensor,
      };

      const outputs = await this.session.run(feeds);
      const latencyMs = Date.now() - startMs;

      const outputTensor =
        outputs?.[MOBIPHYSIO_QUALITY_MODEL_CONFIG.OUTPUT_SCORE_NAME];

      if (!outputTensor || !outputTensor.data || outputTensor.data.length !== 1) {
        const msg =
          'ONNX model output missing expected predicted_quality_score tensor of shape [1].';
        this.lastError = msg;
        return {
          success: false,
          predictedQualityScore: null,
          onnxExerciseId: exerciseMapping.onnxExerciseId,
          exerciseKey: exerciseMapping.exerciseKey,
          latencyMs,
          isModelLoaded: true,
          errorCode: 'INVALID_OUTPUT',
          errorMessage: msg,
        };
      }

      if (
        Array.isArray(outputTensor.dims) &&
        (outputTensor.dims.length !== 1 || outputTensor.dims[0] !== 1)
      ) {
        const msg = `Unexpected output shape [${outputTensor.dims.join(', ')}] (expected [1]).`;
        this.lastError = msg;
        return {
          success: false,
          predictedQualityScore: null,
          onnxExerciseId: exerciseMapping.onnxExerciseId,
          exerciseKey: exerciseMapping.exerciseKey,
          latencyMs,
          isModelLoaded: true,
          errorCode: 'INVALID_OUTPUT',
          errorMessage: msg,
        };
      }

      const rawScore = Number(outputTensor.data[0]);
      if (!Number.isFinite(rawScore)) {
        const msg = `ONNX model returned non-finite prediction (${rawScore}).`;
        this.lastError = msg;
        return {
          success: false,
          predictedQualityScore: null,
          onnxExerciseId: exerciseMapping.onnxExerciseId,
          exerciseKey: exerciseMapping.exerciseKey,
          latencyMs,
          isModelLoaded: true,
          errorCode: 'INVALID_OUTPUT',
          errorMessage: msg,
        };
      }

      this.lastError = null;
      return {
        success: true,
        // Preserve raw model prediction without clamping or post-processing
        predictedQualityScore: rawScore,
        onnxExerciseId: exerciseMapping.onnxExerciseId,
        exerciseKey: exerciseMapping.exerciseKey,
        latencyMs,
        isModelLoaded: true,
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? `ONNX inference failed: ${err.message}`
          : 'ONNX inference failed with an unknown error.';
      this.lastError = msg;
      return {
        success: false,
        predictedQualityScore: null,
        onnxExerciseId: exerciseMapping.onnxExerciseId,
        exerciseKey: exerciseMapping.exerciseKey,
        latencyMs: Date.now() - startMs,
        isModelLoaded: this.isInitialized(),
        errorCode: 'RUNTIME_ERROR',
        errorMessage: msg,
      };
    } finally {
      this.isRunningInference = false;
    }
  }

  /**
   * Convenience entry point using RehabIQ's FIXED_12_EXERCISES `appExerciseId`.
   * Rejects the 7 unsupported exercises cleanly without invoking ONNX Runtime.
   */
  public async predictForAppExercise(params: {
    poseSequence: Float32Array;
    dims?: readonly number[];
    appExerciseId: number;
  }): Promise<RehabIQQualityPredictionResult> {
    const mapping = getMobiPhysioExerciseByAppId(params.appExerciseId);
    if (!mapping) {
      return {
        success: false,
        predictedQualityScore: null,
        onnxExerciseId: null,
        exerciseKey: 'unsupported',
        latencyMs: null,
        isModelLoaded: this.isInitialized(),
        errorCode: 'UNSUPPORTED_EXERCISE',
        errorMessage: `Exercise ID ${params.appExerciseId} is not supported by the five-exercise MobiPhysio ONNX model.`,
      };
    }

    return this.predictQualityScore({
      poseSequence: params.poseSequence,
      dims: params.dims,
      onnxExerciseId: mapping.onnxExerciseId,
    });
  }

  /**
   * Releases the underlying ONNX Runtime session and resets cached state.
   */
  public async dispose(): Promise<void> {
    const sessionToRelease = this.session;
    this.session = null;
    this.loadedModelPath = null;
    this.isRunningInference = false;
    this.lastError = null;

    if (sessionToRelease && typeof sessionToRelease.release === 'function') {
      try {
        await sessionToRelease.release();
      } catch {
        // Best-effort native release
      }
    }
  }
}

export const rehabiqOnnxService = new RehabIQQualityOnnxService();
