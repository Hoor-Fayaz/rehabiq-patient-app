import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAppContext } from '../../context/AppContext';
import { ragCoachService } from '../../services/rag/ragCoachService';
import { azureSpeechService } from '../../services/speech/azureSpeechService';
import { RehabIQTheme } from '../../theme';
import { CoachChatMessage } from '../../types';

export interface RehabIQCoachScreenProps {
  onBack: () => void;
  scrollOffsetY?: number;
}

const INITIAL_COACH_MESSAGES: CoachChatMessage[] = [
  {
    id: 'msg-init-1',
    sender: 'coach',
    text_en:
      'Good morning, Ayesha. Your hip exercise is ready. How are you feeling today?',
    text_ur: 'صبح بخیر عائشہ۔ آج آپ کیسا محسوس کر رہی ہیں؟',
    timestamp: '09:40 AM',
    citations: [
      {
        source_id: 'PLAN_W3',
        label_en: 'Exercise plan • Week 3',
        label_ur: 'ورزش پلان • ہفتہ 3',
      },
      {
        source_id: 'DR_KHAN',
        label_en: 'Dr. Khan • 12 May',
        label_ur: 'ڈاکٹر خان • 12 مئی',
      },
    ],
  },
  {
    id: 'msg-init-2',
    sender: 'patient',
    text_en: 'I have a little pain in my knee.',
    text_ur: 'میرے گھٹنے میں تھوڑا درد ہے۔',
    timestamp: '09:41 AM',
  },
  {
    id: 'msg-init-3',
    sender: 'coach',
    text_en:
      'Thanks for telling me. If the pain is mild, reduce the range and move slowly. Stop if it rises above 4/10.',
    text_ur:
      'اگر درد ہلکا ہے تو حرکت کم اور آہستہ کریں۔ درد 4 سے بڑھے تو رک جائیں۔',
    timestamp: '09:41 AM',
    citations: [
      {
        source_id: 'KNEE_SAFETY_2_1',
        label_en: 'Knee safety guide §2.1',
        label_ur: 'گھٹنے کی حفاظت کا رہنما §2.1',
      },
      {
        source_id: 'CARE_PLAN',
        label_en: 'Your care plan',
        label_ur: 'آپ کا کیئر پلان',
      },
    ],
    quick_actions: [
      {
        id: 'qa-1',
        label_en: 'Show me how',
        label_ur: 'طریقہ دکھائیں',
        action_type: 'show_exercise_guide',
      },
      {
        id: 'qa-2',
        label_en: 'Message my therapist',
        label_ur: 'تھراپسٹ کو پیغام بھیجیں',
        action_type: 'message_therapist',
      },
    ],
  },
];

