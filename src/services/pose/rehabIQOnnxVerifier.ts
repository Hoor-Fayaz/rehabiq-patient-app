/**
 * RehabIQ Physical iPhone ONNX Runtime Parity Verification Suite
 *
 * Executes inference on physical iOS hardware using real held-out test data
 * from MobiPhysio/Experiment 3 and verifies exact numerical parity against
 * precomputed reference reconstructions.
 */

import { rehabIQOnnxService } from './rehabIQOnnxService';
import { EXPERIMENT_3_CONFIG } from './rehabIQModelConfig';

// Load real test fixtures (144 frames x 68 features per exercise)
const realTestFixtures = require('../../assets/models/Five_Exercise_Real_Test_Fixtures.json');

export interface ExerciseParityResult {
  exerciseKey: string;
  onnxExerciseId: number;
  inputShape: [number, number, number];
  outputShape: [number, number, number];
  latencyMs: number;
  maxDiffToReference: number;
  meanDiffToReference: number;
  rmseToReference: number;
  mseToReference: number;
  reconstructionMseAgainstInput: number;
  passedParity: boolean;
}

export interface ParityVerificationReport {
  timestamp: string;
  modelName: string;
  modelPath: string;
  initializationTimeMs: number;
  sessionReuseLatencyMs: number;
  allPassed: boolean;
  exerciseResults: ExerciseParityResult[];
  summary: string;
}

/**
 * Runs full on-device ONNX Runtime parity verification across all 5 supported exercises.
 */
