import {
  CAPTURE_QUALITY_CONSTANTS,
  COMMON_17_JOINTS,
  SIX_TEMPORAL_MODELS,
} from '../../constants/pose';
import {
  NormalizedPoseFrame,
  TemporalInferenceResult,
  TemporalModelName,
} from '../../types';

/**
 * Model registry mapping each of the six candidate temporal models (OBJ-02 / FR-02)
 * to its expected exported ONNX filename.
 */
export const TEMPORAL_MODEL_ONNX_FILENAMES: Record<TemporalModelName, string> = {
  'Vanilla RNN': 'rehabiq_vanilla_rnn_17j.onnx',
  LSTM: 'rehabiq_lstm_17j.onnx',
  GRU: 'rehabiq_gru_17j.onnx',
  BiLSTM: 'rehabiq_bilstm_17j.onnx',
  BiGRU: 'rehabiq_bigru_17j.onnx',
  TCN: 'rehabiq_tcn_17j.onnx',
};

/**
 * Flattens a window of NormalizedPoseFrames into a float32 tensor of shape [1, T, 17 * 4]
 * where each of the 17 joints encodes (x, y, confidence, missingIndicator).
 */
export function buildSequenceInputTensor(
  frames: NormalizedPoseFrame[],
  windowLength: number = CAPTURE_QUALITY_CONSTANTS.SEQUENCE_WINDOW_LENGTH,
): { data: Float32Array; dims: [number, number, number]; hasProlongedMissing: boolean } {
  const featureDim = COMMON_17_JOINTS.length * 4; // 68 features per frame
  const data = new Float32Array(windowLength * featureDim);

  if (frames.length === 0) {
    return {
      data,
      dims: [1, windowLength, featureDim],
      hasProlongedMissing: true,
    };
  }

  // Resample or pad sequence to exact windowLength
  let missingFramesCount = 0;
  for (let t = 0; t < windowLength; t++) {
    const srcIdx = Math.min(
      frames.length - 1,
      Math.floor((t * frames.length) / windowLength),
    );
    const frame = frames[srcIdx];
    const anyMissing = frame.missingMask.some(Boolean);
    if (anyMissing) {
      missingFramesCount += 1;
    }

    COMMON_17_JOINTS.forEach((jointName, jIdx) => {
      const joint = frame.joints[jointName];
      const baseOffset = t * featureDim + jIdx * 4;
      data[baseOffset] = joint.isMissing ? 0 : joint.x;
      data[baseOffset + 1] = joint.isMissing ? 0 : joint.y;
      data[baseOffset + 2] = joint.confidence;
      data[baseOffset + 3] = joint.isMissing ? 1.0 : 0.0;
    });
  }

  return {
    data,
    dims: [1, windowLength, featureDim],
    hasProlongedMissing: missingFramesCount > CAPTURE_QUALITY_CONSTANTS.MAX_SHORT_GAP_FRAMES,
  };
}

export class TemporalModelInferenceService {
  private selectedModel: TemporalModelName = 'LSTM';
  private activeSession: unknown | null = null;
  private loadedModelPath: string | null = null;

  public getSupportedModels(): TemporalModelName[] {
    return [...SIX_TEMPORAL_MODELS];
  }

  public getSelectedModel(): TemporalModelName {
    return this.selectedModel;
  }

  public setSelectedModel(modelName: TemporalModelName): void {
    if (!SIX_TEMPORAL_MODELS.includes(modelName)) {
      throw new Error(`Unsupported temporal model: ${modelName}`);
    }
    if (this.selectedModel !== modelName) {
      this.selectedModel = modelName;
      this.activeSession = null;
      this.loadedModelPath = null;
    }
  }

  public isReady(): boolean {
    return this.activeSession !== null && this.loadedModelPath !== null;
  }

