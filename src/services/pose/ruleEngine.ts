import {
  CaptureQualityStatus,
  ExerciseDefinition,
  MovementPhase,
  MovementRuleViolation,
  NormalizedPoseFrame,
} from '../../types';
import {
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
} from '../../utils/geometry';
import {
  hipFlexionProtocol,
  lumbarFlexionProtocol,
  shoulderCircumductionProtocol,
  shoulderExternalRotationProtocol,
} from '../../data/exerciseProtocols';
import { analyzeHipFlexionFrame } from '../exerciseAnalysis/hipFlexionAnalyzer';
import { analyzeLumbarFlexionFrame } from '../exerciseAnalysis/lumbarFlexionAnalyzer';
import { analyzeShoulderCircumductionFrame } from '../exerciseAnalysis/shoulderCircumductionAnalyzer';
import { analyzeShoulderExternalRotationFrame } from '../exerciseAnalysis/shoulderExternalRotationAnalyzer';
import { evaluateShoulderAbductionFrame } from './shoulderAbductionEvaluator';

export interface RuleEngineState {
  phase: MovementPhase;
  repCount: number; // Accepted repetitions only
  rejectedCount: number; // Rejected / incorrect repetition attempts
  attemptState: 'IDLE' | 'IN_PROGRESS' | 'COMPLETED_ACCEPTED' | 'COMPLETED_REJECTED';
  currentSet: number;
  currentRepPeakAngleDeg: number;
  currentRepViolations: MovementRuleViolation[];
  allViolations: MovementRuleViolation[];
  lastMeasuredAngleDeg: number;
  activeCueEn: string;
  activeCueUr: string;
  isPausedByQualityGate: boolean;
  activeViolations: MovementRuleViolation[];
  activeSide?: 'left' | 'right' | 'bilateral';
  lastCompletedRepTimestampMs?: number;
  circumductionLastBearingDeg?: number | null;
  circumductionAccumulatedDeg?: number;
}

export interface CompletedRepetitionData {
  repNo: number;
  setNo: number;
  peakAngleDeg: number;
  targetAngleDeg: number;
  ruleFormScore: number;
  isAccepted: boolean;
  rejectionReasonEn?: string;
  rejectionReasonUr?: string;
  violations: MovementRuleViolation[];
}

export interface RuleStepOutput {
  state: RuleEngineState;
  completedRepetition: CompletedRepetitionData | null;
}

export function createInitialRuleEngineState(
  initialSet: number = 1,
): RuleEngineState {
  return {
    phase: 'REST',
    repCount: 0,
    rejectedCount: 0,
    attemptState: 'IDLE',
    currentSet: initialSet,
    currentRepPeakAngleDeg: 0,
    currentRepViolations: [],
    allViolations: [],
    lastMeasuredAngleDeg: 0,
    activeCueEn: 'Ready to begin — stand upright and face the camera.',
    activeCueUr: 'تیار ہو جائیں — سیدھے کھڑے ہوں اور کیمرے کے سامنے رہیں۔',
    isPausedByQualityGate: false,
    activeViolations: [],
    activeSide: 'left',
    lastCompletedRepTimestampMs: undefined,
    circumductionLastBearingDeg: null,
    circumductionAccumulatedDeg: 0,
  };
}

/**
 * Evaluates a single normalized pose frame using interpretable joint-angle rules.
 * Strictly enforces that incorrect repetitions NEVER increment the accepted repetition count.
 */
