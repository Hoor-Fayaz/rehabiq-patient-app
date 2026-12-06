import {
  AnatomicalSide,
  PrescribedLaterality,
} from '../../types';

export type LateralityMode = 'single-limb' | 'bilateral';

export interface ExerciseLateralityPolicy {
  mode: LateralityMode;
  /** A therapist must prescribe/select a side for this exercise when assignment is legacy. */
  requiresTherapistSide: boolean;
  /** Inherent two-sided movements never use a single-limb working side. */
  forceBilateral: boolean;
}

/** Policies for the 8 supported clinical exercises. */
export const EXERCISE_LATERALITY_POLICIES: Readonly<Record<number, ExerciseLateralityPolicy>> = {
  1: { mode: 'bilateral', requiresTherapistSide: false, forceBilateral: false }, // Shoulder Abduction
  2: { mode: 'single-limb', requiresTherapistSide: true, forceBilateral: false }, // Shoulder External Rotation
  3: { mode: 'single-limb', requiresTherapistSide: true, forceBilateral: false }, // Shoulder Circumduction uses one prescribed arm per block
  5: { mode: 'single-limb', requiresTherapistSide: true, forceBilateral: false }, // Hip Flexion
  6: { mode: 'single-limb', requiresTherapistSide: true, forceBilateral: false }, // Leg Abduction
  7: { mode: 'bilateral', requiresTherapistSide: false, forceBilateral: true }, // Squat
  9: { mode: 'single-limb', requiresTherapistSide: true, forceBilateral: false }, // Forward Lunge
  10: { mode: 'bilateral', requiresTherapistSide: false, forceBilateral: true }, // Lumbar Flexion
};

export interface WorkingSideLock {
  readonly exerciseId: number;
  readonly prescribedLaterality: PrescribedLaterality | null;
  readonly selectedWorkingSide: AnatomicalSide;
  readonly lockedWorkingSide: AnatomicalSide;
  readonly status: 'LOCKED';
}

export function getExerciseLateralityPolicy(exerciseId: number): ExerciseLateralityPolicy {
  return EXERCISE_LATERALITY_POLICIES[exerciseId] ?? {
    mode: 'bilateral',
    requiresTherapistSide: false,
    forceBilateral: true,
  };
}

/**
 * Returns whether an exercise targets the upper limb ('arm') or lower limb ('leg').
 * Used for bilingual AI Coach announcements and active-side UI labels.
 */
export function getExerciseLimbCategory(exerciseId: number): 'arm' | 'leg' {
  return [1, 2, 3].includes(exerciseId) ? 'arm' : 'leg';
}

/**
 * Returns true when an exercise supports LEFT / RIGHT / BOTH selection.
 * Inherently bilateral exercises (Squat #7, Lumbar Flexion #10, Trunk #11/#12) return false.
 */
export function supportsThreeWaySideSelection(exerciseId: number): boolean {
  const policy = getExerciseLateralityPolicy(exerciseId);
  return !policy.forceBilateral;
}

export function sideForPrescription(
  laterality: PrescribedLaterality | null | undefined,
): AnatomicalSide | null {
  if (laterality === 'LEFT_ONLY') return 'left';
  if (laterality === 'RIGHT_ONLY') return 'right';
  return null;
}

/**
 * Normalizes UI/API laterality inputs (`LEFT`, `RIGHT`, `BOTH`, `LEFT_ONLY`,
 * `RIGHT_ONLY`, `BILATERAL`) to the canonical `PrescribedLaterality` enum.
 */
export function normalizeLateralitySelection(
  input: string | null | undefined,
): PrescribedLaterality | null {
  if (!input) return null;
  const upper = input.trim().toUpperCase();
  if (
    upper === 'LEFT' ||
    upper === 'LEFT_ONLY' ||
    upper === 'LEFT_SIDE' ||
    upper === 'LEFT (UNILATERAL)'
  ) {
    return 'LEFT_ONLY';
  }
  if (
    upper === 'RIGHT' ||
    upper === 'RIGHT_ONLY' ||
    upper === 'RIGHT_SIDE' ||
    upper === 'RIGHT (UNILATERAL)'
  ) {
    return 'RIGHT_ONLY';
  }
  if (
    upper === 'BOTH' ||
    upper === 'BOTH_SIDES' ||
    upper === 'BILATERAL' ||
    upper === 'BOTH (BILATERAL)'
  ) {
    return 'BILATERAL';
  }
  return null;
}

/**
 * Returns true when an exercise supports LEFT / RIGHT / BOTH sequential side selection.
 * Inherently bilateral exercises (Squat #7, Lumbar Flexion #10, Trunk Bending #11,
 * Trunk Rotation #12) return false and never prompt for side selection.
 */
export function supportsSideSelection(exerciseId: number): boolean {
  const policy = getExerciseLateralityPolicy(exerciseId);
  return policy.mode === 'single-limb' && !policy.forceBilateral;
}

export interface ResolvedSessionLaterality {
  readonly exerciseId: number;
  readonly isInherentlyBilateral: boolean;
  readonly normalizedLaterality: PrescribedLaterality | null;
  readonly mode:
    | 'LEFT_ONLY'
    | 'RIGHT_ONLY'
    | 'SEQUENTIAL_BILATERAL'
    | 'SIMULTANEOUS_BILATERAL';
  readonly initialWorkingSide: AnatomicalSide | null;
  readonly isValid: boolean;
  readonly errorCode: 'MISSING_LATERALITY' | 'INVALID_LATERALITY' | null;
}

