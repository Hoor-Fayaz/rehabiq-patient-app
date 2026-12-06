import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus, I18nManager } from 'react-native';
import { SUPPORTED_EXERCISES } from '../constants/exercises';
import { getStrings, isRTL as checkIsRTL, LocalizationStrings } from '../localization';
import { ApiError, apiClient } from '../services/api/apiClient';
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
  isRestoringSession: boolean;
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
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
  refreshAssignments: () => Promise<ExerciseWithAssignment[]>;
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
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<
    string | null
  >(null);
  const [backendConnected, setBackendConnected] = useState<boolean>(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [language, setLanguageState] =
    useState<SupportedLanguage>(initialLanguage);
  const explicitLanguageChosenRef = useRef<boolean>(false);
  const languageRef = useRef<SupportedLanguage>(initialLanguage);
  const sessionExpiryHandledRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const exercisesRef = useRef<ExerciseWithAssignment[]>(
    resolveExercisesWithAssignments([]),
  );
  const [exercises, setExercisesState] = useState<ExerciseWithAssignment[]>(
    () => exercisesRef.current,
  );
  const setExercises = useCallback((next: ExerciseWithAssignment[]) => {
    exercisesRef.current = next;
    setExercisesState(next);
  }, []);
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

  const clearSessionExpiredMessage = useCallback(() => {
    setSessionExpiredMessage(null);
  }, []);

  const resetAuthenticatedState = useCallback(() => {
    setPatient(null);
    setBackendConnected(false);
    setBackendError(null);
    setExercises(
      SUPPORTED_EXERCISES.map(ex => ({
        ...ex,
        assignment: null,
        isUnlocked: false,
      })),
    );
    setSessions([]);
    setRecommendations([]);
  }, [setExercises]);

  /**
   * Single-flight handler for expired/invalid JWT sessions (either during startup
   * validation or upon an HTTP 401 on any protected API call).
   * Clears ONLY invalid auth credentials, prevents repeated 401s / redirect loops,
   * and navigates cleanly back to the LoginScreen with a localized notice.
   */
  const handleSessionExpired = useCallback(() => {
    if (sessionExpiryHandledRef.current) {
      return;
    }
    sessionExpiryHandledRef.current = true;
    authService.logout();
    if (!isMountedRef.current) {
      return;
    }
    resetAuthenticatedState();
    const localized = getStrings(languageRef.current);
    setSessionExpiredMessage(localized.auth.sessionExpiredMessage);
  }, [resetAuthenticatedState]);

  const refreshAssignments = useCallback(async (): Promise<
    ExerciseWithAssignment[]
  > => {
    if (!apiClient.getAccessToken()) {
      return exercisesRef.current;
    }
    try {
      const assignmentsData = await sessionService.fetchPatientAssignments();
      const resolved = resolveExercisesWithAssignments(assignmentsData);
      if (isMountedRef.current) {
        setExercises(resolved);
        setBackendConnected(true);
        setBackendError(null);
      }
      return resolved;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleSessionExpired();
      }
      return exercisesRef.current;
    }
  }, [handleSessionExpired, setExercises]);

  const refreshPatientData = useCallback(async () => {
    if (!apiClient.getAccessToken()) {
      return;
    }
    setBackendError(null);
    try {
      const [assignmentsData, sessionsData, recsData] = await Promise.all([
        sessionService.fetchPatientAssignments(),
        sessionService.fetchPatientSessions(),
        sessionService.fetchApprovedRecommendations(),
      ]);
      if (!isMountedRef.current) {
        return;
      }
      void exerciseProtocolService.syncProtocolsFromBackend();
      setExercises(resolveExercisesWithAssignments(assignmentsData));
      setSessions(sessionsData);
      setRecommendations(recsData);
      setBackendConnected(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      if (!isMountedRef.current) {
        return;
      }
      setBackendConnected(false);
      setBackendError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch data from FastAPI backend.',
      );
      throw err;
    }
  }, [handleSessionExpired, setExercises]);

  // Refresh therapist assignments automatically whenever patient returns to foreground
  useEffect(() => {
    if (!patient || !AppState || typeof AppState.addEventListener !== 'function') {
      return;
    }
    const sub = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        if (nextState === 'active') {
          void refreshAssignments();
        }
      },
    );
    return () => {
      if (sub && typeof sub.remove === 'function') {
        sub.remove();
      }
    };
  }, [patient, refreshAssignments]);

  // Register global 401 handler on apiClient so any protected endpoint triggers clean sign-out
  useEffect(() => {
    apiClient.setUnauthorizedHandler(() => {
      handleSessionExpired();
    });
    return () => {
      apiClient.setUnauthorizedHandler(null);
    };
  }, [handleSessionExpired]);

  useEffect(() => {
    let cancelled = false;

    void loadPersistedLanguage().then(savedLang => {
      if (!cancelled && savedLang && !explicitLanguageChosenRef.current) {
        setLanguageState(savedLang);
      }
    });

    void apiClient
      .initialize()
      .then(() => {
        if (cancelled) return null;
        return authService.restoreValidatedSession();
      })
      .then(result => {
        if (cancelled || !result) return;

        if (result.status === 'valid') {
          sessionExpiryHandledRef.current = false;
          setSessionExpiredMessage(null);
          setPatient(result.patient);
          setBackendConnected(true);
          void refreshPatientData().catch(() => {});
        } else if (result.status === 'expired') {
          handleSessionExpired();
        } else if (result.status === 'unreachable') {
          setBackendConnected(false);
          setBackendError(result.errorMessage);
        }
      })
      .finally(() => {
        if (!cancelled) setIsRestoringSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [handleSessionExpired, refreshPatientData]);

  const login = useCallback(
    async (email: string, password: string) => {
      sessionExpiryHandledRef.current = false;
      setSessionExpiredMessage(null);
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
    sessionExpiryHandledRef.current = false;
    setSessionExpiredMessage(null);
    authService.logout();
    resetAuthenticatedState();
  }, [resetAuthenticatedState]);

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
          working_side: session.working_side,
          repetition_metrics: session.repetition_metrics
            .filter(m => m.is_accepted !== false)
            .map(m => ({
            rep_no: m.rep_no,
            set_no: m.set_no,
            form_score: m.form_score,
            peak_angle_deg: m.peak_angle_deg,
            target_angle_deg: m.target_angle_deg,
            violation_flags: m.violation_flags,
            temporal_classification: m.temporal_classification,
            temporal_model_used: m.temporal_model_used,
            timestamp_ms: m.timestamp_ms,
            working_side: m.working_side,
          })),
          detected_violations: session.detected_violations,
          ...(session.assessment_report
            ? { assessment_report: session.assessment_report }
            : {}),
        });
        setSessions(prev => [saved, ...prev]);
        return saved;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleSessionExpired();
          return session;
        }
        setBackendError(
          err instanceof Error
            ? `Session stored locally until backend reconnects: ${err.message}`
            : 'Session stored locally.',
        );
        setSessions(prev => [session, ...prev]);
        return session;
      }
    },
    [handleSessionExpired],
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
      isRestoringSession,
      sessionExpiredMessage,
      clearSessionExpiredMessage,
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
      refreshAssignments,
      recordCompletedSession,
      submitSharingChoice,
    }),
    [
      patient,
      isRestoringSession,
      sessionExpiredMessage,
      clearSessionExpiredMessage,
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
      refreshAssignments,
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
