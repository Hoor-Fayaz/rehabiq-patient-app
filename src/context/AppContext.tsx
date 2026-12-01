import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { I18nManager } from 'react-native';
import { FIXED_12_EXERCISES } from '../constants/exercises';
import { getStrings, isRTL as checkIsRTL, LocalizationStrings } from '../localization';
import { authService } from '../services/authentication/authService';
import { temporalModelService } from '../services/inference/temporalModelService';
import { exerciseProtocolService } from '../services/protocols/protocolService';
import {
  resolveExercisesWithAssignments,
  sessionService,
} from '../services/sessions/sessionService';
import {
  ShareSubmissionResult,
  sharingService,
} from '../services/sharing/sharingService';
import { azureSpeechService } from '../services/speech/azureSpeechService';
import {
  ExerciseSessionRecord,
  ExerciseWithAssignment,
  PatientProfile,
  PoseSourceType,
  SharingMode,
  SupportedLanguage,
  TemporalModelName,
  TherapistRecommendation,
} from '../types';

const LANGUAGE_STORAGE_KEY = '@rehabiq/preferred_language';

async function loadPersistedLanguage(): Promise<SupportedLanguage | null> {
  try {
    const AsyncStorageMod = require('@react-native-async-storage/async-storage');
    const storage = AsyncStorageMod?.default ?? AsyncStorageMod;
    if (storage && typeof storage.getItem === 'function') {
      const val = await storage.getItem(LANGUAGE_STORAGE_KEY);
      if (val === 'en' || val === 'ur') {
        return val;
      }
    }
  } catch {
    // Ignore in headless test environment
  }
  return null;
}

async function savePersistedLanguage(lang: SupportedLanguage): Promise<void> {
  try {
    const AsyncStorageMod = require('@react-native-async-storage/async-storage');
    const storage = AsyncStorageMod?.default ?? AsyncStorageMod;
    if (storage && typeof storage.setItem === 'function') {
      await storage.setItem(LANGUAGE_STORAGE_KEY, lang);
    }
  } catch {
    // Ignore in headless test environment
  }
}

