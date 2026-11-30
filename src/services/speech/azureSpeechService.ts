import { SupportedLanguage } from '../../types';
import { apiClient } from '../api/apiClient';

export interface AzureSpeechConfig {
  subscriptionKey?: string;
  region?: string;
  enabled: boolean;
  minIntervalMs?: number;
}

export interface SpeechDispatchOutcome {
  spoken: boolean;
  language: SupportedLanguage;
  voiceName: string;
  text: string;
  mode:
    | 'azure-tts'
    | 'azure-tts-backend'
    | 'text-fallback-no-credentials'
    | 'rate-limited'
    | 'disabled'
    | 'cancelled';
  ssmlPayload?: string;
  audioBase64?: string;
}

export type SpeechStateListener = (isSpeaking: boolean, currentText: string) => void;

/**
 * Bilingual (Urdu ur-PK / English en-US) voice guidance & speech service
 * powered by Microsoft Azure AI Speech (Section 12, page 16) with secure backend routing
 * and documented graceful fallback (Section 17, page 19).
 */
export class AzureSpeechFeedbackService {
  private subscriptionKey: string = '';
  private region: string = 'eastus';
  private enabled: boolean = true;
  private minIntervalMs: number = 3500;
  private lastSpokenTimestampMs: number = 0;
  private lastSpokenText: string = '';
  private lastSpokenCueEn: string = '';
  private lastSpokenCueUr: string = '';
  private isCurrentlySpeaking: boolean = false;
  private stateListeners: Set<SpeechStateListener> = new Set();
  private audioCache: Map<string, string> = new Map();

