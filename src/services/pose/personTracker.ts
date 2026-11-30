import { DetectedPersonCandidate, PoseSourceType } from '../../types';

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type TrackingLifecycleState =
  | 'SEARCHING'
  | 'DETECTED'
  | 'LOCKED'
  | 'TEMPORARILY_LOST'
  | 'REACQUIRING';

export type PatientFocusStatus =
  | 'unlocked'
  | 'auto_locked'
  | 'explicit_locked'
  | 'multiple_need_selection'
  | 'lost'
  | 'searching'
  | 'reacquiring';

export interface PatientProfile {
  trackId: string;
  aspectRatio: number;
  estimatedHeight: number;
  estimatedWidth: number;
  isExplicitLock: boolean;
  lastSeenMs: number;
}

export interface TrackedPerson extends DetectedPersonCandidate {
  trackId: string;
  personLabel: string; // e.g. "Person 1", "Person 2"
  framesLost: number;
  lastSeenMs: number;
  isLockedPatient: boolean;
}

function computeIoU(boxA: BoundingBox, boxB: BoundingBox): number {
  const xA = Math.max(boxA.minX, boxB.minX);
  const yA = Math.max(boxA.minY, boxB.minY);
  const xB = Math.min(boxA.maxX, boxB.maxX);
  const yB = Math.min(boxA.maxY, boxB.maxY);

  const interWidth = Math.max(0, xB - xA);
  const interHeight = Math.max(0, yB - yA);
  const interArea = interWidth * interHeight;

  const boxAArea = Math.max(1e-5, (boxA.maxX - boxA.minX) * (boxA.maxY - boxA.minY));
  const boxBArea = Math.max(1e-5, (boxB.maxX - boxB.minX) * (boxB.maxY - boxB.minY));

  return interArea / (boxAArea + boxBArea - interArea);
}

/**
 * Multi-Person Persistent Tracker & Focus Lock Engine.
 * 1. Assigns persistent track IDs across frames based on IoU and spatial centroid proximity.
 * 2. Implements Patient Focus Mode: locks onto one patient, ignoring background people.
 * 3. Tolerates brief occlusions (up to 45 frames / ~1.5s).
 * 4. Never transfers locked patient identity to another person when the patient exits.
 */
export class PersonTracker {
  private tracks: Map<string, TrackedPerson> = new Map();
  private nextTrackNum: number = 1;
  private lockedTrackId: string | null = null;
  private isExplicitLock: boolean = false;
  private maxLostFrames: number;
  private trackingState: TrackingLifecycleState = 'SEARCHING';
  private lastKnownPatientProfile: PatientProfile | null = null;
  private reacquisitionWindowMs: number = 15000; // 15s window to reacquire returning patient

  constructor(maxLostFrames: number = 45, reacquisitionWindowMs: number = 15000) {
    this.maxLostFrames = maxLostFrames;
    this.reacquisitionWindowMs = reacquisitionWindowMs;
  }

  public getTrackingState(): TrackingLifecycleState {
    return this.trackingState;
  }

