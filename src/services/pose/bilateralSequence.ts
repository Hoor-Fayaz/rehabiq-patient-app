import { AnatomicalSide, PrescribedLaterality, SupportedLanguage } from '../../types';
import { enStrings } from '../../localization/en/strings';
import { urStrings } from '../../localization/ur/strings';
import { getExerciseLateralityPolicy } from './laterality';

/**
 * Sequential bilateral workflow (LEFT → RIGHT → SET COMPLETE → next set LEFT …).
 *
 * Pure, side-effect-free state machine. It never inspects pose frames: the caller feeds it
 * only ACCEPTED repetitions already attributed to the anatomical locked side, so the
 * opposite side can never advance the active block.
 */
export type SequentialSide = 'left' | 'right';

export type BilateralSequencePhase = 'ACTIVE' | 'SIDE_TRANSITION' | 'COMPLETE';

export type BilateralSequenceEventKind =
  | 'SEQUENCE_STARTED'
  | 'LEFT_COMPLETE_SWITCH_RIGHT'
  | 'SET_COMPLETE_NEXT_SET_LEFT'
  | 'ALL_SETS_COMPLETE';

export interface BilateralSequenceEvent {
  kind: BilateralSequenceEventKind;
  setNo: number;
  /** Side that is (or becomes) active after the event. */
  nextSide: SequentialSide | null;
  /** Side that just finished (when applicable). */
  completedSide: SequentialSide | null;
}

export interface BilateralSequenceState {
  readonly totalSets: number;
  readonly repsPerSide: number;
  readonly currentSet: number;
  readonly activeSide: SequentialSide;
  readonly phase: BilateralSequencePhase;
  /** Accepted reps per set, indexed by set number - 1. */
  readonly leftReps: readonly number[];
  readonly rightReps: readonly number[];
  /** Form score accumulators for independent per-side means. */
  readonly leftScoreSum: number;
  readonly leftScoreCount: number;
  readonly rightScoreSum: number;
  readonly rightScoreCount: number;
  /** Side-complete flags per set (set stays incomplete until BOTH are true). */
  readonly leftDone: readonly boolean[];
  readonly rightDone: readonly boolean[];
  readonly completedSets: number;
  /** Pending transition (set while phase === 'SIDE_TRANSITION'). */
  readonly pendingNextSide: SequentialSide | null;
  readonly pendingNextSet: number | null;
}

export function isSequentialBilateralApplicable(
  exerciseId: number,
  laterality: PrescribedLaterality | null | undefined,
): boolean {
  if (laterality !== 'BILATERAL') return false;
  const policy = getExerciseLateralityPolicy(exerciseId);
  // Inherently bilateral movements (Squat, Lumbar Flexion, …) never use side sequencing.
  return policy.mode === 'single-limb' && !policy.forceBilateral;
}

export function createBilateralSequence(params: {
  totalSets: number;
  repsPerSide: number;
}): BilateralSequenceState {
  const totalSets = Math.max(1, Math.floor(params.totalSets));
  const repsPerSide = Math.max(1, Math.floor(params.repsPerSide));
  const zeros = Array.from({ length: totalSets }, () => 0);
  const falses = Array.from({ length: totalSets }, () => false);
  return Object.freeze({
    totalSets,
    repsPerSide,
    currentSet: 1,
    activeSide: 'left',
    phase: 'ACTIVE',
    leftReps: zeros,
    rightReps: zeros,
    leftScoreSum: 0,
    leftScoreCount: 0,
    rightScoreSum: 0,
    rightScoreCount: 0,
    leftDone: falses,
    rightDone: falses,
    completedSets: 0,
    pendingNextSide: null,
    pendingNextSet: null,
  });
}

export function startEvent(state: BilateralSequenceState): BilateralSequenceEvent {
  return {
    kind: 'SEQUENCE_STARTED',
    setNo: state.currentSet,
    nextSide: state.activeSide,
    completedSide: null,
  };
}

export interface RecordRepResult {
  state: BilateralSequenceState;
  event: BilateralSequenceEvent | null;
  /** True when the rep was applied to the active block. */
  applied: boolean;
}

/**
 * Records ONE accepted repetition for `side`. Ignored (applied=false) when the side is not
 * the active side, when a transition is pending (prevents duplicate reps during the
 * hand-over), or once the sequence is complete.
 */
