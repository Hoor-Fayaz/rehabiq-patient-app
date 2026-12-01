import { SupportedLanguage } from '../../types';
import {
  ApprovedRuleViolationEvent,
  DiscomfortSafetyGuidance,
} from '../exerciseAnalysis/guidanceEngine';
import {
  azureSpeechService,
  AzureSpeechFeedbackService,
  SpeechDispatchOutcome,
} from '../speech/azureSpeechService';

export interface StructuredCoachGuidanceInput {
  exerciseNameEn: string;
  exerciseNameUr: string;
  movementPhase: string;
  violation: ApprovedRuleViolationEvent;
  language: SupportedLanguage;
  isTrackingReliable: boolean;
  isSessionPaused: boolean;
}

export interface LiveCoachDispatchResult {
  delivered: boolean;
  suppressedReason?:
    | 'unreliable_tracking'
    | 'session_paused'
    | 'rate_limited'
    | 'speech_disabled';
  spokenTextEn: string;
  spokenTextUr: string;
  selectedText: string;
  speechOutcome?: SpeechDispatchOutcome;
}

/**
 * Formats a concise, natural bilingual spoken cue strictly from a therapist-approved
 * correction rule. Never invokes an unconstrained LLM and never invents medical advice,
 * diagnoses, or exercise changes.
 */
export function formatApprovedCorrectionForSpeech(
  input: StructuredCoachGuidanceInput,
): { textEn: string; textUr: string } {
  // Keep speech short and directly faithful to the exact therapist-approved instruction
  const textEn = input.violation.correctionEn.trim();
  const textUr = input.violation.correctionUr.trim();
  return { textEn, textUr };
}

/**
 * Connects the approved rule-based GuidanceEngine to RehabIQ's existing bilingual
 * Azure Speech AI Coach (`azureSpeechService`), enforcing:
 * - One approved correction at a time
 * - Automatic silence when tracking is unreliable or paused
 * - Preservation of exact therapist-approved English & Urdu guidance
 */
export class LiveCoachGuidanceAdapter {
  private readonly speechService: AzureSpeechFeedbackService;

  constructor(speechService: AzureSpeechFeedbackService = azureSpeechService) {
    this.speechService = speechService;
  }

  public async deliverApprovedGuidance(
    input: StructuredCoachGuidanceInput,
  ): Promise<LiveCoachDispatchResult> {
    const { textEn, textUr } = formatApprovedCorrectionForSpeech(input);
    const selectedText = input.language === 'ur' ? textUr : textEn;

    if (!input.isTrackingReliable) {
      this.speechService.stopSpeech();
      return {
        delivered: false,
        suppressedReason: 'unreliable_tracking',
        spokenTextEn: textEn,
        spokenTextUr: textUr,
        selectedText,
      };
    }

    if (input.isSessionPaused) {
      return {
        delivered: false,
        suppressedReason: 'session_paused',
        spokenTextEn: textEn,
        spokenTextUr: textUr,
        selectedText,
      };
    }

    const forceImmediate = input.violation.severity === 'stop_session';
    const outcome = await this.speechService.speakCue(
      textEn,
      textUr,
      input.language,
      input.violation.timestampMs,
      forceImmediate,
    );

    if (outcome.mode === 'disabled') {
      return {
        delivered: false,
        suppressedReason: 'speech_disabled',
        spokenTextEn: textEn,
        spokenTextUr: textUr,
        selectedText,
        speechOutcome: outcome,
      };
    }

    if (outcome.mode === 'rate-limited') {
      return {
        delivered: false,
        suppressedReason: 'rate_limited',
        spokenTextEn: textEn,
        spokenTextUr: textUr,
        selectedText,
        speechOutcome: outcome,
      };
    }

    return {
      delivered: true,
      spokenTextEn: textEn,
      spokenTextUr: textUr,
      selectedText,
      speechOutcome: outcome,
    };
  }

  public async deliverDiscomfortPauseCue(
    guidance: DiscomfortSafetyGuidance,
    language: SupportedLanguage,
  ): Promise<SpeechDispatchOutcome> {
    return this.speechService.speakCue(
      guidance.textEn,
      guidance.textUr,
      language,
      guidance.timestampMs,
      true,
    );
  }

  public stop(): void {
    this.speechService.stopSpeech();
  }
}

export const liveCoachAdapter = new LiveCoachGuidanceAdapter();
