import {
  ExerciseProtocol,
  ExerciseProtocolRule,
  getActiveApprovedRules,
  ProtocolRuleSeverity,
} from '../../data/exerciseProtocols';
import { Joint17Name, SupportedLanguage } from '../../types';
import { MovementAnalysisResult } from './types';

export interface ApprovedRuleViolationEvent {
  eventId: string;
  ruleId: string;
  ruleName: string;
  exerciseId: number;
  onnxExerciseId: 0 | 1 | 2 | 3 | 4 | null;
  protocolVersion: string;
  approvingTherapistId: string;
  measurementKey: string;
  measuredValue: number;
  approvedThreshold: number | null;
  approvedMin?: number | null;
  approvedMax?: number | null;
  units: string;
  severity: ProtocolRuleSeverity;
  correctionEn: string;
  correctionUr: string;
  requiresSessionPause: boolean;
  requiresTherapistReview: boolean;
  affectedJoints: Joint17Name[];
  affectedBones: Array<[Joint17Name, Joint17Name]>;
  movementPhase: string;
  timestampMs: number;
}

export interface GuidanceDeliveryEvent {
  deliveryId: string;
  ruleId: string;
  exerciseId: number;
  protocolVersion: string;
  severity: ProtocolRuleSeverity;
  textEn: string;
  textUr: string;
  language: SupportedLanguage;
  movementPhase: string;
  requiresSessionPause: boolean;
  timestampMs: number;
}

export type GuidanceEvaluationStatus =
  | 'insufficient_tracking'
  | 'awaiting_protocol_approval'
  | 'no_violation'
  | 'correction_emitted'
  | 'correction_suppressed_cooldown';

export interface GuidanceEvaluationResult {
  status: GuidanceEvaluationStatus;
  protocolVersion: string;
  protocolApprovalStatus: ExerciseProtocol['approval_status'];
  approvedRulesCount: number;
  /** Single highest-priority correction to display/speak right now (at most one at a time). */
  activeCorrection: ApprovedRuleViolationEvent | null;
  /** Whether the correction should trigger a fresh spoken/UI notification (false if inside cooldown). */
  shouldNotify: boolean;
  /** True if an approved rule specifies an automatic session pause. */
  requiresSessionPause: boolean;
  /** Localized text for activeCorrection in requested language. */
  localizedCorrectionText: string | null;
  suppressedRuleIds: string[];
}

export interface DiscomfortSafetyGuidance {
  shouldPauseSession: boolean;
  textEn: string;
  textUr: string;
  sourceCitation: string;
  timestampMs: number;
}

const SEVERITY_PRIORITY: Record<ProtocolRuleSeverity, number> = {
  stop_session: 4,
  moderate: 3,
  mild: 2,
  info: 1,
};

/**
 * Pure check of whether a measured value violates an explicitly approved rule condition.
 */
export function isRuleConditionViolated(
  rule: ExerciseProtocolRule,
  measuredValue: number,
): boolean {
  if (!Number.isFinite(measuredValue)) {
    return false;
  }

  switch (rule.operator) {
    case 'gt':
      return rule.approved_threshold !== null && measuredValue > rule.approved_threshold;
    case 'gte':
      return rule.approved_threshold !== null && measuredValue >= rule.approved_threshold;
    case 'lt':
      return rule.approved_threshold !== null && measuredValue < rule.approved_threshold;
    case 'lte':
      return rule.approved_threshold !== null && measuredValue <= rule.approved_threshold;
    case 'outside_range':
      return (
        typeof rule.approved_min === 'number' &&
        typeof rule.approved_max === 'number' &&
        (measuredValue < rule.approved_min || measuredValue > rule.approved_max)
      );
    default:
      return false;
  }
}

/**
 * Rule-Based Movement Correction & Guidance Engine.
 *
 * Clinical safety invariants:
 * - Only explicitly therapist-approved rules (`approval_status === 'approved'` + non-null approving_therapist_id + approved threshold) can fire.
 * - Never activates pending/unapproved rules.
 * - Never generates corrections when landmark tracking is unreliable.
 * - Emits at most ONE short correction at a time, respecting per-rule and global cooldowns.
 * - Records every approved rule violation and delivered guidance event for session history.
 */