export function recordAcceptedRep(
  state: BilateralSequenceState,
  side: SequentialSide,
  formScore: number | null,
): RecordRepResult {
  if (state.phase !== 'ACTIVE' || side !== state.activeSide) {
    return { state, event: null, applied: false };
  }
  const idx = state.currentSet - 1;
  const arr = side === 'left' ? [...state.leftReps] : [...state.rightReps];
  if (arr[idx] >= state.repsPerSide) {
    return { state, event: null, applied: false };
  }
  arr[idx] += 1;
  const hasScore = typeof formScore === 'number' && Number.isFinite(formScore);
  let next: BilateralSequenceState = {
    ...state,
    leftReps: side === 'left' ? arr : state.leftReps,
    rightReps: side === 'right' ? arr : state.rightReps,
    leftScoreSum: state.leftScoreSum + (side === 'left' && hasScore ? (formScore as number) : 0),
    leftScoreCount: state.leftScoreCount + (side === 'left' && hasScore ? 1 : 0),
    rightScoreSum: state.rightScoreSum + (side === 'right' && hasScore ? (formScore as number) : 0),
    rightScoreCount: state.rightScoreCount + (side === 'right' && hasScore ? 1 : 0),
  };
  if (arr[idx] < state.repsPerSide) {
    return { state: Object.freeze(next), event: null, applied: true };
  }

  if (side === 'left') {
    const leftDone = [...state.leftDone];
    leftDone[idx] = true;
    next = {
      ...next,
      leftDone,
      phase: 'SIDE_TRANSITION',
      pendingNextSide: 'right',
      pendingNextSet: state.currentSet,
    };
    return {
      state: Object.freeze(next),
      applied: true,
      event: {
        kind: 'LEFT_COMPLETE_SWITCH_RIGHT',
        setNo: state.currentSet,
        nextSide: 'right',
        completedSide: 'left',
      },
    };
  }

  // Right side finished: the set completes ONLY now (both sides done).
  const rightDone = [...state.rightDone];
  rightDone[idx] = true;
  const completedSets = state.completedSets + 1;
  if (state.currentSet >= state.totalSets) {
    next = {
      ...next,
      rightDone,
      completedSets,
      phase: 'COMPLETE',
      pendingNextSide: null,
      pendingNextSet: null,
    };
    return {
      state: Object.freeze(next),
      applied: true,
      event: {
        kind: 'ALL_SETS_COMPLETE',
        setNo: state.currentSet,
        nextSide: null,
        completedSide: 'right',
      },
    };
  }
  next = {
    ...next,
    rightDone,
    completedSets,
    phase: 'SIDE_TRANSITION',
    pendingNextSide: 'left',
    pendingNextSet: state.currentSet + 1,
  };
  return {
    state: Object.freeze(next),
    applied: true,
    event: {
      kind: 'SET_COMPLETE_NEXT_SET_LEFT',
      setNo: state.currentSet,
      nextSide: 'left',
      completedSide: 'right',
    },
  };
}

/** Finishes a pending hand-over and activates the next block (idempotent when not pending). */
export function completeTransition(state: BilateralSequenceState): BilateralSequenceState {
  if (state.phase !== 'SIDE_TRANSITION' || !state.pendingNextSide || !state.pendingNextSet) {
    return state;
  }
  return Object.freeze({
    ...state,
    phase: 'ACTIVE',
    activeSide: state.pendingNextSide,
    currentSet: state.pendingNextSet,
    pendingNextSide: null,
    pendingNextSet: null,
  });
}

export interface BilateralSideProgress {
  side: SequentialSide;
  reps: number;
  target: number;
  status: 'completed' | 'in_progress' | 'waiting';
}

export function getSideProgress(
  state: BilateralSequenceState,
  side: SequentialSide,
): BilateralSideProgress {
  const idx = state.currentSet - 1;
  const reps = (side === 'left' ? state.leftReps : state.rightReps)[idx] ?? 0;
  const done = (side === 'left' ? state.leftDone : state.rightDone)[idx] === true;
  const isActive = state.phase === 'ACTIVE' && state.activeSide === side;
  const status: BilateralSideProgress['status'] = done
    ? 'completed'
    : isActive || reps > 0
      ? 'in_progress'
      : 'waiting';
  return { side, reps, target: state.repsPerSide, status };
}

export function isSetComplete(state: BilateralSequenceState, setNo: number): boolean {
  const i = setNo - 1;
  return state.leftDone[i] === true && state.rightDone[i] === true;
}

export function getBilateralTotals(state: BilateralSequenceState) {
  const leftTotal = state.leftReps.reduce((a, b) => a + b, 0);
  const rightTotal = state.rightReps.reduce((a, b) => a + b, 0);
  const target = state.totalSets * state.repsPerSide * 2;
  return {
    leftReps: leftTotal,
    rightReps: rightTotal,
    leftMeanFormScore:
      state.leftScoreCount > 0 ? Math.round(state.leftScoreSum / state.leftScoreCount) : null,
    rightMeanFormScore:
      state.rightScoreCount > 0 ? Math.round(state.rightScoreSum / state.rightScoreCount) : null,
    completedSets: state.completedSets,
    overallCompletionPct: Math.min(100, Math.round(((leftTotal + rightTotal) / target) * 100)),
  };
}

// -----------------------------------------------------------------------------
// Announcements — resolved via the app's localization tables (never hardcoded in UI)
// -----------------------------------------------------------------------------

function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

export interface BilateralAnnouncement {
  en: string;
  ur: string;
  /** Text in the user's selected language. */
  text: string;
}

export function buildBilateralAnnouncement(
  event: BilateralSequenceEvent,
  exerciseId: number,
  language: SupportedLanguage,
): BilateralAnnouncement {
  const isArm = [2, 3].includes(exerciseId);
  const build = (s: typeof enStrings.bilateral | typeof urStrings.bilateral) => {
    switch (event.kind) {
      case 'SEQUENCE_STARTED':
        return isArm ? s.coachStartLeftArm : s.coachStartLeftLeg;
      case 'LEFT_COMPLETE_SWITCH_RIGHT':
        return isArm ? s.coachLeftCompleteSwitchRightArm : s.coachLeftCompleteSwitchRightLeg;
      case 'SET_COMPLETE_NEXT_SET_LEFT':
        return (
          fmt(s.coachRightCompleteSetDone, { set: event.setNo }) +
          ' ' +
          fmt(isArm ? s.coachBeginNextSetLeftArm : s.coachBeginNextSetLeftLeg, {
            set: event.setNo + 1,
          })
        );
      case 'ALL_SETS_COMPLETE':
      default:
        return s.coachAllSetsComplete;
    }
  };
  const en = build(enStrings.bilateral);
  const ur = build(urStrings.bilateral);
  return { en, ur, text: language === 'ur' ? ur : en };
}

export type { AnatomicalSide };
