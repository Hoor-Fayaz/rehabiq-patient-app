import { hipFlexionProtocol } from './hipFlexionProtocol';
import { lumbarFlexionProtocol } from './lumbarFlexionProtocol';
import { shoulderAbductionProtocol } from './shoulderAbductionProtocol';
import { shoulderCircumductionProtocol } from './shoulderCircumductionProtocol';
import { shoulderExternalRotationProtocol } from './shoulderExternalRotationProtocol';
import { legAbductionProtocol } from './legAbductionProtocol';
import { squatProtocol } from './squatProtocol';
import { forwardLungeProtocol } from './forwardLungeProtocol';
import {
  ExerciseProtocol,
  ExerciseProtocolRule,
  TherapistProtocolApprovalPayload,
} from './types';

export * from './types';
export {
  hipFlexionProtocol,
  lumbarFlexionProtocol,
  shoulderAbductionProtocol,
  shoulderCircumductionProtocol,
  shoulderExternalRotationProtocol,
  legAbductionProtocol,
  squatProtocol,
  forwardLungeProtocol,
};

export const MOBIPHYSIO_EXERCISE_PROTOCOLS: readonly ExerciseProtocol[] = [
  hipFlexionProtocol,
  lumbarFlexionProtocol,
  shoulderAbductionProtocol,
  shoulderCircumductionProtocol,
  shoulderExternalRotationProtocol,
];

export const REHAB246_EXERCISE_PROTOCOLS: readonly ExerciseProtocol[] = [
  legAbductionProtocol,
  squatProtocol,
  forwardLungeProtocol,
];

export const ALL_SUPPORTED_EXERCISE_PROTOCOLS: readonly ExerciseProtocol[] = [
  ...MOBIPHYSIO_EXERCISE_PROTOCOLS,
  ...REHAB246_EXERCISE_PROTOCOLS,
];

export const MOBIPHYSIO_PROTOCOLS_BY_APP_ID: Readonly<
  Record<number, ExerciseProtocol>
> = {
  5: hipFlexionProtocol, // Hip Flexion (ONNX ID 0)
  10: lumbarFlexionProtocol, // Lumbar Flexion (ONNX ID 1)
  1: shoulderAbductionProtocol, // Shoulder Abduction (ONNX ID 2)
  3: shoulderCircumductionProtocol, // Shoulder Circumduction (ONNX ID 3)
  2: shoulderExternalRotationProtocol, // Shoulder External Rotation (ONNX ID 4)
};

export const REHAB246_PROTOCOLS_BY_APP_ID: Readonly<
  Record<number, ExerciseProtocol>
> = {
  6: legAbductionProtocol, // Leg Abduction (REHAB24-6 Ex4)
  7: squatProtocol, // Squat (REHAB24-6 Ex6)
  9: forwardLungeProtocol, // Forward Lunge (REHAB24-6 Ex5)
};

export const ALL_PROTOCOLS_BY_APP_ID: Readonly<
  Record<number, ExerciseProtocol>
> = {
  ...MOBIPHYSIO_PROTOCOLS_BY_APP_ID,
  ...REHAB246_PROTOCOLS_BY_APP_ID,
};

export const MOBIPHYSIO_PROTOCOLS_BY_ONNX_ID: Readonly<
  Record<number, ExerciseProtocol>
> = {
  0: hipFlexionProtocol,
  1: lumbarFlexionProtocol,
  2: shoulderAbductionProtocol,
  3: shoulderCircumductionProtocol,
  4: shoulderExternalRotationProtocol,
};

/**
 * MobiPhysio-only lookup by app exercise_id (returns null for the 7 non-MobiPhysio exercises).
 */
export function getExerciseProtocolByAppId(
  appExerciseId: number,
  overridesByAppId?: Record<number, ExerciseProtocol>,
): ExerciseProtocol | null {
  if (!Number.isInteger(appExerciseId)) {
    return null;
  }
  if (
    overridesByAppId &&
    overridesByAppId[appExerciseId] &&
    appExerciseId in MOBIPHYSIO_PROTOCOLS_BY_APP_ID
  ) {
    return overridesByAppId[appExerciseId];
  }
  return MOBIPHYSIO_PROTOCOLS_BY_APP_ID[appExerciseId] ?? null;
}

/**
 * REHAB24-6 lookup by app exercise_id (6 = Leg Abduction Ex4, 7 = Squat Ex6, 9 = Forward Lunge Ex5).
 */
export function getRehab246ProtocolByAppId(
  appExerciseId: number,
  overridesByAppId?: Record<number, ExerciseProtocol>,
): ExerciseProtocol | null {
  if (!Number.isInteger(appExerciseId)) {
    return null;
  }
  if (
    overridesByAppId &&
    overridesByAppId[appExerciseId] &&
    appExerciseId in REHAB246_PROTOCOLS_BY_APP_ID
  ) {
    return overridesByAppId[appExerciseId];
  }
  return REHAB246_PROTOCOLS_BY_APP_ID[appExerciseId] ?? null;
}

/**
 * Unified lookup across all 8 model-backed protocols (5 MobiPhysio + 3 REHAB24-6).
 */
export function getAnyExerciseProtocolByAppId(
  appExerciseId: number,
  overridesByAppId?: Record<number, ExerciseProtocol>,
): ExerciseProtocol | null {
  if (!Number.isInteger(appExerciseId)) {
    return null;
  }
  if (overridesByAppId && overridesByAppId[appExerciseId]) {
    return overridesByAppId[appExerciseId];
  }
  return ALL_PROTOCOLS_BY_APP_ID[appExerciseId] ?? null;
}

