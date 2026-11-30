import { NormalizedPoseFrame } from '../../types';
import {
  EXPERIMENT_3_CONFIG,
  SUPPORTED_EXERCISES_BY_ONNX_ID,
} from './rehabIQModelConfig';
import {
  OnnxSessionStatus,
  PreparedPoseSequence,
  RehabIQInferenceOutput,
  SupportedExerciseKey,
} from './rehabIQInferenceTypes';
import {
  calculateReconstructionMetrics,
  preparePoseSequenceFromFrames,
  PreprocessingOptions,
  validateExerciseId,
  validateOnnxExerciseId,
} from './rehabIQPreprocessing';

export class RehabIQOnnxService {
  private activeSession: any = null;
  private loadedModelPath: string | null = null;
  private isInitializing: boolean = false;

  /**
   * Returns current ONNX Runtime session status.
   */
  public getStatus(): OnnxSessionStatus {
    return {
      isLoaded: this.activeSession !== null,
      modelPath: this.loadedModelPath,
      inputNames: this.activeSession?.inputNames ?? [
        EXPERIMENT_3_CONFIG.INPUT_POSE_NAME,
        EXPERIMENT_3_CONFIG.INPUT_EXERCISE_ID_NAME,
      ],
      outputNames: this.activeSession?.outputNames ?? [
        EXPERIMENT_3_CONFIG.OUTPUT_RECONSTRUCTION_NAME,
      ],
    };
  }

  public isModelLoaded(): boolean {
    return this.activeSession !== null;
  }

  /**
   * Resolves the default model asset path for the active platform:
   * - iOS: Bundle resource 'RehabIQ_Experiment3_Reconstruction.onnx'
   * - Android: Asset 'RehabIQ_Experiment3_Reconstruction.onnx'
   * - Host / Test / Node: Local file 'model/RehabIQ_Experiment3_Reconstruction.onnx'
   */
  public getDefaultModelPath(): string {
    try {
      const rn = require('react-native');
      if (rn?.Platform?.OS === 'ios') {
        const nativeAsset = rn.NativeModules?.RehabIQModelAsset;
        if (
          nativeAsset?.defaultModelPath &&
          typeof nativeAsset.defaultModelPath === 'string' &&
          nativeAsset.defaultModelPath.length > 0
        ) {
          return nativeAsset.defaultModelPath;
        }
        return EXPERIMENT_3_CONFIG.ONNX_FILENAME;
      }
      if (rn?.Platform?.OS === 'android') {
        return EXPERIMENT_3_CONFIG.ONNX_FILENAME;
      }
    } catch {
      // Node/Jest test environment
    }
    return `model/${EXPERIMENT_3_CONFIG.ONNX_FILENAME}`;
  }

  /**
   * Loads the model using the platform default path.
   */
  public async loadDefaultModel(): Promise<{ success: boolean; message: string }> {
    let modelPath = this.getDefaultModelPath();
    try {
      const rn = require('react-native');
      if (rn?.Platform?.OS === 'ios' && rn.NativeModules?.RehabIQModelAsset) {
        const assetModule = rn.NativeModules.RehabIQModelAsset;
        if (
          assetModule.defaultModelPath &&
          typeof assetModule.defaultModelPath === 'string' &&
          assetModule.defaultModelPath.length > 0
        ) {
          modelPath = assetModule.defaultModelPath;
        } else if (typeof assetModule.getModelPath === 'function') {
          const resolved = await assetModule.getModelPath(
            'RehabIQ_Experiment3_Reconstruction',
            'onnx',
          );
          if (resolved) {
            modelPath = resolved;
          }
        }
      }
    } catch {
      // Fallback to modelPath
    }
    return this.loadModel(modelPath);
  }

  /**
   * Initializes and caches the ONNX Runtime inference session.
   * Reuses the existing session if already loaded.
   */
  public async loadModel(
    modelUriOrPath: string,
  ): Promise<{ success: boolean; message: string }> {
    if (this.activeSession && this.loadedModelPath === modelUriOrPath) {
      return {
        success: true,
        message: `ONNX session already active for ${modelUriOrPath}`,
      };
    }

    if (this.isInitializing) {
      return {
        success: false,
        message: 'ONNX session initialization already in progress.',
      };
    }

    this.isInitializing = true;
    try {
      // Dynamic import to prevent crash in non-native or testing environments
      const ort = require('onnxruntime-react-native');
      if (!ort || !ort.InferenceSession) {
        return {
          success: false,
          message:
            'onnxruntime-react-native native module is not available in this environment.',
        };
      }

      this.activeSession = await ort.InferenceSession.create(modelUriOrPath, {
        executionProviders: ['cpu'],
      });
      this.loadedModelPath = modelUriOrPath;
      return {
        success: true,
        message: `Successfully loaded ${EXPERIMENT_3_CONFIG.MODEL_NAME} from ${modelUriOrPath}`,
      };
    } catch (err) {
      this.activeSession = null;
      this.loadedModelPath = null;
      return {
        success: false,
        message:
          err instanceof Error
            ? `Failed to load ONNX model: ${err.message}`
            : 'Unknown error initializing ONNX session.',
      };
    } finally {
      this.isInitializing = false;
    }
  }

