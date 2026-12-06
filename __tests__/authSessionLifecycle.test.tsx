import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { AppProvider, useAppContext } from '../src/context/AppContext';
import { LoginScreen } from '../src/screens/authentication/LoginScreen';
import { apiClient } from '../src/services/api/apiClient';
import {
  authService,
  isJwtStructurallyValidAndUnexpired,
} from '../src/services/authentication/authService';
import { PatientProfile } from '../src/types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mockStorageMap = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorageMap.get(key) ?? null),
    setItem: jest.fn(async (key: string, val: string) => {
      mockStorageMap.set(key, val);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStorageMap.delete(key);
    }),
  },
}));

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
    ScrollView: createMockComponent('ScrollView'),
    ActivityIndicator: createMockComponent('ActivityIndicator'),
    TouchableOpacity: createMockComponent('TouchableOpacity'),
    Platform: { OS: 'ios' },
    NativeModules: {},
    I18nManager: { isRTL: false, allowRTL: jest.fn() },
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
    StyleSheet: {
      create: (styles: Record<string, unknown>) => styles,
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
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
    Defs: createSvgMock('Defs'),
    Ellipse: createSvgMock('Ellipse'),
    G: createSvgMock('G'),
    Line: createSvgMock('Line'),
    LinearGradient: createSvgMock('LinearGradient'),
    Path: createSvgMock('Path'),
    Rect: createSvgMock('Rect'),
    Stop: createSvgMock('Stop'),
    Text: createSvgMock('SvgText'),
  };
});