  /**
   * Attempts to load an exported PyTorch -> ONNX model via onnxruntime-react-native.
   * Never fabricates an inference session if the .onnx file is absent.
   */
  public async loadModelFromUri(
    modelName: TemporalModelName,
    modelUri: string | null,
  ): Promise<{ loaded: boolean; reason: string }> {
    this.setSelectedModel(modelName);

    if (!modelUri) {
      this.activeSession = null;
      this.loadedModelPath = null;
      return {
        loaded: false,
        reason: `ONNX weight file (${TEMPORAL_MODEL_ONNX_FILENAMES[modelName]}) is not bundled on device yet.`,
      };
    }

    try {
      // Dynamic import of onnxruntime-react-native so Jest/Node environments without native JSI bindings do not crash
      const ort = require('onnxruntime-react-native');
      if (!ort || !ort.InferenceSession) {
        return {
          loaded: false,
          reason: 'onnxruntime-react-native native module is not initialized in this runtime.',
        };
      }
      this.activeSession = await ort.InferenceSession.create(modelUri);
      this.loadedModelPath = modelUri;
      return {
        loaded: true,
        reason: `Loaded ${modelName} ONNX model from ${modelUri}`,
      };
    } catch (err) {
      this.activeSession = null;
      this.loadedModelPath = null;
      return {
        loaded: false,
        reason:
          err instanceof Error
            ? err.message
            : 'Failed to initialize ONNX Runtime session.',
      };
    }
  }

  /**
   * Runs sequence classification (correct/incorrect repetition) using the selected temporal model.
   * Strictly adheres to Section 4.D & 11: if the trained ONNX model is not loaded on device,
   * returns `predictionAvailable: false` rather than fabricating predictions.
   */
  public async classifyRepetitionSequence(
    frames: NormalizedPoseFrame[],
  ): Promise<TemporalInferenceResult> {
    const tensorInput = buildSequenceInputTensor(frames);

    if (tensorInput.hasProlongedMissing) {
      return {
        modelName: this.selectedModel,
        isModelLoaded: this.isReady(),
        predictionAvailable: false,
        isCorrectRepetition: null,
        confidence: null,
        latencyMs: null,
        statusMessage:
          'Sequence excluded from temporal model classification due to prolonged missing required landmarks (Section 10.1).',
      };
    }

    if (!this.activeSession) {
      return {
        modelName: this.selectedModel,
        isModelLoaded: false,
        predictionAvailable: false,
        isCorrectRepetition: null,
        confidence: null,
        latencyMs: null,
        statusMessage: `Trained ${this.selectedModel} ONNX weights (${TEMPORAL_MODEL_ONNX_FILENAMES[this.selectedModel]}) not loaded. Rule-based joint-angle engine remains active independently.`,
      };
    }

    const startTime = Date.now();
    try {
      const ort = require('onnxruntime-react-native');
      const inputTensor = new ort.Tensor(
        'float32',
        tensorInput.data,
        tensorInput.dims,
      );
      const session = this.activeSession as {
        inputNames: string[];
        outputNames: string[];
        run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array }>>;
      };
      const inputName = session.inputNames?.[0] ?? 'input';
      const outputs = await session.run({ [inputName]: inputTensor });
      const outputName = session.outputNames?.[0] ?? Object.keys(outputs)[0];
      const logits = outputs[outputName]?.data;
      const latencyMs = Date.now() - startTime;

      if (!logits || logits.length === 0) {
        return {
          modelName: this.selectedModel,
          isModelLoaded: true,
          predictionAvailable: false,
          isCorrectRepetition: null,
          confidence: null,
          latencyMs,
          statusMessage: 'ONNX model returned empty output tensor.',
        };
      }

      // Binary classification probability or two-class softmax
      const probCorrect =
        logits.length === 1
          ? 1 / (1 + Math.exp(-logits[0]))
          : Math.exp(logits[1]) / (Math.exp(logits[0]) + Math.exp(logits[1]));

      return {
        modelName: this.selectedModel,
        isModelLoaded: true,
        predictionAvailable: true,
        isCorrectRepetition: probCorrect >= 0.5,
        confidence: Number(probCorrect.toFixed(3)),
        latencyMs,
        statusMessage: `${this.selectedModel} ONNX inference completed in ${latencyMs} ms.`,
      };
    } catch (err) {
      return {
        modelName: this.selectedModel,
        isModelLoaded: false,
        predictionAvailable: false,
        isCorrectRepetition: null,
        confidence: null,
        latencyMs: Date.now() - startTime,
        statusMessage:
          err instanceof Error
            ? `ONNX Runtime error: ${err.message}`
            : 'ONNX Runtime inference failed.',
      };
    }
  }
}

export const temporalModelService = new TemporalModelInferenceService();