/**
 * Authoritatively resolves session laterality directly from the therapist's
 * assignment without prompting the patient to choose a side.
 *
 * - Inherently bilateral exercises (#1, #7, #10) always run in SIMULTANEOUS_BILATERAL.
 * - Single-limb exercises (#2, #3, #5, #6, #9):
 *   - LEFT / LEFT_ONLY -> LEFT_ONLY (starts left)
 *   - RIGHT / RIGHT_ONLY -> RIGHT_ONLY (starts right)
 *   - BOTH / BOTH_SIDES / BILATERAL -> SEQUENTIAL_BILATERAL (starts left, auto-transitions to right)
 *   - Missing or invalid -> explicitly marked invalid (never silently defaults to BOTH).
 */
export function resolveAuthoritativeSessionLaterality(
  exerciseId: number,
  rawLaterality: string | PrescribedLaterality | null | undefined,
): ResolvedSessionLaterality {
  const policy = getExerciseLateralityPolicy(exerciseId);
  if (policy.mode === 'bilateral' || policy.forceBilateral) {
    return Object.freeze({
      exerciseId,
      isInherentlyBilateral: true,
      normalizedLaterality: 'BILATERAL',
      mode: 'SIMULTANEOUS_BILATERAL',
      initialWorkingSide: 'bilateral',
      isValid: true,
      errorCode: null,
    });
  }

  if (rawLaterality == null || String(rawLaterality).trim() === '') {
    return Object.freeze({
      exerciseId,
      isInherentlyBilateral: false,
      normalizedLaterality: null,
      mode: 'LEFT_ONLY',
      initialWorkingSide: null,
      isValid: false,
      errorCode: 'MISSING_LATERALITY',
    });
  }

  const normalized = normalizeLateralitySelection(String(rawLaterality));
  if (!normalized) {
    return Object.freeze({
      exerciseId,
      isInherentlyBilateral: false,
      normalizedLaterality: null,
      mode: 'LEFT_ONLY',
      initialWorkingSide: null,
      isValid: false,
      errorCode: 'INVALID_LATERALITY',
    });
  }

  if (normalized === 'LEFT_ONLY') {
    return Object.freeze({
      exerciseId,
      isInherentlyBilateral: false,
      normalizedLaterality: 'LEFT_ONLY',
      mode: 'LEFT_ONLY',
      initialWorkingSide: 'left',
      isValid: true,
      errorCode: null,
    });
  }

  if (normalized === 'RIGHT_ONLY') {
    return Object.freeze({
      exerciseId,
      isInherentlyBilateral: false,
      normalizedLaterality: 'RIGHT_ONLY',
      mode: 'RIGHT_ONLY',
      initialWorkingSide: 'right',
      isValid: true,
      errorCode: null,
    });
  }

  return Object.freeze({
    exerciseId,
    isInherentlyBilateral: false,
    normalizedLaterality: 'BILATERAL',
    mode: 'SEQUENTIAL_BILATERAL',
    initialWorkingSide: 'left',
    isValid: true,
    errorCode: null,
  });
}

/**
 * Build a one-way lock for an exercise block. A missing legacy prescription never
 * guesses a limb; the caller must collect and confirm an explicit side first.
 */
export function createWorkingSideLock(params: {
  exerciseId: number;
  prescribedLaterality?: PrescribedLaterality | null;
  selectedWorkingSide?: AnatomicalSide | null;
}): WorkingSideLock | null {
  const policy = getExerciseLateralityPolicy(params.exerciseId);
  const prescribed = params.prescribedLaterality ?? null;
  if (policy.mode === 'bilateral' || policy.forceBilateral) {
    return Object.freeze({
      exerciseId: params.exerciseId,
      prescribedLaterality: prescribed,
      selectedWorkingSide: 'bilateral',
      lockedWorkingSide: 'bilateral',
      status: 'LOCKED',
    });
  }

  if (prescribed === 'LEFT_ONLY' && params.selectedWorkingSide !== 'left') return null;
  if (prescribed === 'RIGHT_ONLY' && params.selectedWorkingSide !== 'right') return null;
  const side = prescribed === 'BILATERAL'
    ? params.selectedWorkingSide
    : (params.selectedWorkingSide ?? sideForPrescription(prescribed));
  if (side !== 'left' && side !== 'right') return null;

  return Object.freeze({
    exerciseId: params.exerciseId,
    prescribedLaterality: prescribed,
    selectedWorkingSide: side,
    lockedWorkingSide: side,
    status: 'LOCKED',
  });
}

export function isSideAllowedByPrescription(
  laterality: PrescribedLaterality | null | undefined,
  side: AnatomicalSide,
): boolean {
  if (side === 'bilateral') return laterality === 'BILATERAL' || laterality == null;
  return laterality == null || laterality === 'BILATERAL' ||
    (laterality === 'LEFT_ONLY' && side === 'left') ||
    (laterality === 'RIGHT_ONLY' && side === 'right');
}