export class GuidanceEngine {
  private readonly globalCooldownMs: number;
  private lastNotifiedByRuleId: Map<string, number> = new Map();
  private lastGlobalNotificationMs: number = 0;
  private violationHistory: ApprovedRuleViolationEvent[] = [];
  private guidanceHistory: GuidanceDeliveryEvent[] = [];
  private eventCounter: number = 0;

  constructor(options?: { globalCooldownMs?: number }) {
    this.globalCooldownMs = options?.globalCooldownMs ?? 2500;
  }

  public reset(): void {
    this.lastNotifiedByRuleId.clear();
    this.lastGlobalNotificationMs = 0;
    this.violationHistory = [];
    this.guidanceHistory = [];
    this.eventCounter = 0;
  }

  public getViolationHistory(): ApprovedRuleViolationEvent[] {
    return [...this.violationHistory];
  }

  public getGuidanceHistory(): GuidanceDeliveryEvent[] {
    return [...this.guidanceHistory];
  }

  public evaluate(params: {
    analysis: MovementAnalysisResult;
    protocol: ExerciseProtocol;
    language: SupportedLanguage;
  }): GuidanceEvaluationResult {
    const { analysis, protocol, language } = params;

    // Never emit corrections when landmark tracking is unreliable or incomplete
    if (!analysis.isReliable) {
      return {
        status: 'insufficient_tracking',
        protocolVersion: protocol.protocol_version,
        protocolApprovalStatus: protocol.approval_status,
        approvedRulesCount: getActiveApprovedRules(protocol).length,
        activeCorrection: null,
        shouldNotify: false,
        requiresSessionPause: false,
        localizedCorrectionText: null,
        suppressedRuleIds: [],
      };
    }

    const activeRules = getActiveApprovedRules(protocol);
    if (activeRules.length === 0) {
      return {
        status: 'awaiting_protocol_approval',
        protocolVersion: protocol.protocol_version,
        protocolApprovalStatus: protocol.approval_status,
        approvedRulesCount: 0,
        activeCorrection: null,
        shouldNotify: false,
        requiresSessionPause: false,
        localizedCorrectionText: null,
        suppressedRuleIds: [],
      };
    }

    const matchedRules: Array<{
      rule: ExerciseProtocolRule;
      measuredValue: number;
    }> = [];

    for (const rule of activeRules) {
      const measured = analysis.measurements[rule.required_measurement];
      if (typeof measured !== 'number' || !Number.isFinite(measured)) {
        continue;
      }
      if (isRuleConditionViolated(rule, measured)) {
        matchedRules.push({ rule, measuredValue: measured });
      }
    }

    if (matchedRules.length === 0) {
      return {
        status: 'no_violation',
        protocolVersion: protocol.protocol_version,
        protocolApprovalStatus: protocol.approval_status,
        approvedRulesCount: activeRules.length,
        activeCorrection: null,
        shouldNotify: false,
        requiresSessionPause: false,
        localizedCorrectionText: null,
        suppressedRuleIds: [],
      };
    }

    // Sort by therapist-defined severity descending so only ONE highest-priority correction is emitted
    matchedRules.sort((a, b) => {
      const pa = a.rule.severity ? SEVERITY_PRIORITY[a.rule.severity] : 0;
      const pb = b.rule.severity ? SEVERITY_PRIORITY[b.rule.severity] : 0;
      return pb - pa;
    });

    const top = matchedRules[0];
    const nowMs = analysis.timestampMs;
    const severity = top.rule.severity!;

    const lastRuleMs = this.lastNotifiedByRuleId.get(top.rule.rule_id) ?? -Infinity;
    const ruleCooldownPassed = nowMs - lastRuleMs >= top.rule.cooldown_ms;
    const globalCooldownPassed =
      severity === 'stop_session' ||
      nowMs - this.lastGlobalNotificationMs >= this.globalCooldownMs;

    const eventId = `viol-${++this.eventCounter}-${nowMs}`;
    const violationEvent: ApprovedRuleViolationEvent = {
      eventId,
      ruleId: top.rule.rule_id,
      ruleName: top.rule.name,
      exerciseId: protocol.exercise_id,
      onnxExerciseId: protocol.onnx_exercise_id,
      protocolVersion: protocol.protocol_version,
      approvingTherapistId: top.rule.approving_therapist_id!,
      measurementKey: top.rule.required_measurement,
      measuredValue: top.measuredValue,
      approvedThreshold: top.rule.approved_threshold,
      approvedMin: top.rule.approved_min,
      approvedMax: top.rule.approved_max,
      units: top.rule.units,
      severity,
      correctionEn: top.rule.correction_en,
      correctionUr: top.rule.correction_ur,
      requiresSessionPause:
        top.rule.requires_session_pause || severity === 'stop_session',
      requiresTherapistReview: top.rule.requires_therapist_review,
      affectedJoints: [...top.rule.affected_joints],
      affectedBones: [...top.rule.affected_bones],
      movementPhase: analysis.movementPhase,
      timestampMs: nowMs,
    };

    const localized =
      language === 'ur' ? violationEvent.correctionUr : violationEvent.correctionEn;

    if (!ruleCooldownPassed || !globalCooldownPassed) {
      return {
        status: 'correction_suppressed_cooldown',
        protocolVersion: protocol.protocol_version,
        protocolApprovalStatus: protocol.approval_status,
        approvedRulesCount: activeRules.length,
        activeCorrection: violationEvent,
        shouldNotify: false,
        requiresSessionPause: violationEvent.requiresSessionPause,
        localizedCorrectionText: localized,
        suppressedRuleIds: [top.rule.rule_id],
      };
    }

    // Record accepted notification & update cooldown trackers
    this.lastNotifiedByRuleId.set(top.rule.rule_id, nowMs);
    this.lastGlobalNotificationMs = nowMs;
    this.violationHistory.push(violationEvent);
    this.guidanceHistory.push({
      deliveryId: `guid-${this.eventCounter}-${nowMs}`,
      ruleId: top.rule.rule_id,
      exerciseId: protocol.exercise_id,
      protocolVersion: protocol.protocol_version,
      severity,
      textEn: violationEvent.correctionEn,
      textUr: violationEvent.correctionUr,
      language,
      movementPhase: analysis.movementPhase,
      requiresSessionPause: violationEvent.requiresSessionPause,
      timestampMs: nowMs,
    });

    return {
      status: 'correction_emitted',
      protocolVersion: protocol.protocol_version,
      protocolApprovalStatus: protocol.approval_status,
      approvedRulesCount: activeRules.length,
      activeCorrection: violationEvent,
      shouldNotify: true,
      requiresSessionPause: violationEvent.requiresSessionPause,
      localizedCorrectionText: localized,
      suppressedRuleIds: [],
    };
  }

  /**
   * Patient-reported pain or discomfort safety handler.
   * Always pauses the session, never diagnoses the cause, and instructs the patient
   * to follow their physiotherapist's guidance (grounded in existing project safety guide).
   */
  public buildDiscomfortStopGuidance(
    nowMs: number = Date.now(),
  ): DiscomfortSafetyGuidance {
    return {
      shouldPauseSession: true,
      textEn:
        'Session paused for your safety. Please stop this movement if discomfort persists and follow your physiotherapist’s guidance.',
      textUr:
        'آپ کی حفاظت کے لیے سیشن روک دیا گیا ہے۔ اگر تکلیف جاری رہے تو یہ ورزش روک دیں اور اپنے فزیو تھراپسٹ کی ہدایت پر عمل کریں۔',
      sourceCitation: 'RehabIQ Safety Policy §15 / Patient Stop-Pause Workflow',
      timestampMs: nowMs,
    };
  }
}
