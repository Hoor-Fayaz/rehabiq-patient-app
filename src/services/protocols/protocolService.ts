import {
  ALL_SUPPORTED_EXERCISE_PROTOCOLS,
  applyTherapistProtocolApproval,
  ExerciseProtocol,
  getAnyExerciseProtocolByAppId,
  MOBIPHYSIO_EXERCISE_PROTOCOLS,
  REHAB246_EXERCISE_PROTOCOLS,
  TherapistProtocolApprovalPayload,
} from '../../data/exerciseProtocols';
import { apiClient } from '../api/apiClient';

/**
 * Manages fetching, caching, and role-checked therapist approval of MobiPhysio (5)
 * and REHAB24-6 (3) exercise protocols from the RehabIQ FastAPI backend.
 *
 * Patients have read-only access to approved protocols and can never modify clinical thresholds.
 */
export class ExerciseProtocolService {
  private protocolOverridesByAppId: Record<number, ExerciseProtocol> = {};

  public getProtocolForExercise(appExerciseId: number): ExerciseProtocol | null {
    return getAnyExerciseProtocolByAppId(appExerciseId, this.protocolOverridesByAppId);
  }

  public listLocalProtocols(): ExerciseProtocol[] {
    return ALL_SUPPORTED_EXERCISE_PROTOCOLS.map(
      p => this.protocolOverridesByAppId[p.exercise_id] ?? p,
    );
  }

  public listMobiPhysioProtocols(): ExerciseProtocol[] {
    return MOBIPHYSIO_EXERCISE_PROTOCOLS.map(
      p => this.protocolOverridesByAppId[p.exercise_id] ?? p,
    );
  }

  public listRehab246Protocols(): ExerciseProtocol[] {
    return REHAB246_EXERCISE_PROTOCOLS.map(
      p => this.protocolOverridesByAppId[p.exercise_id] ?? p,
    );
  }

  public setApprovedProtocolLocally(protocol: ExerciseProtocol): void {
    this.protocolOverridesByAppId[protocol.exercise_id] = protocol;
  }

  public clearOverrides(): void {
    this.protocolOverridesByAppId = {};
  }

  /**
   * Synchronizes therapist-approved protocols from the backend (`GET /api/v1/protocols`).
   * Gracefully retains local pending draft definitions if offline.
   */
  public async syncProtocolsFromBackend(): Promise<ExerciseProtocol[]> {
    try {
      const remoteProtocols = await apiClient.request<ExerciseProtocol[]>(
        '/protocols',
        { method: 'GET' },
      );
      if (Array.isArray(remoteProtocols)) {
        for (const proto of remoteProtocols) {
          if (proto && typeof proto.exercise_id === 'number') {
            this.protocolOverridesByAppId[proto.exercise_id] = proto;
          }
        }
      }
    } catch {
      // Offline fallback: local pending drafts remain safely non-activated
    }
    return this.listLocalProtocols();
  }

  /**
   * Role-guarded helper for approving a protocol version (therapist role only).
   */
  public approveProtocolWithRoleCheck(
    appExerciseId: number,
    payload: TherapistProtocolApprovalPayload,
  ): ExerciseProtocol {
    const base = this.getProtocolForExercise(appExerciseId);
    if (!base) {
      throw new Error(
        `No MobiPhysio protocol exists for exercise ID ${appExerciseId}.`,
      );
    }
    const approved = applyTherapistProtocolApproval(base, payload);
    this.protocolOverridesByAppId[appExerciseId] = approved;
    return approved;
  }
}

export const exerciseProtocolService = new ExerciseProtocolService();