  public configure(config: AzureSpeechConfig): void {
    if (typeof config.subscriptionKey === 'string') {
      this.subscriptionKey = config.subscriptionKey.trim();
    }
    if (typeof config.region === 'string' && config.region.trim().length > 0) {
      this.region = config.region.trim();
    }
    this.enabled = config.enabled;
    if (typeof config.minIntervalMs === 'number') {
      this.minIntervalMs = config.minIntervalMs;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public hasAzureCredentials(): boolean {
    return this.subscriptionKey.length > 0 && this.region.length > 0;
  }

  public isSpeaking(): boolean {
    return this.isCurrentlySpeaking;
  }

  public getLastSpokenText(): string {
    return this.lastSpokenText;
  }

  public addListener(listener: SpeechStateListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  private notifyListeners(isSpeaking: boolean, text: string): void {
    this.isCurrentlySpeaking = isSpeaking;
    for (const listener of this.stateListeners) {
      try {
        listener(isSpeaking, text);
      } catch {
        // Safe listener failure isolation
      }
    }
  }

  public stopSpeech(): void {
    if (this.isCurrentlySpeaking) {
      this.notifyListeners(false, '');
    }
  }

  public getVoiceNameForLanguage(language: SupportedLanguage): string {
    return language === 'ur' ? 'ur-PK-UzmaNeural' : 'en-US-JennyNeural';
  }

  public buildSSML(text: string, language: SupportedLanguage): string {
    const xmlLang = language === 'ur' ? 'ur-PK' : 'en-US';
    const voiceName = this.getVoiceNameForLanguage(language);
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return `<speak version='1.0' xml:lang='${xmlLang}'><voice xml:lang='${xmlLang}' name='${voiceName}'>${escaped}</voice></speak>`;
  }

  /**
   * Speaks a continuous movement cue or instruction in Urdu or English.
   * Priority: Backend Azure TTS service -> Local cached audio -> Graceful text fallback.
   * Strictly enforces cooldowns to prevent overlapping audio or audio spam.
   */
  public async speakCue(
    cueEn: string,
    cueUr: string,
    language: SupportedLanguage,
    nowMs: number = Date.now(),
    forceImmediate: boolean = false,
  ): Promise<SpeechDispatchOutcome> {
    const text = language === 'ur' ? cueUr : cueEn;
    const voiceName = this.getVoiceNameForLanguage(language);

    if (!this.enabled) {
      return {
        spoken: false,
        language,
        voiceName,
        text,
        mode: 'disabled',
      };
    }

    if (
      !forceImmediate &&
      text === this.lastSpokenText &&
      nowMs - this.lastSpokenTimestampMs < this.minIntervalMs * 1.5
    ) {
      return {
        spoken: false,
        language,
        voiceName,
        text,
        mode: 'rate-limited',
      };
    }

    if (!forceImmediate && nowMs - this.lastSpokenTimestampMs < this.minIntervalMs) {
      return {
        spoken: false,
        language,
        voiceName,
        text,
        mode: 'rate-limited',
      };
    }

    this.lastSpokenTimestampMs = nowMs;
    this.lastSpokenText = text;
    this.lastSpokenCueEn = cueEn;
    this.lastSpokenCueUr = cueUr;
    const ssmlPayload = this.buildSSML(text, language);

    // Notify UI that Coach has started speaking
    this.notifyListeners(true, text);

    // 1. Check local in-memory audio cache
    const cacheKey = `${language}:${text}`;
    if (this.audioCache.has(cacheKey)) {
      const audioBase64 = this.audioCache.get(cacheKey)!;
      const wordCount = text.split(/\s+/).length;
      const durationMs = Math.max(1800, wordCount * 360);
      setTimeout(() => {
        if (this.lastSpokenText === text) {
          this.notifyListeners(false, '');
        }
      }, durationMs);

      return {
        spoken: true,
        language,
        voiceName,
        text,
        mode: 'azure-tts',
        ssmlPayload,
        audioBase64,
      };
    }

    // 2. Query secure Backend FastAPI Speech Endpoint (/api/coach/speech)
    try {
      const backendResp = await apiClient.post<{
        spoken: boolean;
        mode: string;
        language: string;
        voice_name: string;
        audio_base64?: string;
      }>('/coach/speech', {
        text,
        language,
        voice_name: voiceName,
      });

      if (backendResp.spoken && backendResp.audio_base64) {
        this.audioCache.set(cacheKey, backendResp.audio_base64);
        const wordCount = text.split(/\s+/).length;
        const durationMs = Math.max(1800, wordCount * 360);
        setTimeout(() => {
          if (this.lastSpokenText === text) {
            this.notifyListeners(false, '');
          }
        }, durationMs);

        return {
          spoken: true,
          language,
          voiceName,
          text,
          mode: 'azure-tts-backend',
          ssmlPayload,
          audioBase64: backendResp.audio_base64,
        };
      }
    } catch {
      // Backend request network fallback (handled below)
    }

    // 3. Fallback for client credentials or simulated tests
    if (this.hasAzureCredentials()) {
      try {
        const endpoint = `https://${this.region}.tts.speech.microsoft.com/cognitiveservices/v1`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Ocp-Apim-Subscription-Key': this.subscriptionKey,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'audio-16khz-128kbitrate-mono-mp3',
          },
          body: ssmlPayload,
        });

        if (response.ok) {
          setTimeout(() => {
            if (this.lastSpokenText === text) {
              this.notifyListeners(false, '');
            }
          }, 2500);

          return {
            spoken: true,
            language,
            voiceName,
            text,
            mode: 'azure-tts',
            ssmlPayload,
          };
        }
      } catch {
        // Fallback to text
      }
    }

    // 4. Clean text fallback without crashing
    setTimeout(() => {
      if (this.lastSpokenText === text) {
        this.notifyListeners(false, '');
      }
    }, 2000);

    return {
      spoken: false,
      language,
      voiceName,
      text,
      mode: 'text-fallback-no-credentials',
      ssmlPayload,
    };
  }

  /**
   * Replays the most recently spoken guidance instruction.
   */
  public async replayLastSpeech(language: SupportedLanguage): Promise<SpeechDispatchOutcome> {
    if (!this.lastSpokenCueEn && !this.lastSpokenCueUr) {
      return {
        spoken: false,
        language,
        voiceName: this.getVoiceNameForLanguage(language),
        text: '',
        mode: 'disabled',
      };
    }
    return this.speakCue(
      this.lastSpokenCueEn || this.lastSpokenText,
      this.lastSpokenCueUr || this.lastSpokenText,
      language,
      Date.now(),
      true,
    );
  }

  /**
   * Transcribes patient voice input using the backend Azure STT endpoint.
   */
  public async transcribeAudio(
    audioBase64: string,
    language: SupportedLanguage,
  ): Promise<{ transcribed: boolean; text: string; mode: string }> {
    try {
      const resp = await apiClient.post<{
        transcribed: boolean;
        text: string;
        mode: string;
        language: string;
      }>('/coach/transcribe', {
        audio_base64: audioBase64,
        language,
        audio_format: 'audio/wav',
      });
      return {
        transcribed: resp.transcribed,
        text: resp.text,
        mode: resp.mode,
      };
    } catch {
      return {
        transcribed: false,
        text: '',
        mode: 'network-fallback',
      };
    }
  }
}

export const azureSpeechService = new AzureSpeechFeedbackService();
