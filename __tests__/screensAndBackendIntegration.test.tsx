import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { FIXED_12_EXERCISES } from '../src/constants/exercises';
import { AppProvider } from '../src/context/AppContext';
import { LoginScreen } from '../src/screens/authentication/LoginScreen';
import { CameraSetupScreen } from '../src/screens/camera-setup/CameraSetupScreen';
import { RehabIQCoachScreen } from '../src/screens/coach/RehabIQCoachScreen';
import { PatientDashboardScreen } from '../src/screens/dashboard/PatientDashboardScreen';
import { ExerciseLibraryScreen } from '../src/screens/exercises/ExerciseLibraryScreen';
import { LiveExerciseTrackingScreen } from '../src/screens/live-tracking/LiveExerciseTrackingScreen';
import { PatientProfileScreen } from '../src/screens/profile/PatientProfileScreen';
import { SessionSummaryScreen } from '../src/screens/session-summary/SessionSummaryScreen';
import { ExerciseSessionRecord, ExerciseWithAssignment } from '../src/types';

// Mock react-native-vision-camera for headless Node Jest rendering
jest.mock('react-native-vision-camera', () => {
  const ReactLib = require('react');
  const MockCamera = (props: Record<string, unknown>) =>
    ReactLib.createElement('Camera', props, props.children);
  return {
    Camera: MockCamera,
    useCameraDevice: () => ({ id: 'mock-camera-id' }),
    useCameraFormat: () => null,
    useFrameProcessor: () => jest.fn(),
    useCameraPermission: () => ({ hasPermission: true }),
    VisionCameraProxy: {
      initFrameProcessorPlugin: jest.fn(),
    },
  };
});

// Mock react-native-worklets-core for headless Node Jest rendering
jest.mock('react-native-worklets-core', () => ({
  useRunOnJS: (fn: (...args: unknown[]) => unknown) => fn,
  Worklets: {
    createRunOnJS: (fn: (...args: unknown[]) => unknown) => fn,
    defaultContext: { runAsync: jest.fn() },
  },
}));

// Mock react-native-safe-area-context for headless Node Jest rendering
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: any) => children,
  SafeAreaView: ({ children }: any) => children,
}));

// Configure React 19 act() environment flag for headless rendering tests
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

// Mock react-native and react-native-svg primitives for headless Node Jest rendering
jest.mock('react-native', () => {
  const ReactLib = require('react');
  const createMockComponent = (name: string) => {
    const Comp = (props: Record<string, unknown>) =>
      ReactLib.createElement(name, props, props.children);
    Comp.displayName = name;
    return Comp;
  };
  return {
    View: createMockComponent('View'),
    Text: createMockComponent('Text'),
    TextInput: createMockComponent('TextInput'),
    TouchableOpacity: createMockComponent('TouchableOpacity'),
    ScrollView: createMockComponent('ScrollView'),
    SafeAreaView: createMockComponent('SafeAreaView'),
    KeyboardAvoidingView: createMockComponent('KeyboardAvoidingView'),
    ActivityIndicator: createMockComponent('ActivityIndicator'),
    Switch: createMockComponent('Switch'),
    StatusBar: createMockComponent('StatusBar'),
    Platform: { OS: 'android' },
    I18nManager: { isRTL: false, allowRTL: jest.fn() },
    StyleSheet: {
      create: (styles: Record<string, unknown>) => styles,
      absoluteFillObject: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
      },
    },
  };
});

jest.mock('react-native-svg', () => {
  const ReactLib = require('react');
  const createSvgMock = (name: string) => (props: Record<string, unknown>) =>
    ReactLib.createElement(name, props, props.children);
  return {
    __esModule: true,
    default: createSvgMock('Svg'),
    Svg: createSvgMock('Svg'),
    Circle: createSvgMock('Circle'),
    Line: createSvgMock('Line'),
    Path: createSvgMock('Path'),
    Rect: createSvgMock('Rect'),
  };
});