  /**
   * Runs reconstruction inference on a full recording or prepared sequence.
   *
   * Adheres strictly to Section 7:
   * Reconstruction output is NEVER treated as a medical correctness score or clinical diagnosis.
   */
  public async runInference(
    sequenceInput: PreparedPoseSequence,
  ): Promise<RehabIQInferenceOutput> {
    const { exerciseId, data, dims } = sequenceInput;
    const validation = validateOnnxExerciseId(exerciseId);

    if (!validation.isValid) {
      return {
        isModelLoaded: this.isModelLoaded(),
        inferenceAvailable: false,
        exerciseKey: 'unsupported',
        onnxExerciseId: null,
        statusMessage: `Exercise ID ${exerciseId} is not supported by Experiment 3 model. Rule-based tracking remains active.`,
      };
    }

    // Validate input shape
    if (
      dims[0] !== EXPERIMENT_3_CONFIG.EXPECTED_INPUT_SHAPE[0] ||
      dims[1] !== EXPERIMENT_3_CONFIG.EXPECTED_INPUT_SHAPE[1] ||
      dims[2] !== EXPERIMENT_3_CONFIG.EXPECTED_INPUT_SHAPE[2]
    ) {
      return {
        isModelLoaded: this.isModelLoaded(),
        inferenceAvailable: false,
        exerciseKey: validation.exerciseKey,
        onnxExerciseId: validation.onnxExerciseId,
        statusMessage: `Input dimensions [${dims.join(', ')}] do not match expected [${EXPERIMENT_3_CONFIG.EXPECTED_INPUT_SHAPE.join(', ')}].`,
      };
    }

    // If model is not yet loaded on device, return clean status without fabricating results
    if (!this.activeSession) {
      return {
        isModelLoaded: false,
        inferenceAvailable: false,
        exerciseKey: validation.exerciseKey,
        onnxExerciseId: validation.onnxExerciseId,
        statusMessage: `Model ${EXPERIMENT_3_CONFIG.ONNX_FILENAME} is not loaded on device. Pose tracking continues independently.`,
      };
    }

    const startTime = Date.now();
    try {
      const ort = require('onnxruntime-react-native');

      const poseTensor = new ort.Tensor('float32', data, dims);
      const exerciseIdTensor = new ort.Tensor(
        'int64',
        new BigInt64Array([BigInt(validation.onnxExerciseId)]),
        EXPERIMENT_3_CONFIG.EXPECTED_EXERCISE_ID_SHAPE,
      );

      const feeds: Record<string, any> = {
        [EXPERIMENT_3_CONFIG.INPUT_POSE_NAME]: poseTensor,
        [EXPERIMENT_3_CONFIG.INPUT_EXERCISE_ID_NAME]: exerciseIdTensor,
      };

      const outputs = await this.activeSession.run(feeds);
      const reconstructionTensor =
        outputs[EXPERIMENT_3_CONFIG.OUTPUT_RECONSTRUCTION_NAME];

      if (!reconstructionTensor || !reconstructionTensor.data) {
        return {
          isModelLoaded: true,
          inferenceAvailable: false,
          exerciseKey: validation.exerciseKey,
          onnxExerciseId: validation.onnxExerciseId,
          latencyMs: Date.now() - startTime,
          statusMessage: 'ONNX model executed but produced no reconstruction output tensor.',
        };
      }

      const reconstructedData = reconstructionTensor.data as Float32Array;
      const metrics = calculateReconstructionMetrics(data, reconstructedData);
      const latencyMs = Date.now() - startTime;

      return {
        isModelLoaded: true,
        inferenceAvailable: true,
        exerciseKey: validation.exerciseKey,
        onnxExerciseId: validation.onnxExerciseId,
        reconstructedSequence: reconstructedData,
        reconstructionDims: EXPERIMENT_3_CONFIG.EXPECTED_OUTPUT_SHAPE,
        metrics,
        latencyMs,
        statusMessage: `Reconstruction inference completed in ${latencyMs} ms (MSE: ${metrics.overallMse}).`,
      };
    } catch (err) {
      return {
        isModelLoaded: this.isModelLoaded(),
        inferenceAvailable: false,
        exerciseKey: validation.exerciseKey,
        onnxExerciseId: validation.onnxExerciseId,
        latencyMs: Date.now() - startTime,
        statusMessage:
          err instanceof Error
            ? `ONNX inference execution error: ${err.message}`
            : 'ONNX inference failed.',
      };
    }
  }

  /**
   * Helper to execute inference directly on raw NormalizedPoseFrames.
   */
  public async runInferenceOnFrames(
    frames: NormalizedPoseFrame[],
    exerciseId: number,
    options?: PreprocessingOptions,
  ): Promise<RehabIQInferenceOutput> {
    const validation = validateExerciseId(exerciseId);
    if (!validation.isValid) {
      return {
        isModelLoaded: this.isModelLoaded(),
        inferenceAvailable: false,
        exerciseKey: 'unsupported',
        onnxExerciseId: null,
        statusMessage: `Exercise ID ${exerciseId} is not supported by Experiment 3 model. Rule-based tracking remains active.`,
      };
    }

    try {
      const preparedSequence = preparePoseSequenceFromFrames(
        frames,
        exerciseId,
        options,
      );
      return this.runInference(preparedSequence);
    } catch (err) {
      return {
        isModelLoaded: this.isModelLoaded(),
        inferenceAvailable: false,
        exerciseKey: validation.exerciseKey,
        onnxExerciseId: validation.onnxExerciseId,
        statusMessage:
          err instanceof Error
            ? `Preprocessing error: ${err.message}`
            : 'Preprocessing failed.',
      };
    }
  }

  /**
   * Cleans up the active ONNX Runtime session to free memory.
   */
  public async dispose(): Promise<void> {
    if (this.activeSession) {
      try {
        if (typeof this.activeSession.release === 'function') {
          await this.activeSession.release();
        }
      } catch {
        // Best effort release
      }
      this.activeSession = null;
      this.loadedModelPath = null;
    }
  }
}

export const rehabIQOnnxService = new RehabIQOnnxService();