export async function runOnDeviceParityVerification(): Promise<ParityVerificationReport> {
  console.log('[ONNX-Device-Parity] ========================================================');
  console.log('[ONNX-Device-Parity] STARTING PHYSICAL IPHONE ONNX RUNTIME VERIFICATION');
  console.log('[ONNX-Device-Parity] Model: RehabIQ_Experiment3_Reconstruction.onnx');
  console.log('[ONNX-Device-Parity] ========================================================');

  try {
    fetch('http://192.168.1.13:8000/api/v1/debug/onnx-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'VERIFICATION_STARTED',
        timestamp: new Date().toISOString(),
      }),
    }).catch(() => {});
  } catch {}

  const initStart = Date.now();
  const loadResult = await rehabIQOnnxService.loadDefaultModel();
  const initDurationMs = Date.now() - initStart;

  const status = rehabIQOnnxService.getStatus();
  console.log(`[ONNX-Device-Parity] Initialization result: ${loadResult.message} (${initDurationMs} ms)`);
  console.log(`[ONNX-Device-Parity] Loaded model path: ${status.modelPath}`);

  if (!loadResult.success || !status.isLoaded) {
    const failReport: ParityVerificationReport = {
      timestamp: new Date().toISOString(),
      modelName: EXPERIMENT_3_CONFIG.MODEL_NAME,
      modelPath: status.modelPath || 'unknown',
      initializationTimeMs: initDurationMs,
      sessionReuseLatencyMs: 0,
      allPassed: false,
      exerciseResults: [],
      summary: `Failed to initialize ONNX Runtime session: ${loadResult.message}`,
    };
    console.error(`[ONNX-Device-Parity] ERROR: ${failReport.summary}`);
    try {
      await fetch('http://192.168.1.13:8000/api/v1/debug/onnx-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(failReport),
      });
    } catch {}
    return failReport;
  }

  const exerciseKeys = [
    'Hip_Flexion',
    'Lumbar_Flexion',
    'Shoulder_Abduction',
    'Shoulder_Circumduction',
    'Shoulder_External_Rotation',
  ];

  const results: ExerciseParityResult[] = [];
  let allPassed = true;

  for (const exKey of exerciseKeys) {
    const fixture = realTestFixtures[exKey];
    if (!fixture) {
      console.warn(`[ONNX-Device-Parity] Missing fixture for ${exKey}`);
      continue;
    }

    const { exercise_id, input, reconstruction } = fixture;

    // Flatten input [144, 68] to Float32Array [9792]
    const flatInput = new Float32Array(144 * 68);
    let idx = 0;
    for (let f = 0; f < 144; f++) {
      for (let j = 0; j < 68; j++) {
        flatInput[idx++] = input[f][j];
      }
    }

    // Flatten reference reconstruction [144, 68] to Float32Array [9792]
    const flatRef = new Float32Array(144 * 68);
    idx = 0;
    for (let f = 0; f < 144; f++) {
      for (let j = 0; j < 68; j++) {
        flatRef[idx++] = reconstruction[f][j];
      }
    }

    // Execute on-device inference
    const inferStart = Date.now();
    const inferenceResult = await rehabIQOnnxService.runInference({
      exerciseId: exercise_id,
      data: flatInput,
      dims: [1, 144, 68],
      frameCount: 144,
      hasMissingJoints: false,
      missingFrameCount: 0,
    });
    const inferDuration = Date.now() - inferStart;

    if (!inferenceResult.inferenceAvailable || !inferenceResult.reconstructedSequence) {
      console.error(
        `[ONNX-Device-Parity] [${exKey}] Inference failed: ${inferenceResult.statusMessage}`,
      );
      allPassed = false;
      results.push({
        exerciseKey: exKey,
        onnxExerciseId: exercise_id,
        inputShape: [1, 144, 68],
        outputShape: [1, 144, 68],
        latencyMs: inferDuration,
        maxDiffToReference: Infinity,
        meanDiffToReference: Infinity,
        rmseToReference: Infinity,
        mseToReference: Infinity,
        reconstructionMseAgainstInput: Infinity,
        passedParity: false,
      });
      continue;
    }

    const onDeviceRecon = inferenceResult.reconstructedSequence;

    // Compute numerical parity against precomputed reference
    let maxDiff = 0;
    let sumDiff = 0;
    let sumSquaredDiff = 0;
    let sumSquaredReconErr = 0;
    const n = flatRef.length;

    for (let i = 0; i < n; i++) {
      const diff = Math.abs(onDeviceRecon[i] - flatRef[i]);
      if (diff > maxDiff) {
        maxDiff = diff;
      }
      sumDiff += diff;
      sumSquaredDiff += diff * diff;

      const reconErr = onDeviceRecon[i] - flatInput[i];
      sumSquaredReconErr += reconErr * reconErr;
    }

    const meanDiff = sumDiff / n;
    const mseDiff = sumSquaredDiff / n;
    const rmseDiff = Math.sqrt(mseDiff);
    const reconMse = sumSquaredReconErr / n;

    // Parity threshold: single precision Float32 on CPU within 1e-4 tolerance
    const passed = maxDiff < 1e-4;
    if (!passed) {
      allPassed = false;
    }

    const exResult: ExerciseParityResult = {
      exerciseKey: exKey,
      onnxExerciseId: exercise_id,
      inputShape: [1, 144, 68],
      outputShape: [1, 144, 68],
      latencyMs: inferDuration,
      maxDiffToReference: maxDiff,
      meanDiffToReference: meanDiff,
      rmseToReference: rmseDiff,
      mseToReference: mseDiff,
      reconstructionMseAgainstInput: reconMse,
      passedParity: passed,
    };

    results.push(exResult);

    console.log(
      `[ONNX-Device-Parity] [EXERCISE ${exKey}] id=${exercise_id} | ` +
        `latency=${inferDuration}ms | ` +
        `MaxDiff=${maxDiff.toExponential(4)} | ` +
        `MeanDiff=${meanDiff.toExponential(4)} | ` +
        `RMSE=${rmseDiff.toExponential(4)} | ` +
        `MSE=${mseDiff.toExponential(4)} | ` +
        `ReconMSE=${reconMse.toFixed(4)} | ` +
        `Status=${passed ? 'PARITY_PASS' : 'PARITY_FAIL'}`,
    );
  }

  // Session reuse verification: run Hip_Flexion a second time
  console.log('[ONNX-Device-Parity] Verifying session reuse on physical device...');
  const reuseStart = Date.now();
  const fixture0 = realTestFixtures.Hip_Flexion;
  const flatInput0 = new Float32Array(144 * 68);
  let id0 = 0;
  for (let f = 0; f < 144; f++) {
    for (let j = 0; j < 68; j++) {
      flatInput0[id0++] = fixture0.input[f][j];
    }
  }
  await rehabIQOnnxService.runInference({
    exerciseId: 0,
    data: flatInput0,
    dims: [1, 144, 68],
    frameCount: 144,
    hasMissingJoints: false,
    missingFrameCount: 0,
  });
  const sessionReuseLatencyMs = Date.now() - reuseStart;
  console.log(`[ONNX-Device-Parity] Session reuse latency: ${sessionReuseLatencyMs} ms`);

  console.log('[ONNX-Device-Parity] ========================================================');
  console.log(
    `[ONNX-Device-Parity] VERIFICATION COMPLETE: ${
      allPassed ? 'ALL 5 EXERCISES PASSED NUMERICAL PARITY' : 'ONE OR MORE EXERCISES FAILED'
    }`,
  );
  console.log('[ONNX-Device-Parity] ========================================================');

  const report: ParityVerificationReport = {
    timestamp: new Date().toISOString(),
    modelName: EXPERIMENT_3_CONFIG.MODEL_NAME,
    modelPath: status.modelPath || 'unknown',
    initializationTimeMs: initDurationMs,
    sessionReuseLatencyMs,
    allPassed,
    exerciseResults: results,
    summary: allPassed
      ? `Successfully executed and verified on-device ONNX inference for all 5 exercises on physical iPhone. Max numerical difference < 1e-4.`
      : 'On-device ONNX verification encountered discrepancies.',
  };

  try {
    await fetch('http://192.168.1.13:8000/api/v1/debug/onnx-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
    });
  } catch (e) {
    console.warn('[ONNX-Device-Parity] Failed to send report to FastAPI:', e);
  }

  return report;
}
