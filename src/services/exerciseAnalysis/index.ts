import {
  ExerciseProtocol,
  getExerciseProtocolByAppId,
} from '../../data/exerciseProtocols';
import { NormalizedPoseFrame } from '../../types';
import { analyzeHipFlexionFrame } from './hipFlexionAnalyzer';
import { analyzeLumbarFlexionFrame } from './lumbarFlexionAnalyzer';
import { analyzeShoulderAbductionFrame } from './shoulderAbductionAnalyzer';
import { analyzeShoulderCircumductionFrame } from './shoulderCircumductionAnalyzer';
import { analyzeShoulderExternalRotationFrame } from './shoulderExternalRotationAnalyzer';
import { MovementAnalysisResult } from './types';

export * from './types';
export * from './analysisMath';
export {
  analyzeHipFlexionFrame,
  analyzeLumbarFlexionFrame,
  analyzeShoulderAbductionFrame,
  analyzeShoulderCircumductionFrame,
  analyzeShoulderExternalRotationFrame,
};

/**
 * Dispatches a pose frame to the exercise-specific MobiPhysio movement analyzer.
 * Returns null for the 7 non-MobiPhysio exercises so their existing rule-based pipeline remains untouched.
 */
export function analyzeMobiPhysioExerciseFrame(params: {
  frame: NormalizedPoseFrame | null | undefined;
  appExerciseId: number;
  protocolOverride?: ExerciseProtocol | null;
  recentFrames?: NormalizedPoseFrame[];
  previousResult?: MovementAnalysisResult | null;
}): MovementAnalysisResult | null {
  const protocol =
    params.protocolOverride ?? getExerciseProtocolByAppId(params.appExerciseId);
  if (!protocol) {
    return null;
  }

  const context = {
    protocol,
    recentFrames: params.recentFrames,
    previousResult: params.previousResult,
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
