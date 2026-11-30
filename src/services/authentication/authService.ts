import { PatientProfile, SupportedLanguage } from '../../types';
import { apiClient } from '../api/apiClient';

const AUTH_TOKEN_KEY = '@rehabiq/auth_token';
const PATIENT_PROFILE_KEY = '@rehabiq/patient_profile';

function getStorage() {
  try {
    const AsyncStorageMod = require('@react-native-async-storage/async-storage');
    return AsyncStorageMod?.default ?? AsyncStorageMod;
  } catch {
    return null;
  }
}

export interface LoginResponse {
  access_token: string;
  token_type: 'bearer';
  role: 'patient' | 'therapist';
  patient: PatientProfile;
}

export class AuthenticationService {
  /**
   * Authenticates a patient against the FastAPI OAuth2/JWT endpoint (/api/v1/auth/login).
   * Enforces role-based access: only patient accounts are permitted in the patient mobile app.
   */
  public async loginPatient(
    email: string,
    password: string,
  ): Promise<LoginResponse> {
    const response = await apiClient.request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        password,
      }),
    });

    if (response.role !== 'patient') {
      throw new Error(
        'Access denied: Physiotherapist accounts must use the web dashboard, not the patient mobile application.',
      );
    }

    apiClient.setAccessToken(response.access_token);
    await this.persistSession(response.access_token, response.patient);
    return response;
  }

  public async persistSession(
    token: string,
    patient: PatientProfile,
  ): Promise<void> {
    const storage = getStorage();
    if (storage && typeof storage.setItem === 'function') {
      try {
        await storage.setItem(AUTH_TOKEN_KEY, token);
        await storage.setItem(PATIENT_PROFILE_KEY, JSON.stringify(patient));
      } catch {
        // Best effort in test environments
      }
    }
  }

  public async loadPersistedSession(): Promise<{
    token: string;
    patient: PatientProfile;
  } | null> {
    const storage = getStorage();
    if (storage && typeof storage.getItem === 'function') {
      try {
        const token = await storage.getItem(AUTH_TOKEN_KEY);
        const patientRaw = await storage.getItem(PATIENT_PROFILE_KEY);
        if (token && patientRaw) {
          const patient = JSON.parse(patientRaw) as PatientProfile;
          apiClient.setAccessToken(token);
          return { token, patient };
        }
      } catch {
        // Fall through
      }
    }
    return null;
  }

  public async clearPersistedSession(): Promise<void> {
    const storage = getStorage();
    if (storage && typeof storage.removeItem === 'function') {
      try {
        await storage.removeItem(AUTH_TOKEN_KEY);
        await storage.removeItem(PATIENT_PROFILE_KEY);
      } catch {
        // Fall through
      }
    }
  }

  public async fetchCurrentPatientProfile(): Promise<PatientProfile> {
    return apiClient.request<PatientProfile>('/patients/me', {
      method: 'GET',
    });
  }

  public async updatePreferredLanguage(
    language: SupportedLanguage,
  ): Promise<PatientProfile> {
    return apiClient.request<PatientProfile>('/patients/me/language', {
      method: 'PATCH',
      body: JSON.stringify({ preferred_language: language }),
    });
  }

  public logout(): void {
    apiClient.setAccessToken(null);
    void this.clearPersistedSession();
  }
}

export const authService = new AuthenticationService();