export interface AppContextValue {
  patient: PatientProfile | null;
  isAuthenticated: boolean;
  backendConnected: boolean;
  backendError: string | null;
  language: SupportedLanguage;
  isRTL: boolean;
  strings: LocalizationStrings;
  exercises: ExerciseWithAssignment[];
  sessions: ExerciseSessionRecord[];
  recommendations: TherapistRecommendation[];
  poseSource: PoseSourceType;
  selectedTemporalModel: TemporalModelName;
  voiceGuidanceEnabled: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  setLanguage: (lang: SupportedLanguage) => Promise<void>;
  setPoseSource: (source: PoseSourceType) => void;
  setSelectedTemporalModel: (model: TemporalModelName) => void;
  setVoiceGuidanceEnabled: (enabled: boolean) => void;
  refreshPatientData: () => Promise<void>;
  recordCompletedSession: (
    session: ExerciseSessionRecord,
  ) => Promise<ExerciseSessionRecord>;
  submitSharingChoice: (params: {
    session: ExerciseSessionRecord;
    mode: SharingMode;
    consentGiven: boolean;
    localVideoUri?: string | null;
  }) => Promise<ShareSubmissionResult>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export const AppProvider: React.FC<{
  children: React.ReactNode;
  initialLanguage?: SupportedLanguage;
}> = ({ children, initialLanguage = 'en' }) => {
  const [patient, setPatient] = useState<PatientProfile | null>(null);
  const [backendConnected, setBackendConnected] = useState<boolean>(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [language, setLanguageState] =
    useState<SupportedLanguage>(initialLanguage);
  const explicitLanguageChosenRef = useRef<boolean>(false);

  const [exercises, setExercises] = useState<ExerciseWithAssignment[]>(() =>
    resolveExercisesWithAssignments([]),
  );
  const [sessions, setSessions] = useState<ExerciseSessionRecord[]>([]);
  const [recommendations, setRecommendations] = useState<
    TherapistRecommendation[]
  >([]);
  const [poseSource, setPoseSource] = useState<PoseSourceType>('MediaPipe');
  const [selectedTemporalModel, setSelectedTemporalModelState] =
    useState<TemporalModelName>('LSTM');
  const [voiceGuidanceEnabled, setVoiceGuidanceEnabledState] =
    useState<boolean>(true);

  const setLanguage = useCallback(async (lang: SupportedLanguage) => {
    explicitLanguageChosenRef.current = true;
    setLanguageState(lang);
    const rtl = checkIsRTL(lang);
    if (I18nManager.isRTL !== rtl) {
      I18nManager.allowRTL(rtl);
    }
    await savePersistedLanguage(lang);
    try {
      await authService.updatePreferredLanguage(lang);
    } catch {
      // Backend language sync is best-effort if not yet authenticated
    }
  }, []);

  const setSelectedTemporalModel = useCallback((model: TemporalModelName) => {
    temporalModelService.setSelectedModel(model);
    setSelectedTemporalModelState(model);
  }, []);

  const setVoiceGuidanceEnabled = useCallback((enabled: boolean) => {
    azureSpeechService.setEnabled(enabled);
    setVoiceGuidanceEnabledState(enabled);
  }, []);

  const refreshPatientData = useCallback(async () => {
    setBackendError(null);
    try {
      const [assignmentsData, sessionsData, recsData] = await Promise.all([
        sessionService.fetchPatientAssignments(),
        sessionService.fetchPatientSessions(),
        sessionService.fetchApprovedRecommendations(),
      ]);
      void exerciseProtocolService.syncProtocolsFromBackend();
      setExercises(resolveExercisesWithAssignments(assignmentsData));
      setSessions(sessionsData);
      setRecommendations(recsData);
      setBackendConnected(true);
    } catch (err) {
      setBackendConnected(false);
      setBackendError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch data from FastAPI backend.',
      );
      throw err;
    }
  }, []);

  useEffect(() => {
    void loadPersistedLanguage().then(savedLang => {
      if (savedLang && !explicitLanguageChosenRef.current) {
        setLanguageState(savedLang);
      }
    });
    void authService.loadPersistedSession().then(session => {
      if (session) {
        setPatient(session.patient);
        setBackendConnected(true);
        void refreshPatientData().catch(() => {});
      }
    });
  }, [refreshPatientData]);

  const login = useCallback(
    async (email: string, password: string) => {
      setBackendError(null);
      const loginResp = await authService.loginPatient(email, password);
      setPatient(loginResp.patient);
      if (
        !explicitLanguageChosenRef.current &&
        loginResp.patient.preferred_language
      ) {
        setLanguageState(loginResp.patient.preferred_language);
      } else if (explicitLanguageChosenRef.current) {
        try {
          await authService.updatePreferredLanguage(language);
        } catch {
          // Best-effort sync
        }
      }
      setBackendConnected(true);
      await refreshPatientData();
    },
    [language, refreshPatientData],
  );

  const logout = useCallback(() => {
    authService.logout();
    setPatient(null);
    setBackendConnected(false);
    setExercises(
      FIXED_12_EXERCISES.map(ex => ({
        ...ex,
        assignment: null,
        isUnlocked: false,
      })),
    );
    setSessions([]);
    setRecommendations([]);
  }, []);

  const recordCompletedSession = useCallback(
    async (
      session: ExerciseSessionRecord,
    ): Promise<ExerciseSessionRecord> => {
      try {
        const saved = await sessionService.submitCompletedSession({
          assignment_id: session.assignment_id,
          exercise_id: session.exercise_id,
          started_at: session.started_at,
          completed_at: session.completed_at ?? new Date().toISOString(),
          rep_count: session.rep_count,
          sets_completed: session.sets_completed,
          mean_form_score: session.mean_form_score,
          post_session_pain: session.post_session_pain,
          repetition_metrics: session.repetition_metrics.map(m => ({
            rep_no: m.rep_no,
            set_no: m.set_no,
            form_score: m.form_score,
            peak_angle_deg: m.peak_angle_deg,
            target_angle_deg: m.target_angle_deg,
            violation_flags: m.violation_flags,
            temporal_classification: m.temporal_classification,
            temporal_model_used: m.temporal_model_used,
            timestamp_ms: m.timestamp_ms,
          })),
          detected_violations: session.detected_violations,
          ...(session.assessment_report
            ? { assessment_report: session.assessment_report }
            : {}),
        });
        setSessions(prev => [saved, ...prev]);
        return saved;
      } catch (err) {
        setBackendError(
          err instanceof Error
            ? `Session stored locally until backend reconnects: ${err.message}`
            : 'Session stored locally.',
        );
        setSessions(prev => [session, ...prev]);
        return session;
      }
    },
    [],
  );

  const submitSharingChoice = useCallback(
    async (params: {
      session: ExerciseSessionRecord;
      mode: SharingMode;
      consentGiven: boolean;
      localVideoUri?: string | null;
    }): Promise<ShareSubmissionResult> => {
      const result = await sharingService.submitSessionSharingChoice(params);
      setSessions(prev =>
        prev.map(s =>
          s.session_id === params.session.session_id
            ? {
                ...s,
                share_preference: result.sharePreference,
                report: result.report,
              }
            : s,
        ),
      );
      return result;
    },
    [],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      patient,
      isAuthenticated: patient !== null,
      backendConnected,
      backendError,
      language,
      isRTL: checkIsRTL(language),
      strings: getStrings(language),
      exercises,
      sessions,
      recommendations,
      poseSource,
      selectedTemporalModel,
      voiceGuidanceEnabled,
      login,
      logout,
      setLanguage,
      setPoseSource,
      setSelectedTemporalModel,
      setVoiceGuidanceEnabled,
      refreshPatientData,
      recordCompletedSession,
      submitSharingChoice,
    }),
    [
      patient,
      backendConnected,
      backendError,
      language,
      exercises,
      sessions,
      recommendations,
      poseSource,
      selectedTemporalModel,
      voiceGuidanceEnabled,
      login,
      logout,
      setLanguage,
      setSelectedTemporalModel,
      setVoiceGuidanceEnabled,
      refreshPatientData,
      recordCompletedSession,
      submitSharingChoice,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useAppContext = (): AppContextValue => {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside an AppProvider');
  }
  return ctx;
};