function toBase64Url(obj: object): string {
  return Buffer.from(JSON.stringify(obj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = toBase64Url({ alg: 'HS256', typ: 'JWT' });
  const body = toBase64Url(payload);
  return `${header}.${body}.test-signature`;
}

const SAMPLE_PATIENT: PatientProfile = {
  patient_id: 'patient-ayesha-01',
  therapist_id: 'therapist-sana-01',
  full_name: 'Ayesha Malik',
  full_name_ur: 'عائشہ ملک',
  email: 'ayesha.malik@rehabiq.pk',
  preferred_language: 'en',
};

function makeJsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('RehabIQ JWT Authentication & Session Lifecycle', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mockStorageMap.clear();
    apiClient.setAccessToken(null);
    apiClient.setUnauthorizedHandler(null);
    apiClient.setBaseUrl('http://127.0.0.1:8000/api/v1');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    apiClient.setAccessToken(null);
    apiClient.setUnauthorizedHandler(null);
  });

  it('validates JWT structure and expiration locally before trusting persisted tokens', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const pastExp = Math.floor(Date.now() / 1000) - 60;

    const validToken = makeFakeJwt({
      sub: 'patient-ayesha-01',
      role: 'patient',
      exp: futureExp,
    });
    const expiredToken = makeFakeJwt({
      sub: 'patient-ayesha-01',
      role: 'patient',
      exp: pastExp,
    });
    const wrongRoleToken = makeFakeJwt({
      sub: 'therapist-sana-01',
      role: 'therapist',
      exp: futureExp,
    });

    expect(isJwtStructurallyValidAndUnexpired(validToken)).toBe(true);
    expect(isJwtStructurallyValidAndUnexpired(expiredToken)).toBe(false);
    expect(isJwtStructurallyValidAndUnexpired(wrongRoleToken)).toBe(false);
    expect(isJwtStructurallyValidAndUnexpired('not-a-jwt')).toBe(false);
  });

  it('clears expired token on startup, preserves preferred language, avoids 401 dashboard flood, and displays session-expired banner on LoginScreen', async () => {
    const expiredToken = makeFakeJwt({
      sub: 'patient-ayesha-01',
      role: 'patient',
      exp: Math.floor(Date.now() / 1000) - 3600,
    });
    mockStorageMap.set('@rehabiq/auth_token', expiredToken);
    mockStorageMap.set(
      '@rehabiq/patient_profile',
      JSON.stringify(SAMPLE_PATIENT),
    );
    mockStorageMap.set('@rehabiq/preferred_language', 'en');

    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let ctx!: ReturnType<typeof useAppContext>;
    const Probe: React.FC = () => {
      ctx = useAppContext();
      return !ctx.isAuthenticated ? <LoginScreen /> : null;
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <Probe />
        </AppProvider>,
      );
    });

    // Must NOT treat patient as authenticated or fire protected API calls with dead token
    expect(ctx.isAuthenticated).toBe(false);
    expect(ctx.patient).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // Must clear ONLY invalid auth credentials while preserving language preference
    expect(mockStorageMap.has('@rehabiq/auth_token')).toBe(false);
    expect(mockStorageMap.has('@rehabiq/patient_profile')).toBe(false);
    expect(mockStorageMap.get('@rehabiq/preferred_language')).toBe('en');

    // LoginScreen must show clear session-expired notice
    expect(ctx.sessionExpiredMessage).toBe(
      'Your session has expired. Please sign in again.',
    );
    const banner = renderer.root.findByProps({
      testID: 'session-expired-banner',
    });
    expect(banner).toBeTruthy();

    await act(async () => {
      renderer.unmount();
    });
  });

  it('clears server-rejected (401) persisted token on startup and redirects cleanly without showing cached dashboard', async () => {
    const unexpiredBadSigToken = makeFakeJwt({
      sub: 'patient-ayesha-01',
      role: 'patient',
      exp: Math.floor(Date.now() / 1000) + 7200,
    });
    mockStorageMap.set('@rehabiq/auth_token', unexpiredBadSigToken);
    mockStorageMap.set(
      '@rehabiq/patient_profile',
      JSON.stringify(SAMPLE_PATIENT),
    );

    const fetchMock = jest.fn(async (url: string) => {
      if (url.endsWith('/patients/me')) {
        return makeJsonResponse(401, { detail: 'Invalid or expired JWT token' });
      }
      throw new Error(`Unexpected request after 401: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let ctx!: ReturnType<typeof useAppContext>;
    const Probe: React.FC = () => {
      ctx = useAppContext();
      return null;
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <Probe />
        </AppProvider>,
      );
    });

    // Only /patients/me was called; no /assignments, /sessions, /recommendations flood!
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ctx.isAuthenticated).toBe(false);
    expect(ctx.patient).toBeNull();
    expect(ctx.sessionExpiredMessage).toContain('expired');
    expect(mockStorageMap.has('@rehabiq/auth_token')).toBe(false);
    expect(apiClient.getAccessToken()).toBeNull();

    await act(async () => {
      renderer.unmount();
    });
  });

  it('restores a valid session on app restart, handles mid-session 401 once without looping, and restores access cleanly after re-login', async () => {
    const validToken1 = makeFakeJwt({
      sub: 'patient-ayesha-01',
      role: 'patient',
      exp: Math.floor(Date.now() / 1000) + 7200,
    });
    const validToken2 = makeFakeJwt({
      sub: 'patient-ayesha-01',
      role: 'patient',
      exp: Math.floor(Date.now() / 1000) + 86400,
    });

    mockStorageMap.set('@rehabiq/auth_token', validToken1);
    mockStorageMap.set(
      '@rehabiq/patient_profile',
      JSON.stringify(SAMPLE_PATIENT),
    );

    let expireTokenNow = false;
    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (url.endsWith('/auth/login')) {
        return makeJsonResponse(200, {
          access_token: validToken2,
          token_type: 'bearer',
          role: 'patient',
          patient: SAMPLE_PATIENT,
        });
      }
      if (expireTokenNow && authHeader === `Bearer ${validToken1}`) {
        return makeJsonResponse(401, { detail: 'Invalid or expired JWT token' });
      }
      if (url.endsWith('/patients/me')) {
        return makeJsonResponse(200, SAMPLE_PATIENT);
      }
      if (url.endsWith('/patients/me/assignments')) {
        return makeJsonResponse(200, [
          {
            assignment_id: 'assign-ayesha-06',
            patient_id: 'patient-ayesha-01',
            exercise_id: 6,
            target_range: 50,
            prescribed_sets: 4,
            prescribed_reps: 15,
            status: 'unlocked',
          },
        ]);
      }
      if (url.endsWith('/sessions') || url.endsWith('/patients/me/recommendations')) {
        return makeJsonResponse(200, []);
      }
      return makeJsonResponse(200, []);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let ctx!: ReturnType<typeof useAppContext>;
    const Probe: React.FC = () => {
      ctx = useAppContext();
      return null;
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <Probe />
        </AppProvider>,
      );
    });

    // 1. Valid session restored cleanly on restart
    expect(ctx.isAuthenticated).toBe(true);
    expect(ctx.patient?.email).toBe('ayesha.malik@rehabiq.pk');
    expect(ctx.exercises.find(e => e.exercise_id === 6)?.isUnlocked).toBe(true);

    // 2. Simulate token expiring mid-session -> 3 parallel 401s clear session cleanly ONCE
    expireTokenNow = true;
    await act(async () => {
      await ctx.refreshPatientData();
    });

    expect(ctx.isAuthenticated).toBe(false);
    expect(ctx.patient).toBeNull();
    expect(ctx.sessionExpiredMessage).toBe(
      'Your session has expired. Please sign in again.',
    );
    expect(apiClient.getAccessToken()).toBeNull();
    expect(mockStorageMap.has('@rehabiq/auth_token')).toBe(false);

    // Calling refreshPatientData again while signed out is a safe no-op (no repeated 401s)
    const callsBeforeNoop = fetchMock.mock.calls.length;
    await act(async () => {
      await ctx.refreshPatientData();
    });
    expect(fetchMock.mock.calls.length).toBe(callsBeforeNoop);

    // 3. Re-login issues fresh token, clears banner, and restores full access
    await act(async () => {
      await ctx.login('ayesha.malik@rehabiq.pk', 'RehabIQ2026!');
    });

    expect(ctx.isAuthenticated).toBe(true);
    expect(ctx.sessionExpiredMessage).toBeNull();
    expect(apiClient.getAccessToken()).toBe(validToken2);
    expect(mockStorageMap.get('@rehabiq/auth_token')).toBe(validToken2);
    expect(ctx.exercises.find(e => e.exercise_id === 6)?.isUnlocked).toBe(true);

    // 4. Logout clears credentials cleanly
    await act(async () => {
      ctx.logout();
    });
    expect(ctx.isAuthenticated).toBe(false);
    expect(await authService.loadPersistedSession()).toBeNull();

    await act(async () => {
      renderer.unmount();
    });
  });

  it('does not trigger session-expired banner when /auth/login returns 401 for wrong password', async () => {
    const fetchMock = jest.fn(async () =>
      makeJsonResponse(401, { detail: 'Invalid email or password' }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let ctx!: ReturnType<typeof useAppContext>;
    const Probe: React.FC = () => {
      ctx = useAppContext();
      return null;
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <AppProvider>
          <Probe />
        </AppProvider>,
      );
    });

    let caughtErr: unknown = null;
    await act(async () => {
      try {
        await ctx.login('ayesha.malik@rehabiq.pk', 'WrongPass!');
      } catch (err) {
        caughtErr = err;
      }
    });

    expect(caughtErr).toBeInstanceOf(Error);
    expect((caughtErr as Error).message).toBe('Invalid email or password');
    expect(ctx.sessionExpiredMessage).toBeNull();
    expect(ctx.isAuthenticated).toBe(false);

    await act(async () => {
      renderer.unmount();
    });
  });
});
