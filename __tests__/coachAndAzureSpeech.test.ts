import { EXERCISE_COACHING_GUIDES, getExerciseCoachingGuide } from '../src/constants/exerciseCoaching';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { azureSpeechService } from '../src/services/speech/azureSpeechService';
import { retrieveFromCuratedKnowledgeBase } from '../src/services/rag/ragCoachService';

describe('RehabIQ Coach & Microsoft Azure AI Speech Integration', () => {
  beforeEach(() => {
    azureSpeechService.setEnabled(true);
    azureSpeechService.stopSpeech();
  });

  describe('1. Azure Voice Selection & Speech Generation', () => {
    it('selects ur-PK-UzmaNeural for Urdu and en-US-JennyNeural for English', () => {
      const urduVoice = azureSpeechService.getVoiceNameForLanguage('ur');
      const englishVoice = azureSpeechService.getVoiceNameForLanguage('en');

      expect(urduVoice).toBe('ur-PK-UzmaNeural');
      expect(englishVoice).toBe('en-US-JennyNeural');
    });

    it('builds valid SSML XML payloads with proper XML escaping', () => {
      const ssmlEn = azureSpeechService.buildSSML('Raise arm < 90 & hold.', 'en');
      expect(ssmlEn).toContain("xml:lang='en-US'");
      expect(ssmlEn).toContain("name='en-US-JennyNeural'");
      expect(ssmlEn).toContain('&lt;');
      expect(ssmlEn).toContain('&amp;');

      const ssmlUr = azureSpeechService.buildSSML('آہستہ آہستہ بازو اٹھائیں & رکیں۔', 'ur');
      expect(ssmlUr).toContain("xml:lang='ur-PK'");
      expect(ssmlUr).toContain("name='ur-PK-UzmaNeural'");
      expect(ssmlUr).toContain('&amp;');
    });

    it('falls back cleanly to text mode when Azure credentials are not present without crashing', async () => {
      const outcome = await azureSpeechService.speakCue(
        'Stand comfortably and keep your posture straight.',
        'آرام سے کھڑے ہوں اور اپنی کمر سیدھی رکھیں۔',
        'en',
        Date.now(),
        true,
      );

      expect(outcome.text).toBe('Stand comfortably and keep your posture straight.');
      expect(outcome.voiceName).toBe('en-US-JennyNeural');
      expect(outcome.language).toBe('en');
    });

    it('switches voice and text dynamically based on language setting', async () => {
      const outcomeUr = await azureSpeechService.speakCue(
        'Please return to your starting position.',
        'براہِ کرم اپنی ابتدائی پوزیشن میں واپس آئیں۔',
        'ur',
        Date.now(),
        true,
      );

      expect(outcomeUr.text).toBe('براہِ کرم اپنی ابتدائی پوزیشن میں واپس آئیں۔');
      expect(outcomeUr.voiceName).toBe('ur-PK-UzmaNeural');
      expect(outcomeUr.language).toBe('ur');
    });
  });

  describe('2. Voice Timing, Rate-Limiting, and Speech State Management', () => {
    it('prevents rapid duplicate cue spam within the cooldown window', async () => {
      const now = Date.now();
      const first = await azureSpeechService.speakCue(
        'Keep your back straight.',
        'اپنی کمر سیدھی رکھیں۔',
        'en',
        now,
        true,
      );
      expect(first.mode).not.toBe('rate-limited');

      // Second identical call 200ms later must be rate-limited
      const duplicate = await azureSpeechService.speakCue(
        'Keep your back straight.',
        'اپنی کمر سیدھی رکھیں۔',
        'en',
        now + 200,
        false,
      );
      expect(duplicate.spoken).toBe(false);
      expect(duplicate.mode).toBe('rate-limited');
    });

    it('allows forceImmediate to bypass rate-limiting for urgent state transitions', async () => {
      const now = Date.now();
      await azureSpeechService.speakCue(
        'Starting position saved.',
        'شروع کرنے کی پوزیشن محفوظ ہو گئی۔',
        'en',
        now,
        true,
      );

      const urgent = await azureSpeechService.speakCue(
        'Starting position saved.',
        'شروع کرنے کی پوزیشن محفوظ ہو گئی۔',
        'en',
        now + 100,
        true,
      );
      expect(urgent.mode).not.toBe('rate-limited');
    });

    it('notifies listeners when Coach speech starts and stops', () => {
      const listener = jest.fn();
      const unsubscribe = azureSpeechService.addListener(listener);

      void azureSpeechService.speakCue('Test speech', 'ٹیسٹ', 'en', Date.now(), true);
      expect(listener).toHaveBeenCalledWith(true, 'Test speech');

      azureSpeechService.stopSpeech();
      expect(listener).toHaveBeenCalledWith(false, '');

      unsubscribe();
    });

    it('can replay the most recent spoken instruction', async () => {
      await azureSpeechService.speakCue(
        'Lift your knee toward your chest.',
        'گھٹنے کو سینے کی طرف اٹھائیں۔',
        'en',
        Date.now(),
        true,
      );

      const replayed = await azureSpeechService.replayLastSpeech('en');
      expect(replayed.text).toBe('Lift your knee toward your chest.');
    });
  });

  describe('3. Tailored Coaching Content for all 12 Approved Exercises', () => {
    it('provides tailored preparation, movement, corrections, and completion for all 12 exercises', () => {
      expect(Object.keys(EXERCISE_COACHING_GUIDES).length).toBe(12);

      for (const ex of FIXED_12_EXERCISES) {
        const guide = getExerciseCoachingGuide(ex.exercise_id);
        expect(guide).toBeDefined();
        expect(guide.exerciseId).toBe(ex.exercise_id);

        // Preparation
        expect(guide.preparation.startingPositionEn.length).toBeGreaterThan(10);
        expect(guide.preparation.startingPositionUr.length).toBeGreaterThan(10);
        expect(guide.preparation.postureEn.length).toBeGreaterThan(10);
        expect(guide.preparation.postureUr.length).toBeGreaterThan(10);
        expect(guide.preparation.cameraSetupEn.length).toBeGreaterThan(10);
        expect(guide.preparation.cameraSetupUr.length).toBeGreaterThan(10);
        expect(guide.preparation.introSpeechEn.length).toBeGreaterThan(10);
        expect(guide.preparation.introSpeechUr.length).toBeGreaterThan(10);

        // Movement
        expect(guide.movement.startCueEn.length).toBeGreaterThan(5);
        expect(guide.movement.startCueUr.length).toBeGreaterThan(5);
        expect(guide.movement.returnCueEn.length).toBeGreaterThan(5);
        expect(guide.movement.returnCueUr.length).toBeGreaterThan(5);

        // Corrections
        expect(guide.corrections.insufficientRangeEn.length).toBeGreaterThan(10);
        expect(guide.corrections.insufficientRangeUr.length).toBeGreaterThan(10);
        expect(guide.corrections.excessiveTrunkLeanEn.length).toBeGreaterThan(10);
        expect(guide.corrections.excessiveTrunkLeanUr.length).toBeGreaterThan(10);
        expect(guide.corrections.specificCorrectionEn.length).toBeGreaterThan(10);
        expect(guide.corrections.specificCorrectionUr.length).toBeGreaterThan(10);

        // Completion
        expect(guide.completion.congratulationsEn.length).toBeGreaterThan(10);
        expect(guide.completion.congratulationsUr.length).toBeGreaterThan(10);
      }
    });

    it('ensures instructions are exercise-specific rather than generic copies', () => {
      const squatGuide = getExerciseCoachingGuide(7);
      const shoulderAbductionGuide = getExerciseCoachingGuide(1);
      const hipAbductionGuide = getExerciseCoachingGuide(6);

      expect(squatGuide.preparation.introSpeechEn).toContain('chair');
      expect(shoulderAbductionGuide.preparation.introSpeechEn).toContain('Shoulder Abduction');
      expect(hipAbductionGuide.preparation.introSpeechEn).toContain('leg out to the side');
      expect(squatGuide.corrections.specificCorrectionEn).toContain('knees tracking over your toes');
      expect(hipAbductionGuide.corrections.specificCorrectionEn).toContain('lifting knee straight');
    });
  });

  describe('4. Guardrails & Knowledge Base Queries', () => {
    it('refuses to diagnose medical conditions or prescribe medications', () => {
      const resp = retrieveFromCuratedKnowledgeBase('Can you diagnose my condition and prescribe medicine?');
      expect(resp.refused_autonomous_prescription).toBe(true);
      expect(resp.answer_en).toContain('cannot diagnose medical conditions');
      expect(resp.answer_ur).toContain('تشخیص نہیں کر سکتا');
    });

    it('answers exercise technique questions with clinical knowledge and citations', () => {
      const resp = retrieveFromCuratedKnowledgeBase('How do I do Knee exercise?');
      expect(resp.refused_autonomous_prescription).toBe(false);
      expect(resp.citations.length).toBeGreaterThan(0);
      expect(resp.answer_en.length).toBeGreaterThan(15);
    });
  });
});