  public update(
    candidates: DetectedPersonCandidate[],
    timestampMs: number = Date.now(),
  ): {
    trackedPeople: TrackedPerson[];
    lockedPerson: TrackedPerson | null;
    focusStatus: PatientFocusStatus;
    trackingState: TrackingLifecycleState;
  } {
    const updatedTracks = new Map<string, TrackedPerson>();
    const unmatchedCandidates = [...candidates];
    const existingTrackIds = Array.from(this.tracks.keys());

    // 1. Match candidates to existing tracks using minimum cost (IoU + centroid distance + height ratio)
    const matches: Array<{ trackId: string; candIdx: number; cost: number }> = [];

    for (const trackId of existingTrackIds) {
      const track = this.tracks.get(trackId)!;
      for (let cIdx = 0; cIdx < unmatchedCandidates.length; cIdx++) {
        const cand = unmatchedCandidates[cIdx];
        const iou = computeIoU(track.boundingBox, cand.boundingBox);
        const dist = Math.hypot(track.centerX - cand.centerX, track.centerY - cand.centerY);
        const heightRatio =
          Math.min(
            track.boundingBox.maxY - track.boundingBox.minY,
            cand.boundingBox.maxY - cand.boundingBox.minY,
          ) /
          Math.max(
            1e-4,
            Math.max(
              track.boundingBox.maxY - track.boundingBox.minY,
              cand.boundingBox.maxY - cand.boundingBox.minY,
            ),
          );

        // Matching cost: lower is better match
        const cost = 0.45 * (1.0 - iou) + 0.40 * dist + 0.15 * (1.0 - heightRatio);

        if (dist <= 0.40 && (iou > 0.05 || dist <= 0.25)) {
          matches.push({ trackId, candIdx: cIdx, cost });
        }
      }
    }

    // Sort matches by lowest cost
    matches.sort((a, b) => a.cost - b.cost);

    const usedTracks = new Set<string>();
    const usedCandidates = new Set<number>();

    for (const match of matches) {
      if (usedTracks.has(match.trackId) || usedCandidates.has(match.candIdx)) {
        continue;
      }
      usedTracks.add(match.trackId);
      usedCandidates.add(match.candIdx);

      const existing = this.tracks.get(match.trackId)!;
      const cand = unmatchedCandidates[match.candIdx];

      updatedTracks.set(match.trackId, {
        ...cand,
        trackId: match.trackId,
        personId: match.trackId,
        personLabel: existing.personLabel,
        framesLost: 0,
        lastSeenMs: timestampMs,
        isLockedPatient: match.trackId === this.lockedTrackId,
      });
    }

    // 2. Add new tracks for unmatched candidates
    for (let cIdx = 0; cIdx < unmatchedCandidates.length; cIdx++) {
      if (!usedCandidates.has(cIdx)) {
        const cand = unmatchedCandidates[cIdx];
        const trackId = `track-${this.nextTrackNum++}`;
        const personLabel = `Person ${this.tracks.size + 1}`;

        updatedTracks.set(trackId, {
          ...cand,
          trackId,
          personId: trackId,
          personLabel,
          framesLost: 0,
          lastSeenMs: timestampMs,
          isLockedPatient: trackId === this.lockedTrackId,
        });
      }
    }

    // 3. Keep unmatched existing tracks within maxLostFrames (coasting / occlusion)
    for (const trackId of existingTrackIds) {
      if (!usedTracks.has(trackId)) {
        const track = this.tracks.get(trackId)!;
        const newLost = track.framesLost + 1;
        if (newLost <= this.maxLostFrames) {
          updatedTracks.set(trackId, {
            ...track,
            framesLost: newLost,
            isLockedPatient: trackId === this.lockedTrackId,
          });
        } else if (trackId === this.lockedTrackId) {
          // Track is evicted after exceeding maxLostFrames.
          // Clear dangling lockedTrackId reference so it never locks onto a dead track!
          this.lockedTrackId = null;
        }
      }
    }

    this.tracks = updatedTracks;

    // 4. Resolve Active Focus State and Deterministic Lifecycle Transitions
    const activePeople = Array.from(this.tracks.values()).filter(t => t.framesLost === 0);
    let lockedPerson: TrackedPerson | null = null;
    let focusStatus: PatientFocusStatus = 'unlocked';

    if (this.lockedTrackId) {
      const lockedTrack = this.tracks.get(this.lockedTrackId);
      if (lockedTrack && lockedTrack.framesLost === 0) {
        // Locked patient is actively visible
        lockedPerson = lockedTrack;
        focusStatus = this.isExplicitLock ? 'explicit_locked' : 'auto_locked';
        this.trackingState = 'LOCKED';

        // Continuously refresh patient profile for seamless reacquisition if lost later
        const bw = Math.max(1e-4, lockedTrack.boundingBox.maxX - lockedTrack.boundingBox.minX);
        const bh = Math.max(1e-4, lockedTrack.boundingBox.maxY - lockedTrack.boundingBox.minY);
        this.lastKnownPatientProfile = {
          trackId: lockedTrack.trackId,
          aspectRatio: bw / bh,
          estimatedHeight: bh,
          estimatedWidth: bw,
          isExplicitLock: this.isExplicitLock,
          lastSeenMs: timestampMs,
        };
      } else if (lockedTrack && lockedTrack.framesLost <= this.maxLostFrames) {
        // Locked patient is briefly occluded / left frame (within short coasting window)
        lockedPerson = null;
        focusStatus = 'lost';
        this.trackingState = 'TEMPORARILY_LOST';
      } else {
        // Track truly lost
        this.lockedTrackId = null;
        lockedPerson = null;
        focusStatus = 'lost';
        this.trackingState = 'TEMPORARILY_LOST';
      }
    } else {
      // No active locked track currently in tracks
      if (activePeople.length === 0) {
        // No one in view
        if (
          this.lastKnownPatientProfile &&
          timestampMs - this.lastKnownPatientProfile.lastSeenMs < this.reacquisitionWindowMs
        ) {
          // Patient was recently locked and left the frame
          this.trackingState = 'TEMPORARILY_LOST';
          focusStatus = 'lost';
        } else {
          // No recent patient or reacquisition window expired
          this.trackingState = 'SEARCHING';
          focusStatus = 'unlocked';
          this.lastKnownPatientProfile = null;
        }
        lockedPerson = null;
      } else if (activePeople.length === 1) {
        // Exactly one person in view
        const single = activePeople[0];

        if (
          this.lastKnownPatientProfile &&
          timestampMs - this.lastKnownPatientProfile.lastSeenMs < this.reacquisitionWindowMs
        ) {
          // Automatic reacquisition of returning patient!
          this.lockedTrackId = single.trackId;
          this.isExplicitLock = this.lastKnownPatientProfile.isExplicitLock;
          single.isLockedPatient = true;
          lockedPerson = single;
          this.trackingState = 'LOCKED';
          focusStatus = this.isExplicitLock ? 'explicit_locked' : 'auto_locked';

          // Update profile
          const bw = Math.max(1e-4, single.boundingBox.maxX - single.boundingBox.minX);
          const bh = Math.max(1e-4, single.boundingBox.maxY - single.boundingBox.minY);
          this.lastKnownPatientProfile = {
            trackId: single.trackId,
            aspectRatio: bw / bh,
            estimatedHeight: bh,
            estimatedWidth: bw,
            isExplicitLock: this.isExplicitLock,
            lastSeenMs: timestampMs,
          };
        } else {
          // Initial single person auto-lock
          this.lockedTrackId = single.trackId;
          this.isExplicitLock = false;
          single.isLockedPatient = true;
          lockedPerson = single;
          this.trackingState = 'LOCKED';
          focusStatus = 'auto_locked';

          const bw = Math.max(1e-4, single.boundingBox.maxX - single.boundingBox.minX);
          const bh = Math.max(1e-4, single.boundingBox.maxY - single.boundingBox.minY);
          this.lastKnownPatientProfile = {
            trackId: single.trackId,
            aspectRatio: bw / bh,
            estimatedHeight: bh,
            estimatedWidth: bw,
            isExplicitLock: false,
            lastSeenMs: timestampMs,
          };
        }
      } else {
        // Multiple people in view
        if (
          this.lastKnownPatientProfile &&
          timestampMs - this.lastKnownPatientProfile.lastSeenMs < this.reacquisitionWindowMs
        ) {
          // Compare returning candidates against last known patient profile
          const prof = this.lastKnownPatientProfile;
          const scored = activePeople.map(cand => {
            const cw = Math.max(1e-4, cand.boundingBox.maxX - cand.boundingBox.minX);
            const ch = Math.max(1e-4, cand.boundingBox.maxY - cand.boundingBox.minY);
            const car = cw / ch;

            const heightSim = Math.min(ch, prof.estimatedHeight) / Math.max(ch, prof.estimatedHeight);
            const arSim = 1.0 - Math.min(1.0, Math.abs(car - prof.aspectRatio) / prof.aspectRatio);
            const totalScore = 0.5 * heightSim + 0.5 * arSim;
            return { cand, score: totalScore };
          });

          scored.sort((a, b) => b.score - a.score);
          const best = scored[0];
          const secondBest = scored[1];

          // Unambiguous reacquisition if best candidate is a clear match
          if (best.score >= 0.70 && (!secondBest || best.score >= secondBest.score + 0.20)) {
            this.lockedTrackId = best.cand.trackId;
            this.isExplicitLock = prof.isExplicitLock;
            best.cand.isLockedPatient = true;
            lockedPerson = best.cand;
            this.trackingState = 'LOCKED';
            focusStatus = this.isExplicitLock ? 'explicit_locked' : 'auto_locked';
          } else {
            // Ambiguous identity between multiple people: require explicit user selection
            this.trackingState = 'DETECTED';
            focusStatus = 'multiple_need_selection';
            lockedPerson = null;
          }
        } else {
          this.trackingState = 'DETECTED';
          focusStatus = 'multiple_need_selection';
          lockedPerson = null;
        }
      }
    }

    return {
      trackedPeople: Array.from(this.tracks.values()),
      lockedPerson,
      focusStatus,
      trackingState: this.trackingState,
    };
  }