export function getExerciseProtocolByOnnxId(
  onnxExerciseId: number,
): ExerciseProtocol | null {
  if (!Number.isInteger(onnxExerciseId)) {
    return null;
  }
  return MOBIPHYSIO_PROTOCOLS_BY_ONNX_ID[onnxExerciseId] ?? null;
}

/**
 * Returns true if and only if a rule has been explicitly approved by an identified
 * physiotherapist with valid threshold(s) and therapist-defined severity.
 * Unapproved rules MUST NEVER be activated for patient-facing clinical guidance.
 */
export function isRuleClinicallyApproved(
  protocol: ExerciseProtocol,
  rule: ExerciseProtocolRule,
): boolean {
  if (
    protocol.approval_status !== 'approved' ||
    !protocol.approving_therapist_id
  ) {
    return false;
  }
  if (
    rule.approval_status !== 'approved' ||
    !rule.approving_therapist_id ||
    rule.severity === null
  ) {
    return false;
  }

  if (rule.operator === 'outside_range') {
    return (
      typeof rule.approved_min === 'number' &&
      Number.isFinite(rule.approved_min) &&
      typeof rule.approved_max === 'number' &&
      Number.isFinite(rule.approved_max) &&
      rule.approved_min < rule.approved_max
    );
  }

  return (
    typeof rule.approved_threshold === 'number' &&
    Number.isFinite(rule.approved_threshold)
  );
}

/**
 * Extracts only the therapist-approved, active error detection rules for a protocol.
 * Returns an empty array if the protocol is still pending physiotherapist approval.
 */
export function getActiveApprovedRules(
  protocol: ExerciseProtocol | null | undefined,
): ExerciseProtocolRule[] {
  if (!protocol) {
    return [];
  }
  return protocol.error_detection_rules.filter(rule =>
    isRuleClinicallyApproved(protocol, rule),
  );
}

/**
 * Produces an immutable therapist-approved version of a protocol.
 * Strictly enforces role-based permission: patients are forbidden from approving or editing clinical thresholds.
 */
export function applyTherapistProtocolApproval(
  baseProtocol: ExerciseProtocol,
  payload: TherapistProtocolApprovalPayload,
): ExerciseProtocol {
  if (payload.actor_role !== 'therapist') {
    throw new Error(
      'Permission denied: only an authenticated physiotherapist may edit or approve clinical exercise protocols.',
    );
  }
  if (!payload.therapist_id || payload.therapist_id.trim().length === 0) {
    throw new Error('Approving physiotherapist identifier is required.');
  }
  if (!payload.protocol_version || payload.protocol_version.trim().length === 0) {
    throw new Error('Protocol version string is required.');
  }

  const approvedTimestamp = payload.approved_at ?? new Date().toISOString();
  const approvedRuleMap = new Map(
    payload.approved_rules.map(r => [r.rule_id, r]),
  );

  const updatedRules: ExerciseProtocolRule[] =
    baseProtocol.error_detection_rules.map(rule => {
      const match = approvedRuleMap.get(rule.rule_id);
      if (!match) {
        return { ...rule };
      }

      const hasThreshold =
        rule.operator === 'outside_range'
          ? typeof match.approved_min === 'number' &&
            typeof match.approved_max === 'number'
          : typeof match.approved_threshold === 'number' &&
            Number.isFinite(match.approved_threshold);

      return {
        ...rule,
        approved_threshold: match.approved_threshold,
        approved_min: match.approved_min ?? rule.approved_min,
        approved_max: match.approved_max ?? rule.approved_max,
        severity: match.severity,
        correction_en: match.correction_en ?? rule.correction_en,
        correction_ur: match.correction_ur ?? rule.correction_ur,
        cooldown_ms: match.cooldown_ms ?? rule.cooldown_ms,
        requires_session_pause:
          match.requires_session_pause ?? rule.requires_session_pause,
        requires_therapist_review:
          match.requires_therapist_review ?? rule.requires_therapist_review,
        approval_status: hasThreshold ? 'approved' : 'pending',
        approving_therapist_id: hasThreshold ? payload.therapist_id : null,
        approved_at: hasThreshold ? approvedTimestamp : null,
        missing_clinical_inputs: hasThreshold ? [] : rule.missing_clinical_inputs,
      };
    });

  const updatedParams = {
    ...baseProtocol.approved_movement_parameters,
    ...(payload.approved_movement_parameters ?? {}),
    approval_status: 'approved' as const,
  };

  return {
    ...baseProtocol,
    therapist_approved_purpose_en:
      payload.therapist_approved_purpose_en ??
      baseProtocol.therapist_approved_purpose_en,
    therapist_approved_purpose_ur:
      payload.therapist_approved_purpose_ur ??
      baseProtocol.therapist_approved_purpose_ur,
    breathing_instructions_en:
      payload.breathing_instructions_en !== undefined
        ? payload.breathing_instructions_en
        : baseProtocol.breathing_instructions_en,
    breathing_instructions_ur:
      payload.breathing_instructions_ur !== undefined
        ? payload.breathing_instructions_ur
        : baseProtocol.breathing_instructions_ur,
    easier_variation_en:
      payload.easier_variation_en !== undefined
        ? payload.easier_variation_en
        : baseProtocol.easier_variation_en,
    easier_variation_ur:
      payload.easier_variation_ur !== undefined
        ? payload.easier_variation_ur
        : baseProtocol.easier_variation_ur,
    approved_movement_parameters: updatedParams,
    error_detection_rules: updatedRules,
    protocol_version: payload.protocol_version,
    approval_status: 'approved',
    approving_therapist_id: payload.therapist_id,
    approving_therapist_name: payload.therapist_name,
    approved_at: approvedTimestamp,
    pending_approval_items: updatedRules
      .filter(r => r.approval_status !== 'approved')
      .map(r => `Pending approval for rule ${r.rule_id}`),
  };
}