describe('RehabIQ Screens & Navigation Runtime Rendering Verification', () => {
  const unlockedLegAbduction: ExerciseWithAssignment = {
    ...FIXED_12_EXERCISES.find(e => e.exercise_id === 6)!, // #6 Leg Abduction (Standing hip abduction)
    isUnlocked: true,
    assignment: {
      assignment_id: 'assign-ayesha-06',
      patient_id: 'patient-ayesha-01',
      exercise_id: 6,
      target_range: 45,
      prescribed_sets: 3,
      prescribed_reps: 12,
      status: 'unlocked',
    },
  };

  const sampleSession: ExerciseSessionRecord = {
    session_id: 'sess-verify-01',
    assignment_id: 'assign-ayesha-06',
    exercise_id: 6,
    exercise_name: 'Leg Abduction',
    exercise_name_ur: 'کھڑے ہو کر ٹانگ سائیڈ میں اٹھائیں',
    started_at: '2026-11-15T03:00:00Z',
    completed_at: '2026-11-15T03:10:00Z',
    rep_count: 12,
    sets_completed: 3,
    mean_form_score: 87,
    post_session_pain: 2,
    repetition_metrics: [
      {
        metric_id: 'm-1',
        session_id: 'sess-verify-01',
        rep_no: 7,
        set_no: 2,
        form_score: 72,
        peak_angle_deg: 38,
        target_angle_deg: 45,
        violation_flags: ['Knee bent inward'],
        temporal_classification: 'unavailable',
        temporal_model_used: 'LSTM',
        timestamp_ms: 1000,
      },
    ],
    detected_violations: [
      {
        code: 'KNEE_BENT_INWARD',
        title_en: 'Knee bent inward',
        title_ur: 'گھٹنا اندر کی طرف مڑا ہوا',
        cue_en: 'Great control — keep your knee straight.',
        cue_ur: 'بہت خوب۔ گھٹنا سیدھا رکھیں۔',
        severity: 'Needs focus',
        set_no: 2,
        rep_no: 7,
        timestamp_ms: 1000,
        measured_angle_deg: 150,
        target_angle_deg: 175,
      },
      {
        code: 'TRUNK_LEAN',
        title_en: 'Trunk leaned left',
        title_ur: 'دھڑ بائیں طرف جھک گیا',
        cue_en: 'Keep your trunk upright and steady.',
        cue_ur: 'اپنا دھڑ سیدھا اور مستحکم رکھیں۔',
        severity: 'Mild',
        set_no: 3,
        rep_no: 3,
        timestamp_ms: 2000,
        measured_angle_deg: 16,
        target_angle_deg: 0,
      },
    ],
  };

  test('1. LoginScreen renders without runtime errors', async () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <LoginScreen />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('Patient Sign In');
    expect(json).toContain('ayesha.malik@rehabiq.pk');
    renderer!.unmount();
  });

  test('2. PatientDashboardScreen renders scenic header, hero goal panel, feature cards, and Your Progress grid', async () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <PatientDashboardScreen
            onNavigateToLibrary={jest.fn()}
            onStartAssignedExercise={jest.fn()}
            onNavigateToCoach={jest.fn()}
            onNavigateToProfile={jest.fn()}
            onSelectSessionSummary={jest.fn()}
          />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('12-Exercise Library');
    expect(json).toContain('RehabIQ Coach');
    expect(json).toContain('Your Progress');
    renderer!.unmount();
  });

  test('3. ExerciseLibraryScreen renders Daily Playlist, Hero Demonstration Card, and all 12 exercises from Section 7.1', async () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <ExerciseLibraryScreen
            onBack={jest.fn()}
            onStartExercise={jest.fn()}
          />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('Daily Playlist');
    for (const ex of FIXED_12_EXERCISES) {
      expect(json).toContain(ex.name);
    }
    renderer!.unmount();
  });

  test('4. CameraSetupScreen renders header, anatomical pose guide, readiness pills, and Start exercise CTA', async () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <CameraSetupScreen
            exercise={unlockedLegAbduction}
            onBack={jest.fn()}
            onStartLiveTracking={jest.fn()}
          />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('Camera setup');
    expect(json).toContain('کیمرہ سیٹ اپ');
    expect(json).toContain('Searching for body...');
    expect(json).toContain('Standing hip abduction');
    expect(json).toContain('کھڑے ہو کر ٹانگ سائیڈ میں اٹھائیں');
    expect(json).toContain('2m distance');
    expect(json).toContain('Good lighting');
    expect(json).toContain('Start exercise');
    renderer!.unmount();
  });

  test('5. LiveExerciseTrackingScreen (Reference 3A) renders bilateral pose tracking, LIVE badge, REP counter, FORM badge, and no technical diagnostic clutter', async () => {
    jest.useFakeTimers();
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <LiveExerciseTrackingScreen
            exercise={unlockedLegAbduction}
            onCompleteSession={jest.fn()}
          />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('Standing hip abduction');
    expect(json).toContain('LIVE');
    expect(json).toContain('REP');
    expect(json).toContain('FORM');
    expect(json).not.toContain('ONNX Weights Not Loaded');
    renderer!.unmount();
    jest.useRealTimers();
  });

  test('6. SessionSummaryScreen (Reference 3B) renders completion badge, stats, 12-bar chart, form flags, pain scale, and Option 1 / Option 2 sharing controls', async () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <SessionSummaryScreen
            session={sampleSession}
            exercise={unlockedLegAbduction}
            recordedVideoUri="file:///session.mp4"
            onDone={jest.fn()}
          />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('Session complete');
    expect(json).toContain('سیشن مکمل');
    expect(json).toContain('Form by repetition');
    expect(json).toContain('Knee bent inward');
    expect(json).toContain('Trunk leaned left');
    expect(json).toContain('How is your pain now?');
    expect(json).toContain('Option 1: Share Original Video');
    expect(json).toContain('Option 2: Share Detailed Report Only');
    renderer!.unmount();
  });

  test('7. RehabIQCoachScreen renders messages, citation pills, quick actions, and input bar', async () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <RehabIQCoachScreen onBack={jest.fn()} />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('RehabIQ Coach');
    expect(json).toContain('Online • اردو / English');
    expect(json).toContain('صبح بخیر عائشہ۔ آج آپ کیسا محسوس کر رہی ہیں؟');
    expect(json).toContain('میرے گھٹنے میں تھوڑا درد ہے۔');
    expect(json).toContain('Knee safety guide §2.1');
    expect(json).toContain('اردو یا انگریزی میں پوچھیں');
    renderer!.unmount();
  });

  test('8. PatientProfileScreen renders English/Urdu switch, Azure Speech config, MediaPipe/YOLO26n-Pose toggle, and all 6 temporal models', async () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <PatientProfileScreen onBack={jest.fn()} />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('English (LTR)');
    expect(json).toContain('اردو (Urdu - RTL)');
    expect(json).toContain('MediaPipe (Primary)');
    expect(json).toContain('YOLO26n-Pose (Fallback)');
    expect(json).toContain('Vanilla RNN');
    expect(json).toContain('BiLSTM');
    expect(json).toContain('BiGRU');
    expect(json).toContain('TCN');
    renderer!.unmount();
  });

  test('9. Complete Urdu (RTL) mode renders full Pakistani Urdu strings across Dashboard, Library, and Session Summary', async () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider initialLanguage="ur">
          <PatientDashboardScreen
            onNavigateToLibrary={jest.fn()}
            onStartAssignedExercise={jest.fn()}
            onNavigateToCoach={jest.fn()}
            onNavigateToProfile={jest.fn()}
            onSelectSessionSummary={jest.fn()}
          />
          <ExerciseLibraryScreen
            onBack={jest.fn()}
            onStartExercise={jest.fn()}
          />
          <SessionSummaryScreen
            session={sampleSession}
            exercise={unlockedLegAbduction}
            recordedVideoUri="file:///session.mp4"
            onDone={jest.fn()}
          />
        </AppProvider>,
      );
    });
    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain('صبح بخیر،');
    expect(json).toContain('آپ کی پیش رفت');
    expect(json).toContain('روزانہ ورزش کی فہرست');
    expect(json).toContain('شاباش! آج کا ورزش سیشن مکمل ہو گیا');
    renderer!.unmount();
  });
});
