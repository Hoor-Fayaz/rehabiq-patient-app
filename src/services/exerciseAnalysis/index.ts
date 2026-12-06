import {
  ExerciseProtocol,
  getExerciseProtocolByAppId,
  getRehab246ProtocolByAppId,
} from '../../data/exerciseProtocols';
import { NormalizedPoseFrame } from '../../types';
import { analyzeForwardLungeFrame } from './forwardLungeAnalyzer';
import { analyzeHipFlexionFrame } from './hipFlexionAnalyzer';
import { analyzeLegAbductionFrame } from './legAbductionAnalyzer';
import { analyzeLumbarFlexionFrame } from './lumbarFlexionAnalyzer';
import { analyzeShoulderAbductionFrame } from './shoulderAbductionAnalyzer';
import { analyzeShoulderCircumductionFrame } from './shoulderCircumductionAnalyzer';
import { analyzeShoulderExternalRotationFrame } from './shoulderExternalRotationAnalyzer';
import { analyzeSquatFrame } from './squatAnalyzer';
import { MovementAnalysisResult } from './types';

export * from './types';
export * from './analysisMath';
export {
  analyzeHipFlexionFrame,
  analyzeLumbarFlexionFrame,
  analyzeShoulderAbductionFrame,
  analyzeShoulderCircumductionFrame,
  analyzeShoulderExternalRotationFrame,
  analyzeLegAbductionFrame,
  analyzeSquatFrame,
  analyzeForwardLungeFrame,
};

/**
 * Dispatches a pose frame to the exercise-specific MobiPhysio movement analyzer.
 * Returns null for non-MobiPhysio exercises so MobiPhysio contract checks remain strict.
 */
export function analyzeMobiPhysioExerciseFrame(params: {
  frame: NormalizedPoseFrame | null | undefined;
  appExerciseId: number;
  protocolOverride?: ExerciseProtocol | null;
  recentFrames?: NormalizedPoseFrame[];
  previousResult?: MovementAnalysisResult | null;
  workingSide?: 'left' | 'right' | 'bilateral';
  targetAngleDeg?: number;
}): MovementAnalysisResult | null {
  const protocol =
    params.protocolOverride && params.protocolOverride.onnx_exercise_id !== null
      ? params.protocolOverride
      : getExerciseProtocolByAppId(params.appExerciseId);
  if (!protocol || protocol.onnx_exercise_id === null) {
    return null;
  }

  const context = {
    protocol,
    targetAngleDeg: params.targetAngleDeg,
    recentFrames: params.recentFrames,
    previousResult: params.previousResult,
    workingSide: params.workingSide,
  };

  switch (protocol.onnx_exercise_id) {
    case 0:
      return analyzeHipFlexionFrame(params.frame, context);
    case 1:
      return analyzeLumbarFlexionFrame(params.frame, context);
    case 2:
      return analyzeShoulderAbductionFrame(params.frame, context);
    case 3:
      return analyzeShoulderCircumductionFrame(params.frame, context);
    case 4:
      return analyzeShoulderExternalRotationFrame(params.frame, context);
    default:
      return null;
  }
}

/**
 * Dispatches a pose frame to the exercise-specific REHAB24-6 movement analyzer
 * (App ID 6 = Leg Abduction Ex4, App ID 7 = Squat Ex6, App ID 9 = Forward Lunge Ex5).
 */
export function analyzeRehab246ExerciseFrame(params: {
  frame: NormalizedPoseFrame | null | undefined;
  appExerciseId: number;
  protocolOverride?: ExerciseProtocol | null;
  recentFrames?: NormalizedPoseFrame[];
  previousResult?: MovementAnalysisResult | null;
  workingSide?: 'left' | 'right' | 'bilateral';
  targetAngleDeg?: number;
}): MovementAnalysisResult | null {
  const protocol =
    params.protocolOverride && params.protocolOverride.dataset_source === 'REHAB24-6'
      ? params.protocolOverride
      : getRehab246ProtocolByAppId(params.appExerciseId);
  if (!protocol) {
    return null;
  }

  const context = {
    protocol,
    targetAngleDeg: params.targetAngleDeg,
    recentFrames: params.recentFrames,
    previousResult: params.previousResult,
    workingSide: params.workingSide,
  };

  switch (protocol.exercise_id) {
    case 6:
      return analyzeLegAbductionFrame(params.frame, context);
    case 7:
      return analyzeSquatFrame(params.frame, context);
    case 9:
      return analyzeForwardLungeFrame(params.frame, context);
    default:
      return null;
  }
}

/**
 * Unified movement analyzer dispatcher covering all 8 model-backed exercises
 * (5 MobiPhysio + 3 REHAB24-6).
 */
export function analyzeSupportedExerciseFrame(params: {
  frame: NormalizedPoseFrame | null | undefined;
  appExerciseId: number;
  protocolOverride?: ExerciseProtocol | null;
  recentFrames?: NormalizedPoseFrame[];
  previousResult?: MovementAnalysisResult | null;
  workingSide?: 'left' | 'right' | 'bilateral';
  targetAngleDeg?: number;
}): MovementAnalysisResult | null {
  return (
    analyzeMobiPhysioExerciseFrame(params) ??
    analyzeRehab246ExerciseFrame(params)
  );
}