  public lockTrack(trackId: string): boolean {
    if (this.tracks.has(trackId)) {
      this.lockedTrackId = trackId;
      this.isExplicitLock = true;
      for (const [id, t] of this.tracks.entries()) {
        t.isLockedPatient = id === trackId;
      }
      const t = this.tracks.get(trackId)!;
      const bw = Math.max(1e-4, t.boundingBox.maxX - t.boundingBox.minX);
      const bh = Math.max(1e-4, t.boundingBox.maxY - t.boundingBox.minY);
      this.lastKnownPatientProfile = {
        trackId,
        aspectRatio: bw / bh,
        estimatedHeight: bh,
        estimatedWidth: bw,
        isExplicitLock: true,
        lastSeenMs: Date.now(),
      };
      this.trackingState = 'LOCKED';
      return true;
    }
    return false;
  }

  public unlock(): void {
    this.lockedTrackId = null;
    this.isExplicitLock = false;
    this.lastKnownPatientProfile = null;
    this.trackingState = 'SEARCHING';
    for (const t of this.tracks.values()) {
      t.isLockedPatient = false;
    }
  }

  public getLockedTrackId(): string | null {
    return this.lockedTrackId;
  }

  public findTrackAtPoint(normX: number, normY: number): TrackedPerson | null {
    const active = Array.from(this.tracks.values()).filter(t => t.framesLost === 0);
    if (active.length === 0) return null;

    // Check bounding box containment first (with generous padding for face/head taps)
    const containing = active.filter(
      t =>
        normX >= t.boundingBox.minX - 0.06 &&
        normX <= t.boundingBox.maxX + 0.06 &&
        normY >= t.boundingBox.minY - 0.08 &&
        normY <= t.boundingBox.maxY + 0.06,
    );

    const candidates = containing.length > 0 ? containing : active;
    let closest = candidates[0];
    let minDist = Math.hypot(normX - closest.centerX, normY - closest.centerY);

    for (let i = 1; i < candidates.length; i++) {
      const dist = Math.hypot(normX - candidates[i].centerX, normY - candidates[i].centerY);
      if (dist < minDist) {
        minDist = dist;
        closest = candidates[i];
      }
    }

    return closest;
  }

  public reset(): void {
    this.tracks.clear();
    this.nextTrackNum = 1;
    this.lockedTrackId = null;
    this.isExplicitLock = false;
    this.trackingState = 'SEARCHING';
    this.lastKnownPatientProfile = null;
  }
}
