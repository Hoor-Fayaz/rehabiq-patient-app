export const ANDROID_EMULATOR_API_BASE_URL = 'http://10.0.2.2:8000/api/v1';
export const LOCALHOST_API_BASE_URL = 'http://127.0.0.1:8000/api/v1';
export const PHYSICAL_DEVICE_LAN_API_BASE_URL = 'http://192.168.1.13:8000/api/v1';

/**
 * Safely detects the active React Native Platform.OS ('android' | 'ios' | 'host')
 * without breaking headless Node.js test environments.
 */
export function detectRuntimePlatformOs(): string {
  try {
    const rn = require('react-native');
    if (rn?.Platform?.OS && typeof rn.Platform.OS === 'string') {
      return rn.Platform.OS;
    }
  } catch {
    // Running in headless Node environment where react-native Flow entry isn't active
  }
  return 'host';
}

/**
 * Resolves the default FastAPI base URL for the active React Native platform:
 * - Android Emulator: `http://10.0.2.2:8000/api/v1` (routes to host machine 127.0.0.1:8000)
 * - Physical iOS / Android Device on LAN: `http://192.168.1.7:8000/api/v1`
 * - iOS Simulator / Host Test Environment: `http://127.0.0.1:8000/api/v1`
 * Can be overridden at runtime via `apiClient.setBaseUrl(...)` or the Login Screen URL input.
 */
export function getDefaultApiBaseUrl(
  platformOs: string = detectRuntimePlatformOs(),
): string {
  if (platformOs === 'android') {
    return ANDROID_EMULATOR_API_BASE_URL;
  }
  // Detect if running on a real iOS physical device (Platform.isPad / Platform.constants.isTesting / etc)
  try {
    const rn = require('react-native');
    if (rn?.Platform?.OS === 'ios' && !rn?.Platform?.constants?.isTesting) {
      // In iOS Simulator, navigator.product or simulator name can indicate device vs sim.
      // Providing LAN IP by default allows physical iPhone to connect seamlessly over Wi-Fi.
      return PHYSICAL_DEVICE_LAN_API_BASE_URL;
    }
  } catch {
    // Fallback to localhost for Node tests
  }
  return LOCALHOST_API_BASE_URL;
}

export class ApiError extends Error {
  public status: number;
  public detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export class RehabIQApiClient {
  private baseUrl: string = getDefaultApiBaseUrl();
  private accessToken: string | null = null;

  public setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/+$/, '');
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  public getAccessToken(): string | null {
    return this.accessToken;
  }

  public async request<T>(
    path: string,
    options: RequestInit & { timeoutMs?: number } = {},
  ): Promise<T> {
    const { timeoutMs = 12000, ...fetchOptions } = options;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(fetchOptions.headers as Record<string, string>),
    };

    if (!(fetchOptions.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const signal = controller ? controller.signal : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    let response: Response;
    try {
      response = await fetch(url, {
        ...fetchOptions,
        headers,
        signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new ApiError(
          408,
          `Connection timed out (${Math.round(timeoutMs / 1000)}s) connecting to ${this.baseUrl}. Check that the backend is running and reachable on Wi-Fi.`,
        );
      }
      const rawMsg = err?.message || String(err);
      if (rawMsg.includes('Network request failed') || rawMsg.includes('Failed to fetch')) {
        throw new ApiError(
          0,
          `Cannot connect to backend server at ${this.baseUrl}. Please check your Wi-Fi network connection and server settings.`,
        );
      }
      throw err;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errJson = await response.json();
        detail = errJson.detail || errJson.message || detail;
      } catch {
        // Ignore JSON parse failure
      }
      throw new ApiError(response.status, detail);
    }

    return (await response.json()) as T;
  }

  public async get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  public async post<T>(path: string, body?: any): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }
}

export const apiClient = new RehabIQApiClient();