export function processFrameWithRuleEngine(
  prevState: RuleEngineState,
  frame: NormalizedPoseFrame,
  exercise: ExerciseDefinition,
  therapistTargetRangeDeg: number,
  qualityStatus: CaptureQualityStatus,
  targetReps: number = 12,
): RuleStepOutput {
  // Check if prescribed repetition limit has already been met
  if (prevState.repCount >= targetReps) {
    return {
      state: {
        ...prevState,
        phase: 'REST',
        attemptState: 'IDLE',
        activeCueEn: 'Target completed! Great job.',
        activeCueUr: 'ہدف مکمل ہو گیا! شاندار کارکردگی۔',
        isPausedByQualityGate: false,
        activeViolations: [],
      },
      completedRepetition: null,
    };
  }

  // Requirement 10: Pause feedback and assessment whenever tracking quality becomes unreliable
  if (!qualityStatus.isReady) {
    return {
      state: {
        ...prevState,
        isPausedByQualityGate: true,
        activeCueEn: qualityStatus.guidanceMessageEn,
        activeCueUr: qualityStatus.guidanceMessageUr,
        activeViolations: [],
        circumductionLastBearingDeg: null,
        circumductionAccumulatedDeg: 0,
      },
      completedRepetition: null,
    };
  }

  const targetDeg =
    therapistTargetRangeDeg > 0
      ? therapistTargetRangeDeg
      : exercise.default_target_range;

  const nextAttemptRepNo = prevState.repCount + 1;
  const MIN_REP_COOLDOWN_MS = 400;
  const isWithinRepCooldown =
    typeof prevState.lastCompletedRepTimestampMs === 'number' &&
    frame.timestampMs - prevState.lastCompletedRepTimestampMs < MIN_REP_COOLDOWN_MS;

  // =========================================================================
  // SPECIALIZED CIRCULAR FSM: SHOULDER CIRCUMDUCTION (exercise_id === 3)
  // =========================================================================
  if (exercise.exercise_id === 3) {
    const analysis = analyzeShoulderCircumductionFrame(frame, {
      protocol: shoulderCircumductionProtocol,
    });
    if (!analysis.isReliable || analysis.primaryAngleDeg === null) {
      return {
        state: {
          ...prevState,
          isPausedByQualityGate: true,
          activeCueEn: 'Required joints temporarily occluded — pausing assessment.',
          activeCueUr: 'اہم جوڑ واضح نہیں ہیں — تشخیص عارضی طور پر روک دی گئی ہے۔',
          activeViolations: [],
          circumductionLastBearingDeg: null,
          circumductionAccumulatedDeg: 0,
        },
        completedRepetition: null,
      };
    }

    const bearing = analysis.primaryAngleDeg;
    const activeSide: 'left' | 'right' =
      analysis.activeSide === 'right' ? 'right' : 'left';
    const armElevDeg = calculateJointAngleDeg(
      frame.joints[`${activeSide}_hip`],
      frame.joints[`${activeSide}_shoulder`],
      frame.joints[`${activeSide}_wrist`],
    );

    let accumulated = prevState.circumductionAccumulatedDeg ?? 0;
    const prevBearing = prevState.circumductionLastBearingDeg ?? null;
    if (prevBearing !== null) {
      let stepDeg = Math.abs(bearing - prevBearing);
      if (stepDeg > 180) {
        stepDeg = 360 - stepDeg;
      }
      // Accumulate continuous circular sweep (including smooth pass through bottom of circle);
      // ignore sensor micro-jitter (< 2°) and single-frame teleport jumps (> 120°).
      if (stepDeg >= 2 && stepDeg <= 120 && (armElevDeg >= 15 || analysis.movementPhase === 'CIRCLING' || accumulated >= 25)) {
        accumulated += stepDeg;
      } else if (stepDeg < 2 && armElevDeg < 15 && accumulated < 60) {
        accumulated = 0;
      }
    }

    let nextPhase: MovementPhase = prevState.phase;
    let nextAttemptState = prevState.attemptState || 'IDLE';
    let nextRepCount = prevState.repCount;
    let completedRepetition: CompletedRepetitionData | null = null;
    let lastRepTs = prevState.lastCompletedRepTimestampMs;

    if (accumulated >= 330 && !isWithinRepCooldown) {
      nextRepCount = Math.min(targetReps, prevState.repCount + 1);
      nextAttemptState = 'COMPLETED_ACCEPTED';
      completedRepetition = {
        repNo: nextRepCount,
        setNo: prevState.currentSet,
        peakAngleDeg: Math.round(accumulated),
        targetAngleDeg: 360,
        ruleFormScore: 95,
        isAccepted: true,
        violations: [],
      };
      accumulated = 0;
      nextPhase = 'REST';
      lastRepTs = frame.timestampMs;
    } else if (accumulated >= 270) {
      nextPhase = 'ECCENTRIC';
      nextAttemptState = 'IN_PROGRESS';
    } else if (accumulated >= 180) {
      nextPhase = 'PEAK';
      nextAttemptState = 'IN_PROGRESS';
    } else if (accumulated >= 60) {
      nextPhase = 'CONCENTRIC';
      nextAttemptState = 'IN_PROGRESS';
    } else {
      nextPhase = 'REST';
    }

    const activeCueEn =
      nextRepCount >= targetReps
        ? 'Target completed! Great job.'
        : completedRepetition
          ? 'Great circular repetition! Keep the motion smooth.'
          : nextPhase === 'REST'
            ? 'Ready — perform smooth controlled shoulder circles.'
            : `Continue circular motion (${Math.round(accumulated)}° / 360°).`;
    const activeCueUr =
      nextRepCount >= targetReps
        ? 'ہدف مکمل ہو گیا! شاندار کارکردگی۔'
        : completedRepetition
          ? 'بہترین گول حرکت! رفتار متوازن رکھیں۔'
          : nextPhase === 'REST'
            ? 'تیار ہو جائیں — کندھے کو آہستہ گول دائرے میں گھمائیں۔'
            : `گول حرکت جاری رکھیں (${Math.round(accumulated)}° / 360°)۔`;

    return {
      state: {
        ...prevState,
        phase: nextPhase,
        repCount: nextRepCount,
        attemptState: nextAttemptState,
        currentRepPeakAngleDeg: completedRepetition ? 0 : Math.round(accumulated),
        currentRepViolations: [],
        lastMeasuredAngleDeg: Math.round(bearing),
        activeCueEn,
        activeCueUr,
        isPausedByQualityGate: false,
        activeViolations: [],
        activeSide,
        lastCompletedRepTimestampMs: lastRepTs,
        circumductionLastBearingDeg: bearing,
        circumductionAccumulatedDeg: accumulated,
      },
      completedRepetition,
    };
  }

  let measuredExcursionDeg = 0;
  let rawAngleDeg = 0;
  let detectedFrameViolations: MovementRuleViolation[] = [];
  let detectedActiveSide: 'left' | 'right' | 'bilateral' = prevState.activeSide || 'left';
  let customPeakRatio: number | null = null;
  let customStartRatio: number | null = null;

  // =========================================================================
  // EXERCISE-SPECIFIC EVALUATION
  // =========================================================================
  if (exercise.exercise_id === 1) {
    // Shoulder Abduction: Deep clinical kinematics evaluation
    const analysis = evaluateShoulderAbductionFrame(
      frame,
      prevState.currentSet,
      nextAttemptRepNo,
      targetDeg,
    );
    measuredExcursionDeg = analysis.measuredExcursionDeg;
    rawAngleDeg = analysis.rawAbductionAngleDeg;
    detectedFrameViolations = analysis.violations;
    detectedActiveSide = analysis.activeSide;
  } else if (exercise.exercise_id === 2) {
    // Shoulder External Rotation: use existing analyzer outward forearm angle & phases
    const analysis = analyzeShoulderExternalRotationFrame(frame, {
      protocol: shoulderExternalRotationProtocol,
    });
    if (!analysis.isReliable || analysis.primaryAngleDeg === null) {
      return {
        state: {
          ...prevState,
          isPausedByQualityGate: true,
          activeCueEn: 'Required joints temporarily occluded — pausing assessment.',
          activeCueUr: 'اہم جوڑ واضح نہیں ہیں — تشخیص عارضی طور پر روک دی گئی ہے۔',
          activeViolations: [],
        },
        completedRepetition: null,
      };
    }
    measuredExcursionDeg = analysis.primaryAngleDeg;
    rawAngleDeg = analysis.primaryAngleDeg;
    detectedActiveSide =
      analysis.activeSide === 'axial' ? 'left' : analysis.activeSide;
    customStartRatio = 0.25;
    customPeakRatio = 0.60;
  } else if (exercise.exercise_id === 5) {
    // Hip Flexion (supine or standing): use rotation-invariant existing Hip Flexion analyzer
    const analysis = analyzeHipFlexionFrame(frame, {
      protocol: hipFlexionProtocol,
    });
    if (!analysis.isReliable || analysis.primaryAngleDeg === null) {
      return {
        state: {
          ...prevState,
          isPausedByQualityGate: true,
          activeCueEn: 'Required joints temporarily occluded — pausing assessment.',
          activeCueUr: 'اہم جوڑ واضح نہیں ہیں — تشخیص عارضی طور پر روک دی گئی ہے۔',
          activeViolations: [],
        },
        completedRepetition: null,
      };
    }
    measuredExcursionDeg = analysis.primaryAngleDeg;
    rawAngleDeg = 180 - analysis.primaryAngleDeg;
    detectedActiveSide =
      analysis.activeSide === 'right' ? 'right' : 'left';
    customStartRatio = 0.22;
    customPeakRatio = 0.55;
  } else if (exercise.exercise_id === 10) {
    // Lumbar Flexion (supine or standing): use rotation-invariant existing Lumbar Flexion analyzer
    const analysis = analyzeLumbarFlexionFrame(frame, {
      protocol: lumbarFlexionProtocol,
    });
    if (!analysis.isReliable || analysis.primaryAngleDeg === null) {
      return {
        state: {
          ...prevState,
          isPausedByQualityGate: true,
          activeCueEn: 'Required joints temporarily occluded — pausing assessment.',
          activeCueUr: 'اہم جوڑ واضح نہیں ہیں — تشخیص عارضی طور پر روک دی گئی ہے۔',
          activeViolations: [],
        },
        completedRepetition: null,
      };
    }
    measuredExcursionDeg = analysis.primaryAngleDeg;
    rawAngleDeg = 180 - analysis.primaryAngleDeg;
    detectedActiveSide = 'bilateral';
    customStartRatio = 0.22;
    customPeakRatio = 0.55;
  } else {
    // General / Leg / Trunk exercise evaluation
    const [jointAName, vertexBName, jointCName] = exercise.primary_angle_joints;
    const pointA = frame.joints[jointAName];
    const vertexB = frame.joints[vertexBName];
    const pointC = frame.joints[jointCName];

    if (
      !pointA ||
      !vertexB ||
      !pointC ||
      pointA.isMissing ||
      vertexB.isMissing ||
      pointC.isMissing
    ) {
      return {
        state: {
          ...prevState,
          isPausedByQualityGate: true,
          activeCueEn: 'Required joints temporarily occluded — pausing assessment.',
          activeCueUr: 'اہم جوڑ واضح نہیں ہیں — تشخیص عارضی طور پر روک دی گئی ہے۔',
          activeViolations: [],
        },
        completedRepetition: null,
      };
    }

    rawAngleDeg = calculateJointAngleDeg(pointA, vertexB, pointC);

    const isFlexionFromExtended = exercise.rest_threshold_deg > 120;
    const isPelvicHorizontalBaseline =
      exercise.exercise_id === 6 ||
      (jointAName.includes('hip') && vertexBName.includes('hip') && jointCName.includes('ankle'));

    if (isFlexionFromExtended) {
      measuredExcursionDeg = Math.max(0, 180 - rawAngleDeg);
    } else if (isPelvicHorizontalBaseline) {
      measuredExcursionDeg = Math.max(0, rawAngleDeg - 88);
    } else {
      measuredExcursionDeg = Math.max(0, rawAngleDeg - 16);
    }

    // 1. Trunk lateral lean check
    const trunkLean = calculateTrunkLeanDeg(frame.joints);
    if (exercise.exercise_id !== 11 && trunkLean.angleDeg > 12) {
      const dirEn = trunkLean.direction === 'right' ? 'right' : 'left';
      const dirUr = trunkLean.direction === 'right' ? 'دائیں' : 'بائیں';
      detectedFrameViolations.push({
        code: 'TRUNK_LEAN',
        title_en: `Trunk leaned ${dirEn}`,
        title_ur: `دھڑ ${dirUr} طرف جھک گیا`,
        cue_en: 'Avoid leaning your body to the side; keep your trunk upright.',
        cue_ur: 'جسم کو سائیڈ میں جھکانے سے گریز کریں؛ دھڑ سیدھا رکھیں۔',
        severity: 'Needs focus',
        set_no: prevState.currentSet,
        rep_no: nextAttemptRepNo,
        timestamp_ms: frame.timestampMs,
        measured_angle_deg: trunkLean.angleDeg,
        target_angle_deg: 0,
        affectedJoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'],
        affectedBones: [
          ['left_shoulder', 'right_shoulder'],
          ['left_shoulder', 'left_hip'],
          ['right_shoulder', 'right_hip'],
          ['left_hip', 'right_hip'],
        ],
      });
    }

    // 2. Knee alignment for lower-limb exercises
    if (exercise.target_area === 'Hip and lower limb') {
      if (
        !frame.joints.left_hip.isMissing &&
        !frame.joints.left_knee.isMissing &&
        !frame.joints.left_ankle.isMissing
      ) {
        const kneeAngle = calculateJointAngleDeg(
          frame.joints.left_hip,
          frame.joints.left_knee,
          frame.joints.left_ankle,
        );
        if (exercise.exercise_id === 6 && kneeAngle < 160) {
          detectedFrameViolations.push({
            code: 'KNEE_BENT_INWARD',
            title_en: 'Left knee bent inward',
            title_ur: 'بایاں گھٹنا اندر کی طرف مڑا ہوا',
            cue_en: 'Keep your knee straight.',
            cue_ur: 'گھٹنا سیدھا رکھیں۔',
            severity: 'Needs focus',
            set_no: prevState.currentSet,
            rep_no: nextAttemptRepNo,
            timestamp_ms: frame.timestampMs,
            measured_angle_deg: kneeAngle,
            target_angle_deg: 175,
            affectedJoints: ['left_hip', 'left_knee', 'left_ankle'],
            affectedBones: [
              ['left_hip', 'left_knee'],
              ['left_knee', 'left_ankle'],
            ],
          });
        }
      }
    }
  }

  // Accumulate distinct violations detected during this ongoing repetition
  const updatedRepViolations = [...prevState.currentRepViolations];
  for (const v of detectedFrameViolations) {
    if (!updatedRepViolations.some(existing => existing.code === v.code)) {
      updatedRepViolations.push(v);
    }
  }

  // Finite State Machine Thresholds with Hysteresis
  // Start threshold requires intentional movement (>= 25% of target or min 18°, or analyzer-specific ratio)
  const startThreshold = Math.max(
    customStartRatio !== null ? 15 : 18,
    Math.round(targetDeg * (customStartRatio ?? 0.25)),
  );
  // Peak threshold requires reaching prescribed target ratio (78% default; analyzer-calibrated for MobiPhysio exercises)
  const peakThreshold = Math.max(
    25,
    Math.round(targetDeg * (customPeakRatio ?? 0.78)),
  );
  // Rest return threshold requires returning within 22° of baseline rest
  const restReturnThreshold = Math.min(22, Math.max(10, Math.round(targetDeg * 0.22)));

  let nextPhase: MovementPhase = prevState.phase;
  let nextAttemptState = prevState.attemptState || 'IDLE';
  let peakAngle = Math.max(prevState.currentRepPeakAngleDeg, measuredExcursionDeg);
  let completedRepetition: CompletedRepetitionData | null = null;
  let nextRepCount = prevState.repCount;
  let nextRejectedCount = prevState.rejectedCount || 0;
  let allViolations = [...prevState.allViolations];
  let nextLastRepTs = prevState.lastCompletedRepTimestampMs;

  // =========================================================================
  // FSM REPETITION PHASE & ACCEPTANCE LOGIC
  // =========================================================================
  if (prevState.phase === 'REST') {
    if (measuredExcursionDeg >= startThreshold) {
      nextPhase = 'CONCENTRIC';
      nextAttemptState = 'IN_PROGRESS';
      peakAngle = measuredExcursionDeg;
    }
  } else if (prevState.phase === 'CONCENTRIC') {
    if (measuredExcursionDeg >= peakThreshold) {
      nextPhase = 'PEAK';
    } else if (measuredExcursionDeg <= restReturnThreshold) {
      // Returned to rest without reaching peak threshold (Incomplete ROM)
      if (peakAngle >= startThreshold) {
        const incompleteViolation: MovementRuleViolation = {
          code: 'INCOMPLETE_ROM',
          title_en: 'Incomplete range of motion',
          title_ur: 'حرکت کی نامکمل حد',
          cue_en:
            exercise.exercise_id === 1
              ? 'Raise your arm slightly higher toward shoulder height.'
              : 'Move a little further toward your prescribed target range.',
          cue_ur:
            exercise.exercise_id === 1
              ? 'اپنا بازو تھوڑا اور اوپر کندھے کی اونچائی تک اٹھائیں۔'
              : 'مقررہ ہدف تک تھوڑا اور حرکت کریں۔',
          severity: 'Needs focus',
          set_no: prevState.currentSet,
          rep_no: nextAttemptRepNo,
          timestamp_ms: frame.timestampMs,
          measured_angle_deg: peakAngle,
          target_angle_deg: targetDeg,
          affectedJoints:
            detectedActiveSide === 'right'
              ? ['right_shoulder', 'right_elbow', 'right_wrist']
              : ['left_shoulder', 'left_elbow', 'left_wrist'],
          affectedBones:
            detectedActiveSide === 'right'
              ? [['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist']]
              : [['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist']],
        };

        if (!updatedRepViolations.some(v => v.code === 'INCOMPLETE_ROM')) {
          updatedRepViolations.push(incompleteViolation);
        }

        // REJECT THE REPETITION: Do NOT increment repCount!
        nextRejectedCount += 1;
        nextAttemptState = 'COMPLETED_REJECTED';

        completedRepetition = {
          repNo: nextAttemptRepNo,
          setNo: prevState.currentSet,
          peakAngleDeg: peakAngle,
          targetAngleDeg: targetDeg,
          ruleFormScore: Math.max(35, Math.min(65, Math.round((peakAngle / targetDeg) * 100) - 20)),
          isAccepted: false,
          rejectionReasonEn: 'Incomplete range of motion',
          rejectionReasonUr: 'حرکت کی نامکمل حد',
          violations: updatedRepViolations,
        };
        allViolations = [...allViolations, ...updatedRepViolations];
      }
      nextPhase = 'REST';
      peakAngle = 0;
    }
  } else if (prevState.phase === 'PEAK') {
    if (measuredExcursionDeg < peakThreshold - 6) {
      nextPhase = 'ECCENTRIC';
    }
  } else if (prevState.phase === 'ECCENTRIC') {
    if (measuredExcursionDeg <= restReturnThreshold) {
      // Returned to baseline rest from peak phase
      // Guard against rapid duplicate repetition triggers on noisy boundary frames
      if (!isWithinRepCooldown) {
        // Strict Repetition Acceptance: Check if any form violations occurred
        const hasFormViolations = updatedRepViolations.length > 0;

        if (!hasFormViolations) {
          // ACCEPTED REPETITION!
          nextRepCount = Math.min(targetReps, prevState.repCount + 1);
          nextAttemptState = 'COMPLETED_ACCEPTED';
          const romRatio = Math.min(1, peakAngle / Math.max(1, targetDeg));
          const ruleFormScore = Math.max(90, Math.min(100, Math.round(romRatio * 100)));

          completedRepetition = {
            repNo: nextRepCount,
            setNo: prevState.currentSet,
            peakAngleDeg: peakAngle,
            targetAngleDeg: targetDeg,
            ruleFormScore,
            isAccepted: true,
            violations: [],
          };
          nextLastRepTs = frame.timestampMs;
        } else {
          // REJECTED REPETITION! (Had form errors like bent elbow, shoulder hiking, trunk lean)
          // DO NOT increment accepted repCount!
          nextRejectedCount += 1;
          nextAttemptState = 'COMPLETED_REJECTED';
          const primaryViolation = updatedRepViolations[0];
          const ruleFormScore = Math.max(
            40,
            Math.min(65, 80 - updatedRepViolations.length * 12),
          );

          completedRepetition = {
            repNo: nextAttemptRepNo,
            setNo: prevState.currentSet,
            peakAngleDeg: peakAngle,
            targetAngleDeg: targetDeg,
            ruleFormScore,
            isAccepted: false,
            rejectionReasonEn: primaryViolation.title_en,
            rejectionReasonUr: primaryViolation.title_ur,
            violations: updatedRepViolations,
          };
          allViolations = [...allViolations, ...updatedRepViolations];
          nextLastRepTs = frame.timestampMs;
        }
      }

      nextPhase = 'REST';
      peakAngle = 0;
    }
  }

  // =========================================================================
  // ACTIONABLE BILINGUAL AI COACH CUE GENERATION
  // =========================================================================
  let activeCueEn = 'Stand steady — ready when you are.';
  let activeCueUr = 'متوازن رہیں — جب تیار ہوں حرکت شروع کریں۔';

  if (nextRepCount >= targetReps) {
    activeCueEn = 'Target completed! Great job.';
    activeCueUr = 'ہدف مکمل ہو گیا! شاندار کارکردگی۔';
  } else if (detectedFrameViolations.length > 0) {
    // Immediate actionable feedback for active form violation
    activeCueEn = detectedFrameViolations[0].cue_en;
    activeCueUr = detectedFrameViolations[0].cue_ur;
  } else if (completedRepetition && !completedRepetition.isAccepted) {
    // Clear notification when repetition attempt was rejected
    const reasonCueEn = completedRepetition.violations[0]?.cue_en || 'Please maintain correct form.';
    const reasonCueUr = completedRepetition.violations[0]?.cue_ur || 'براہ کرم صحیح فارم برقرار رکھیں۔';
    activeCueEn = `Attempt not counted: ${reasonCueEn}`;
    activeCueUr = `کوشش شمار نہیں ہوئی: ${reasonCueUr}`;
  } else if (completedRepetition && completedRepetition.isAccepted) {
    activeCueEn = 'Great repetition! Form was smooth and controlled.';
    activeCueUr = 'بہترین! حرکت متوازن اور درست تھی۔';
  } else if (nextPhase === 'CONCENTRIC') {
    if (exercise.exercise_id === 1) {
      activeCueEn = `Raise smoothly toward shoulder height (${measuredExcursionDeg}° / ${targetDeg}°).`;
      activeCueUr = `کندھے کی اونچائی تک آہستہ بازو اٹھائیں (${measuredExcursionDeg}° / ${targetDeg}°)۔`;
    } else {
      activeCueEn = `Move steadily toward your ${targetDeg}° target (${measuredExcursionDeg}°).`;
      activeCueUr = `اپنے ${targetDeg}° ہدف کی طرف حرکت جاری رکھیں (${measuredExcursionDeg}°)۔`;
    }
  } else if (nextPhase === 'PEAK') {
    activeCueEn = 'Target reached — hold briefly and return slowly.';
    activeCueUr = 'ہدف مکمل ہوا — تھوڑا رکیں اور آہستہ واپس آئیں۔';
  } else if (nextPhase === 'ECCENTRIC') {
    activeCueEn = 'Control your arm while returning to the starting position.';
    activeCueUr = 'واپس آتے وقت بازو پر قابو رکھیں۔';
  }

  return {
    state: {
      phase: nextPhase,
      repCount: nextRepCount,
      rejectedCount: nextRejectedCount,
      attemptState: nextAttemptState,
      currentSet: prevState.currentSet,
      currentRepPeakAngleDeg: completedRepetition ? 0 : peakAngle,
      currentRepViolations: completedRepetition ? [] : updatedRepViolations,
      allViolations,
      lastMeasuredAngleDeg: measuredExcursionDeg,
      activeCueEn,
      activeCueUr,
      isPausedByQualityGate: false,
      activeViolations: detectedFrameViolations,
      activeSide: detectedActiveSide,
      lastCompletedRepTimestampMs: nextLastRepTs,
    },
    completedRepetition,
  };
}