export const RehabIQCoachScreen: React.FC<RehabIQCoachScreenProps> = ({
  onBack,
  scrollOffsetY,
}) => {
  const scrollRef = useRef<ScrollView | null>(null);
  const { language, setLanguage, strings, isRTL } = useAppContext();
  const isUr = language === 'ur';

  const [messages, setMessages] = useState<CoachChatMessage[]>(
    INITIAL_COACH_MESSAGES,
  );
  const [inputText, setInputText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [speakingText, setSpeakingText] = useState<string>('');

  useEffect(() => {
    if (typeof scrollOffsetY === 'number') {
      const timer = setTimeout(() => {
        scrollRef.current?.scrollTo({ y: scrollOffsetY, animated: false });
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [scrollOffsetY]);

  // Subscribe to Azure speech state changes
  useEffect(() => {
    const unsubscribe = azureSpeechService.addListener((speaking, text) => {
      setIsSpeaking(speaking);
      setSpeakingText(text);
    });
    return () => unsubscribe();
  }, []);

  const handleSendMessage = async (customPrompt?: string) => {
    const query = (customPrompt ?? inputText).trim();
    if (!query || isSending) {
      return;
    }

    const hasUrduChars = /[\u0600-\u06FF]/.test(query);
    const patientMessage: CoachChatMessage = {
      id: `patient-${Date.now()}`,
      sender: 'patient',
      text_en: hasUrduChars ? '' : query,
      text_ur: hasUrduChars ? query : '',
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    setMessages(prev => [...prev, patientMessage]);
    if (!customPrompt) {
      setInputText('');
    }
    setIsSending(true);

    try {
      const reply = await ragCoachService.askCoach(query, language);
      setMessages(prev => [...prev, reply]);

      // Speak Coach response naturally using Azure AI Speech
      void azureSpeechService.speakCue(
        reply.text_en,
        reply.text_ur,
        language,
        Date.now(),
        true,
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleToggleListening = () => {
    if (isListening) {
      setIsListening(false);
    } else {
      setIsListening(true);
      // Controlled push-to-talk voice input simulation / fallback
      setTimeout(() => {
        setIsListening(false);
        const sampleQuery = isUr
          ? 'کیا میں کولہے کی ورزش کا طریقہ جان سکتی ہوں؟'
          : 'How do I perform Standing hip abduction?';
        setInputText(sampleQuery);
      }, 2400);
    }
  };

  const handleSpeakMessage = (msg: CoachChatMessage) => {
    void azureSpeechService.speakCue(
      msg.text_en,
      msg.text_ur,
      language,
      Date.now(),
      true,
    );
  };

  const handleStopSpeech = () => {
    azureSpeechService.stopSpeech();
    setIsSpeaking(false);
  };

  const handleReplayLastSpeech = () => {
    void azureSpeechService.replayLastSpeech(language);
  };

  const handleToggleLanguage = () => {
    const nextLang = language === 'en' ? 'ur' : 'en';
    void setLanguage(nextLang);
  };

  return (
    <View style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Top Header Bar */}
        <View
          style={[
            styles.headerBar,
            isRTL ? styles.rowReverse : styles.rowNormal,
          ]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={styles.backButton}
            onPress={onBack}>
            <Text style={styles.backIcon}>{isRTL ? '→' : '←'}</Text>
          </TouchableOpacity>

          <View
            style={[
              styles.headerBrandRow,
              isRTL ? styles.rowReverse : styles.rowNormal,
            ]}>
            <View style={styles.coachLogoCircle}>
              <Text style={styles.coachLogoText}>✦</Text>
            </View>
            <View style={isRTL ? styles.alignRight : styles.alignLeft}>
              <Text style={styles.headerTitle}>
                {strings.coach.headerTitle}
              </Text>
              <View style={styles.onlineRow}>
                <View style={styles.onlineDot} />
                <Text style={styles.onlineStatusText}>
                  {strings.coach.headerStatus}
                </Text>
              </View>
            </View>
          </View>

          {/* Language Toggle & Replay Action */}
          <View style={styles.headerActionRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Replay last speech"
              style={styles.replayHeaderBtn}
              onPress={handleReplayLastSpeech}>
              <Text style={styles.replayHeaderIcon}>↺</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Switch language"
              style={styles.langTogglePill}
              onPress={handleToggleLanguage}>
              <Text style={styles.langToggleText}>
                {language === 'en' ? 'اردو' : 'EN'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Real-time Coach Speaking Indicator Banner */}
        {isSpeaking && (
          <View
            style={[
              styles.speakingBanner,
              isRTL ? styles.rowReverse : styles.rowNormal,
            ]}>
            <View style={styles.speakingWaveRow}>
              <Text style={styles.speakingSpeakerIcon}>🔊</Text>
              <Text
                style={[styles.speakingText, isUr && styles.textRight]}
                numberOfLines={1}>
                {isUr ? 'کوچ بول رہا ہے...' : 'Coach is speaking...'}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Stop speech"
              style={styles.stopSpeechBtn}
              onPress={handleStopSpeech}>
              <Text style={styles.stopSpeechText}>
                ⏹ {isUr ? 'روکیں' : 'Stop'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Voice Listening Mode Indicator Banner */}
        {isListening && (
          <View style={styles.listeningBanner}>
            <Text style={styles.listeningPulseDot}>🔴</Text>
            <Text style={styles.listeningText}>
              {isUr
                ? 'سن رہے ہیں... (اردو میں بولیں)'
                : 'Listening... (Speak naturally in English)'}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Cancel listening"
              onPress={() => setIsListening(false)}
              style={styles.cancelListeningBtn}>
              <Text style={styles.cancelListeningText}>
                {isUr ? 'منسوخ' : 'Cancel'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* TODAY Divider */}
        <View style={styles.todayDividerWrap}>
          <Text style={styles.todayDividerText}>
            {strings.coach.todayDivider}
          </Text>
        </View>

        {/* Chat Messages ScrollView */}
        <ScrollView
          ref={scrollRef}
          style={styles.scrollView}
          contentContainerStyle={styles.chatContainer}
          scrollEnabled={true}
          bounces={true}
          alwaysBounceVertical={true}
          showsVerticalScrollIndicator={true}
          nestedScrollEnabled={true}
          directionalLockEnabled={true}
          keyboardShouldPersistTaps="handled">
          {messages.map(msg => {
            if (msg.sender === 'patient') {
              const primaryPatientText = isUr
                ? msg.text_ur || msg.text_en
                : msg.text_en || msg.text_ur;
              return (
                <View key={msg.id} style={styles.patientMessageWrap}>
                  <View style={styles.patientBubble}>
                    <Text
                      style={[
                        styles.patientTextPrimary,
                        isUr && styles.textRight,
                      ]}>
                      {primaryPatientText}
                    </Text>
                    {msg.text_ur ? (
                      <Text style={styles.hiddenA11y}>{msg.text_ur}</Text>
                    ) : null}
                    {msg.text_en ? (
                      <Text style={styles.hiddenA11y}>{msg.text_en}</Text>
                    ) : null}
                  </View>
                </View>
              );
            }

            const primaryCoachText = isUr ? msg.text_ur : msg.text_en;

            return (
              <View
                key={msg.id}
                style={[
                  styles.coachMessageRow,
                  isRTL ? styles.rowReverse : styles.rowNormal,
                ]}>
                <View style={styles.coachSmallAvatar}>
                  <Text style={styles.coachSmallAvatarText}>✦</Text>
                </View>

                <View style={styles.coachColumn}>
                  <View style={styles.coachBubble}>
                    <View style={styles.coachBubbleHeaderRow}>
                      <Text
                        style={[
                          styles.coachTextPrimary,
                          isUr && styles.coachTextUr,
                        ]}>
                        {primaryCoachText}
                      </Text>

                      {/* Speaker Replay Button on Message */}
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Listen to message"
                        style={styles.msgSpeakerBtn}
                        onPress={() => handleSpeakMessage(msg)}>
                        <Text style={styles.msgSpeakerIcon}>🔊</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Preserve hidden accessibility text for both languages */}
                    <Text style={styles.hiddenA11y}>{msg.text_en}</Text>
                    <Text style={styles.hiddenA11y}>{msg.text_ur}</Text>

                    {/* Citation Pills */}
                    {msg.citations && msg.citations.length > 0 && (
                      <View
                        style={[
                          styles.citationsRow,
                          isRTL ? styles.rowReverse : styles.rowNormal,
                        ]}>
                        {msg.citations.map(cit => (
                          <View key={cit.source_id} style={styles.citationPill}>
                            <Text style={styles.citationPillText}>
                              {isUr ? cit.label_ur : cit.label_en}
                            </Text>
                            {isUr ? (
                              <Text style={styles.hiddenA11y}>
                                {cit.label_en}
                              </Text>
                            ) : null}
                          </View>
                        ))}
                      </View>
                    )}
                  </View>

                  {/* Quick Action Chips */}
                  {msg.quick_actions && msg.quick_actions.length > 0 && (
                    <View
                      style={[
                        styles.quickActionsRow,
                        isRTL ? styles.rowReverse : styles.rowNormal,
                      ]}>
                      {msg.quick_actions.map(qa => (
                        <TouchableOpacity
                          key={qa.id}
                          style={styles.quickActionChip}
                          onPress={() =>
                            void handleSendMessage(
                              qa.action_type === 'show_exercise_guide'
                                ? (isUr ? 'کھڑے ہو کر ٹانگ سائیڈ میں کیسے اٹھائیں؟' : 'How do I perform Standing hip abduction?')
                                : (isUr ? 'کیا میری ورزش تبدیل ہو سکتی ہے؟' : 'Can I change my exercise prescription?'),
                            )
                          }>
                          <Text style={styles.quickActionChipText}>
                            {isUr ? qa.label_ur : qa.label_en}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </ScrollView>

        {/* Bottom Input Bar */}
        <View style={styles.inputBarWrapper}>
          <View
            style={[
              styles.inputCard,
              isRTL ? styles.rowReverse : styles.rowNormal,
            ]}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={isListening ? 'Stop listening' : 'Push to talk'}
              style={[styles.micIconBox, isListening && styles.micIconBoxActive]}
              onPress={handleToggleListening}>
              <Text style={styles.micIcon}>{isListening ? '⏹' : '🎙'}</Text>
            </TouchableOpacity>

            <View style={styles.inputCenter}>
              <TextInput
                style={[styles.textInput, isUr && styles.textRight]}
                value={inputText}
                onChangeText={setInputText}
                placeholder={
                  isUr
                    ? strings.coach.inputPlaceholderUr
                    : strings.coach.inputPlaceholderEn
                }
                placeholderTextColor={RehabIQTheme.colors.textMuted}
                onSubmitEditing={() => void handleSendMessage()}
              />
              <Text style={styles.hiddenA11y}>
                {strings.coach.inputPlaceholderUr}
              </Text>
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Send message"
              style={[styles.sendBtn, isSending && styles.sendBtnDisabled]}
              onPress={() => void handleSendMessage()}
              disabled={isSending}>
              <Text style={styles.sendBtnArrow}>{isRTL ? '←' : '→'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    minHeight: 0,
    backgroundColor: RehabIQTheme.colors.background,
  },
  flexOne: {
    flex: 1,
    minHeight: 0,
  },
  scrollView: {
    flex: 1,
  },
  rowNormal: {
    flexDirection: 'row',
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  alignLeft: {
    alignItems: 'flex-start',
  },
  alignRight: {
    alignItems: 'flex-end',
  },
  textRight: {
    textAlign: 'right',
  },
  headerBar: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: RehabIQTheme.spacing.xl,
    paddingVertical: RehabIQTheme.spacing.md,
    backgroundColor: RehabIQTheme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: RehabIQTheme.colors.borderSubtle,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: RehabIQTheme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: {
    fontSize: 16,
    color: RehabIQTheme.colors.textPrimary,
    fontWeight: '700',
  },
  headerBrandRow: {
    alignItems: 'center',
    gap: 10,
  },
  coachLogoCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: RehabIQTheme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coachLogoText: {
    color: '#F5D39B',
    fontSize: 16,
    fontWeight: '800',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: RehabIQTheme.colors.textPrimary,
  },
  onlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: RehabIQTheme.colors.sage,
    marginRight: 5,
  },
  onlineStatusText: {
    fontSize: 11,
    color: RehabIQTheme.colors.textSecondary,
  },
  headerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  replayHeaderBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replayHeaderIcon: {
    fontSize: 15,
    color: RehabIQTheme.colors.textSecondary,
  },
  langTogglePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RehabIQTheme.borderRadius.pill,
    backgroundColor: RehabIQTheme.colors.primary,
  },
  langToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  speakingBanner: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderBottomWidth: 1,
    borderBottomColor: '#10B981',
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  speakingWaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  speakingSpeakerIcon: {
    fontSize: 14,
  },
  speakingText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#059669',
    flex: 1,
  },
  stopSpeechBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderRadius: 12,
  },
  stopSpeechText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EF4444',
  },
  listeningBanner: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    borderBottomWidth: 1,
    borderBottomColor: '#F59E0B',
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listeningPulseDot: {
    fontSize: 12,
    marginRight: 6,
  },
  listeningText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#D97706',
    flex: 1,
  },
  cancelListeningBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.15)',
    borderRadius: 8,
  },
  cancelListeningText: {
    fontSize: 11,
    color: '#D97706',
    fontWeight: '600',
  },
  todayDividerWrap: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  todayDividerText: {
    fontSize: 10,
    fontWeight: '700',
    color: RehabIQTheme.colors.textMuted,
    letterSpacing: 1,
  },
  chatContainer: {
    flexGrow: 1,
    paddingHorizontal: RehabIQTheme.spacing.xl,
    paddingBottom: 28,
  },
  coachMessageRow: {
    alignItems: 'flex-end',
    marginBottom: RehabIQTheme.spacing.lg,
    gap: 8,
  },
  coachSmallAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: RehabIQTheme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  coachSmallAvatarText: {
    color: '#F5D39B',
    fontSize: 13,
    fontWeight: '800',
  },
  coachColumn: {
    flex: 1,
    maxWidth: '86%',
  },
  coachBubble: {
    backgroundColor: RehabIQTheme.colors.surface,
    borderRadius: RehabIQTheme.borderRadius.xl,
    padding: RehabIQTheme.spacing.lg,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.borderSubtle,
    ...RehabIQTheme.shadows.card,
  },
  coachBubbleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  coachTextPrimary: {
    fontSize: 14,
    color: RehabIQTheme.colors.textPrimary,
    lineHeight: 21,
    flex: 1,
  },
  coachTextUr: {
    fontSize: 16,
    textAlign: 'right',
    lineHeight: 26,
  },
  msgSpeakerBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  msgSpeakerIcon: {
    fontSize: 13,
  },
  citationsRow: {
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
  },
  citationPill: {
    backgroundColor: RehabIQTheme.colors.surfaceSage,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RehabIQTheme.borderRadius.pill,
  },
  citationPillText: {
    fontSize: 10,
    color: RehabIQTheme.colors.primary,
    fontWeight: '700',
  },
  quickActionsRow: {
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  quickActionChip: {
    backgroundColor: RehabIQTheme.colors.surface,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RehabIQTheme.borderRadius.pill,
  },
  quickActionChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: RehabIQTheme.colors.textPrimary,
  },
  patientMessageWrap: {
    alignItems: 'flex-end',
    marginBottom: RehabIQTheme.spacing.lg,
  },
  patientBubble: {
    backgroundColor: RehabIQTheme.colors.primaryPanel,
    borderRadius: RehabIQTheme.borderRadius.xl,
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: '80%',
  },
  patientTextPrimary: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 21,
  },
  inputBarWrapper: {
    paddingHorizontal: RehabIQTheme.spacing.xl,
    paddingVertical: RehabIQTheme.spacing.md,
    backgroundColor: RehabIQTheme.colors.background,
  },
  inputCard: {
    alignItems: 'center',
    backgroundColor: RehabIQTheme.colors.surface,
    borderRadius: RehabIQTheme.borderRadius.xl,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.borderSubtle,
    gap: 8,
  },
  micIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micIconBoxActive: {
    backgroundColor: '#F59E0B',
  },
  micIcon: {
    fontSize: 17,
  },
  inputCenter: {
    flex: 1,
  },
  textInput: {
    fontSize: 14,
    color: RehabIQTheme.colors.textPrimary,
    paddingVertical: 6,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: RehabIQTheme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.5,
  },
  sendBtnArrow: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  hiddenA11y: {
    fontSize: 1,
    height: 1,
    opacity: 0.01,
  },
});
