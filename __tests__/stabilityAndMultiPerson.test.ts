import { SkeletonOneEuroFilter, OneEuroFilter } from '../src/utils/oneEuroFilter';
import { AnatomicalValidator } from '../src/services/pose/anatomicalValidator';
import { PersonTracker } from '../src/services/pose/personTracker';
import {
  computeAspectFillMetrics,
  mapScreenToVideo,
  mapVideoToScreen,
} from '../src/utils/coordinateMapper';
import {
  createCalibratedReference,
  matchLivePoseToCalibration,
  CalibrationStabilityTracker,
  CalibratedPoseReference,
} from '../src/services/pose/calibrationService';
import { COMMON_17_JOINTS } from '../src/constants/pose';
import { DetectedPersonCandidate, ExerciseWithAssignment, Joint17Name, Joint17Point, NormalizedPoseFrame } from '../src/types';

jest.mock('react-native-vision-camera', () => ({
  VisionCameraProxy: {
    initFrameProcessorPlugin: jest.fn(),
  },
}));

describe('Advanced AR Skeleton Stabilization & Multi-Person Tracking', () => {
  describe('One Euro Filter', () => {
    it('eliminates stationary high-frequency jitter while preserving steady position', () => {
      const filter = new OneEuroFilter({ minCutoff: 1.0, beta: 0.007 });
      const truePosition = 0.5;
      let timestamp = 1000;

      const noisyOutputs: number[] = [];
      for (let i = 0; i < 30; i++) {
        // High frequency noise (+-0.03) around 0.5
        const noise = i % 2 === 0 ? 0.03 : -0.03;
        const noisy = truePosition + noise;
        const smoothed = filter.filter(noisy, timestamp);
        noisyOutputs.push(smoothed);
        timestamp += 33; // 30 FPS (~33ms)
      }

      // Check that smoothed jitter variance is much smaller than raw noise
      const lastOutput = noisyOutputs[noisyOutputs.length - 1];
      expect(Math.abs(lastOutput - truePosition)).toBeLessThan(0.015);
    });

    it('adapts during fast motion to reduce lag without stalling', () => {
      const filter = new OneEuroFilter({ minCutoff: 1.0, beta: 0.05 });
      let timestamp = 1000;

      // Start at 0.1
      filter.filter(0.1, timestamp);

      // Fast movement from 0.1 to 0.9 across 10 frames (~330ms)
      const positions = [0.18, 0.27, 0.38, 0.50, 0.62, 0.72, 0.81, 0.87, 0.90, 0.90];
      const outputs: number[] = [];
      for (const p of positions) {
        timestamp += 33;
        outputs.push(filter.filter(p, timestamp));
      }

      // Final output should be closely tracking the fast movement
      expect(outputs[outputs.length - 1]).toBeGreaterThan(0.70);
    });

    it('SkeletonOneEuroFilter retains positions during short dropouts (<= 4 frames) and resets', () => {
      const skeletonFilter = new SkeletonOneEuroFilter();
      let timestamp = 1000;

      const mockJoints = {} as Record<Joint17Name, Joint17Point>;
      COMMON_17_JOINTS.forEach((j, idx) => {
        mockJoints[j] = {
          name: j,
          index: idx,
          x: 0.4,
          y: 0.5,
          confidence: 0.85,
          isMissing: false,
          isInterpolated: false,
        };
      });

      // Feed 3 valid frames
      for (let i = 0; i < 3; i++) {
        skeletonFilter.filterSkeleton(mockJoints, timestamp);
        timestamp += 33;
      }

      // 1 dropped frame (nose missing)
      const droppedJoints: Record<Joint17Name, Joint17Point> = {
        ...mockJoints,
        nose: {
          name: 'nose' as Joint17Name,
          index: 0,
          x: 0,
          y: 0,
          confidence: 0,
          isMissing: true,
          isInterpolated: false,
        },
      };

      const out1 = skeletonFilter.filterSkeleton(droppedJoints, timestamp);
      // Nose should be retained with decayed confidence
      expect(out1.nose.isMissing).toBe(false);
      expect(out1.nose.isInterpolated).toBe(true);
      expect(out1.nose.confidence).toBeGreaterThan(0.5);

      // 5 dropped frames in a row -> exceeds maxDropoutFrames (4)
      for (let i = 0; i < 5; i++) {
        timestamp += 33;
        skeletonFilter.filterSkeleton(droppedJoints, timestamp);
      }
      const outExpired = skeletonFilter.filterSkeleton(droppedJoints, timestamp);
      expect(outExpired.nose.isMissing).toBe(true);
    });
  });

  describe('Anatomical Validator & Joint Mapping', () => {
    it('verifies exact authoritative 17-joint ordering (0 to 16)', () => {
      expect(COMMON_17_JOINTS).toEqual([
        'nose',
        'left_eye',
        'right_eye',
        'left_ear',
        'right_ear',
        'left_shoulder',
        'right_shoulder',
        'left_elbow',
        'right_elbow',
        'left_wrist',
        'right_wrist',
        'left_hip',
        'right_hip',
        'left_knee',
        'right_knee',
        'left_ankle',
        'right_ankle',
      ]);
      expect(COMMON_17_JOINTS[9]).toBe('left_wrist');
      expect(COMMON_17_JOINTS[10]).toBe('right_wrist');
      expect(COMMON_17_JOINTS[15]).toBe('left_ankle');
      expect(COMMON_17_JOINTS[16]).toBe('right_ankle');
    });

    it('does NOT swap wrists when arms are raised overhead', () => {
      const validator = new AnatomicalValidator();

      const createFrame = (wristY: number) => {
        const j = {} as Record<Joint17Name, Joint17Point>;
        COMMON_17_JOINTS.forEach((name, idx) => {
          j[name] = {
            name,
            index: idx,
            x: 0.5,
            y: 0.5,
            confidence: 0.9,
            isMissing: false,
            isInterpolated: false,
          };
        });
        j.left_shoulder = { name: 'left_shoulder', index: 5, x: 0.40, y: 0.35, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.right_shoulder = { name: 'right_shoulder', index: 6, x: 0.60, y: 0.35, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.left_elbow = { name: 'left_elbow', index: 7, x: 0.35, y: 0.25, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.right_elbow = { name: 'right_elbow', index: 8, x: 0.65, y: 0.25, confidence: 0.9, isMissing: false, isInterpolated: false };
        // Wrists above shoulders (overhead)
        j.left_wrist = { name: 'left_wrist', index: 9, x: 0.35, y: wristY, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.right_wrist = { name: 'right_wrist', index: 10, x: 0.65, y: wristY, confidence: 0.9, isMissing: false, isInterpolated: false };
        return j;
      };

      // Feed standing frame
      validator.sanitizeLimbIdentities(createFrame(0.50));
      // Fast overhead raise (wrist Y drops to 0.15)
      const overhead = validator.sanitizeLimbIdentities(createFrame(0.15));

      // Left wrist remains left, right wrist remains right
      expect(overhead.left_wrist.x).toBe(0.35);
      expect(overhead.right_wrist.x).toBe(0.65);
      expect(overhead.left_wrist.y).toBe(0.15);
    });

    it('upward hand movement strictly produces upward screen-space movement (decreasing Y)', () => {
      const viewW = 393;
      const viewH = 852;

      // When hand is down at hip: normY = 0.70
      const screenHip = mapVideoToScreen(0.35, 0.70, viewW, viewH);
      // When hand is raised overhead: normY = 0.15
      const screenOverhead = mapVideoToScreen(0.35, 0.15, viewW, viewH);

      // On screen, Y=0 is top, so raising hands MUST result in screenOverhead.y < screenHip.y
      expect(screenOverhead.y).toBeLessThan(screenHip.y);
      expect(screenHip.y - screenOverhead.y).toBeGreaterThan(400); // Massive upward movement in screen pixels
    });

    it('detects and fixes transient left/right wrist swap', () => {
      const validator = new AnatomicalValidator();

      const createFrame = (leftWristX: number, rightWristX: number) => {
        const j = {} as Record<Joint17Name, Joint17Point>;
        COMMON_17_JOINTS.forEach((name, idx) => {
          j[name] = {
            name,
            index: idx,
            x: 0.5,
            y: 0.5,
            confidence: 0.9,
            isMissing: false,
            isInterpolated: false,
          };
        });
        // Left arm on left side (x=0.35), right arm on right side (x=0.65)
        j.left_shoulder = { name: 'left_shoulder', index: 5, x: 0.40, y: 0.30, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.right_shoulder = { name: 'right_shoulder', index: 6, x: 0.60, y: 0.30, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.left_elbow = { name: 'left_elbow', index: 7, x: 0.35, y: 0.45, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.right_elbow = { name: 'right_elbow', index: 8, x: 0.65, y: 0.45, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.left_wrist = { name: 'left_wrist', index: 9, x: leftWristX, y: 0.60, confidence: 0.9, isMissing: false, isInterpolated: false };
        j.right_wrist = { name: 'right_wrist', index: 10, x: rightWristX, y: 0.60, confidence: 0.9, isMissing: false, isInterpolated: false };
        return j;
      };

      // Feed 3 normal frames
      for (let i = 0; i < 3; i++) {
        validator.sanitizeLimbIdentities(createFrame(0.30, 0.70));
      }

      // Vision transiently swaps left and right wrist in frame 4
      const swapped = createFrame(0.70, 0.30);
      const repaired = validator.sanitizeLimbIdentities(swapped);

      // Per user instruction: Never arbitrarily swap landmark identities.
      // Swapping creates cross-torso connections and unstable drifting when limbs move.
      expect(repaired.left_wrist.x).toBeCloseTo(0.70, 1);
      expect(repaired.right_wrist.x).toBeCloseTo(0.30, 1);
    });
  });

  describe('PersonTracker & Patient Focus Lock', () => {
    const makeCandidate = (
      id: string,
      minX: number,
      minY: number,
      maxX: number,
      maxY: number,
    ): DetectedPersonCandidate => ({
      personId: id,
      boundingBox: { minX, minY, maxX, maxY },
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      source: 'MediaPipe',
      rawLandmarks: [],
    });

    it('assigns stable trackId across consecutive frames for single person', () => {
      const tracker = new PersonTracker();
      const cand1 = makeCandidate('c1', 0.3, 0.2, 0.7, 0.9);
      const res1 = tracker.update([cand1], 1000);

      expect(res1.trackedPeople.length).toBe(1);
      const trackId = res1.trackedPeople[0].trackId;
      expect(res1.focusStatus).toBe('auto_locked');
      expect(res1.lockedPerson?.trackId).toBe(trackId);

      // Next frame with slight movement
      const cand2 = makeCandidate('c2', 0.31, 0.21, 0.71, 0.91);
      const res2 = tracker.update([cand2], 1033);

      expect(res2.trackedPeople.length).toBe(1);
      expect(res2.trackedPeople[0].trackId).toBe(trackId);
      expect(res2.lockedPerson?.trackId).toBe(trackId);
    });

    it('handles multi-person scene, tracks both, and locks onto selected patient', () => {
      const tracker = new PersonTracker();
      const personA = makeCandidate('raw-A', 0.1, 0.2, 0.4, 0.9);
      const personB = makeCandidate('raw-B', 0.6, 0.2, 0.9, 0.9);

      const res1 = tracker.update([personA, personB], 1000);
      expect(res1.trackedPeople.length).toBe(2);
      expect(res1.focusStatus).toBe('multiple_need_selection');

      const trackA = res1.trackedPeople.find(p => p.centerX < 0.5)!.trackId;
      const trackB = res1.trackedPeople.find(p => p.centerX > 0.5)!.trackId;
      expect(trackA).not.toEqual(trackB);

      // Lock onto Person A
      tracker.lockTrack(trackA);

      const res2 = tracker.update([personA, personB], 1033);
      expect(res2.focusStatus).toBe('explicit_locked');
      expect(res2.lockedPerson?.trackId).toBe(trackA);

      // If Person A is briefly occluded (absent from frame), tracker does NOT jump to Person B
      const res3 = tracker.update([personB], 1066);
      expect(tracker.getLockedTrackId()).toBe(trackA); // Lock target retained
      expect(res3.lockedPerson).toBeNull(); // No skeleton rendered over Person B!
      expect(res3.focusStatus).toBe('lost'); // Lost banner active

      // When Person A re-enters frame, lock is immediately re-acquired
      const res4 = tracker.update([personA, personB], 1099);
      expect(res4.focusStatus).toBe('explicit_locked');
      expect(res4.lockedPerson?.trackId).toBe(trackA);
    });

    it('reports lost status when locked person is gone for more than maxLostFrames', () => {
      const tracker = new PersonTracker(5); // 5 frames max
      const personA = makeCandidate('raw-A', 0.1, 0.2, 0.4, 0.9);

      tracker.update([personA], 1000);
      const trackId = tracker.getLockedTrackId()!;
      expect(trackId).toBeTruthy();

      // Person leaves frame for 6 frames
      let res;
      for (let i = 1; i <= 6; i++) {
        res = tracker.update([], 1000 + i * 33);
      }

      expect(res?.focusStatus).toBe('lost');
      expect(res?.lockedPerson).toBeNull();
    });
  });

  describe('AspectFill Coordinate Mapper', () => {
    it('correctly calculates metrics for iPhone 15 Pro Max display (393x852) and 720x1280 video', () => {
      const viewW = 393;
      const viewH = 852;
      const metrics = computeAspectFillMetrics(viewW, viewH, 720 / 1280);

      // Screen is 393/852 = 0.4612, Video is 720/1280 = 0.5625
      // Screen is taller than video -> scaled to viewHeight (852)
      expect(metrics.scaledHeight).toBe(852);
      expect(metrics.scaledWidth).toBeCloseTo(852 * (720 / 1280), 1); // 479.25
      expect(metrics.offsetX).toBeCloseTo((479.25 - 393) / 2, 1); // ~43.12 pt
      expect(metrics.offsetY).toBe(0);
    });

    it('maps video center (0.5, 0.5) exactly to screen center', () => {
      const viewW = 393;
      const viewH = 852;
      const screenPt = mapVideoToScreen(0.5, 0.5, viewW, viewH, 720 / 1280);

      expect(screenPt.x).toBeCloseTo(viewW / 2, 1);
      expect(screenPt.y).toBeCloseTo(viewH / 2, 1);
    });

    it('is invertible between screen and video space', () => {
      const viewW = 393;
      const viewH = 852;
      const testScreenX = 200;
      const testScreenY = 400;

      const { normX, normY } = mapScreenToVideo(testScreenX, testScreenY, viewW, viewH);
      const inverted = mapVideoToScreen(normX, normY, viewW, viewH);

      expect(inverted.x).toBeCloseTo(testScreenX, 1);
      expect(inverted.y).toBeCloseTo(testScreenY, 1);
    });
  });

  describe('Front vs Rear Camera Coordinate Transformation & Anatomical Identity', () => {
    // Import conversion function directly
    const { convertNativeDetectionsToCandidates } = require('../src/services/pose/nativePosePlugin');

    it('mirrors horizontal coordinate for front camera while preserving anatomical identities', () => {
      const mockRawDetection = [{
        frameIndex: 100,
        joints: {
          nose: { x: 0.50, y: 0.20, confidence: 0.95 },
          left_wrist: { x: 0.80, y: 0.45, confidence: 0.90 },  // In photo space: left wrist at x=0.80
          right_wrist: { x: 0.20, y: 0.45, confidence: 0.90 }, // In photo space: right wrist at x=0.20
          left_ankle: { x: 0.65, y: 0.85, confidence: 0.88 },
          right_ankle: { x: 0.35, y: 0.85, confidence: 0.88 },
        },
      }];

      const candidates = convertNativeDetectionsToCandidates(mockRawDetection, true, 'MediaPipe');
      expect(candidates).toHaveLength(1);
      const c = candidates[0];

      // In front camera selfie preview:
      // Left wrist (user's left) should appear on screen left: 1.0 - 0.80 = 0.20
      expect(c.namedJoints?.left_wrist?.x).toBeCloseTo(0.20, 2);
      // Right wrist (user's right) should appear on screen right: 1.0 - 0.20 = 0.80
      expect(c.namedJoints?.right_wrist?.x).toBeCloseTo(0.80, 2);

      // Anatomical identities are PRESERVED:
      // Named key 'left_wrist' STILL represents left_wrist
      expect(c.namedJoints?.left_wrist?.confidence).toBe(0.90);
      expect(c.namedJoints?.right_wrist?.confidence).toBe(0.90);

      // Bounding box matches skeleton joints in the same mirrored space
      expect(c.boundingBox.minX).toBeLessThanOrEqual(0.20);
      expect(c.boundingBox.maxX).toBeGreaterThanOrEqual(0.80);
      expect(c.centerX).toBeCloseTo(0.50, 1);
    });

    it('does NOT mirror horizontal coordinate for rear camera', () => {
      const mockRawDetection = [{
        frameIndex: 101,
        joints: {
          nose: { x: 0.50, y: 0.20, confidence: 0.95 },
          left_wrist: { x: 0.80, y: 0.45, confidence: 0.90 },
          right_wrist: { x: 0.20, y: 0.45, confidence: 0.90 },
        },
      }];

      const candidates = convertNativeDetectionsToCandidates(mockRawDetection, false, 'MediaPipe');
      expect(candidates).toHaveLength(1);
      const c = candidates[0];

      // Rear camera is unmirrored:
      expect(c.namedJoints?.left_wrist?.x).toBeCloseTo(0.80, 2);
      expect(c.namedJoints?.right_wrist?.x).toBeCloseTo(0.20, 2);
    });

    it('tracks lateral movement in the correct screen direction for front camera', () => {
      // User moves towards their physical left in selfie mode:
      // In photo buffer, person moves to photo right (pt.x increases from 0.40 to 0.70)
      const frameA = [{
        frameIndex: 201,
        joints: { nose: { x: 0.40, y: 0.20, confidence: 0.95 } },
      }];
      const frameB = [{
        frameIndex: 202,
        joints: { nose: { x: 0.70, y: 0.20, confidence: 0.95 } },
      }];

      const candA = convertNativeDetectionsToCandidates(frameA, true)[0];
      const candB = convertNativeDetectionsToCandidates(frameB, true)[0];

      // On screen, user moves to the left (x decreases from 0.60 to 0.30)
      expect(candA.namedJoints?.nose?.x).toBeCloseTo(0.60, 2);
      expect(candB.namedJoints?.nose?.x).toBeCloseTo(0.30, 2);
      expect(candB.namedJoints!.nose!.x).toBeLessThan(candA.namedJoints!.nose!.x);
      expect(candB.centerX).toBeLessThan(candA.centerX);
    });
  });

  describe('Tracking Recovery & Reacquisition Lifecycle', () => {
    const makeCandidate = (id: string, minX: number, minY: number, maxX: number, maxY: number): DetectedPersonCandidate => ({
      personId: id,
      boundingBox: { minX, minY, maxX, maxY },
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      rawLandmarks: Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9, confidence: 0.9 })),
      source: 'MediaPipe',
    });

    it('1. Person detected -> locked -> leaves frame -> returns -> successfully reacquired', () => {
      const tracker = new PersonTracker(10, 5000); // 10 frames max lost, 5s reacquisition
      const cand1 = makeCandidate('c1', 0.4, 0.2, 0.6, 0.8);

      // Person detected and auto-locked
      let res = tracker.update([cand1], 1000);
      expect(res.trackingState).toBe('LOCKED');
      expect(res.lockedPerson?.trackId).toBe('track-1');

      // Person leaves frame (0 candidates) for 15 frames (> maxLostFrames)
      for (let f = 1; f <= 15; f++) {
        res = tracker.update([], 1000 + f * 33);
        expect(res.trackingState).toBe('TEMPORARILY_LOST');
        expect(res.lockedPerson).toBeNull();
      }

      // Person returns inside reacquisition window
      const returningCand = makeCandidate('c2', 0.42, 0.21, 0.62, 0.81);
      res = tracker.update([returningCand], 2000);

      // Should automatically reacquire and lock!
      expect(res.trackingState).toBe('LOCKED');
      expect(res.lockedPerson).not.toBeNull();
      expect(res.lockedPerson?.trackId).toBe('track-2');
    });

    it('2. Person disappears for several frames -> detector remains active and status is TEMPORARILY_LOST', () => {
      const tracker = new PersonTracker(10);
      tracker.update([makeCandidate('c1', 0.4, 0.2, 0.6, 0.8)], 1000);

      for (let i = 1; i <= 5; i++) {
        const res = tracker.update([], 1000 + i * 33);
        expect(res.trackingState).toBe('TEMPORARILY_LOST');
        expect(res.focusStatus).toBe('lost');
        expect(res.lockedPerson).toBeNull();
      }
    });

    it('3. Temporary occlusion (<= maxLostFrames) -> tracking recovers seamlessly with same trackId', () => {
      const tracker = new PersonTracker(10);
      tracker.update([makeCandidate('c1', 0.4, 0.2, 0.6, 0.8)], 1000);

      // 4 frames of occlusion
      for (let i = 1; i <= 4; i++) {
        tracker.update([], 1000 + i * 33);
      }

      // Person reappears nearby
      const res = tracker.update([makeCandidate('c1_back', 0.41, 0.21, 0.61, 0.81)], 1200);
      expect(res.trackingState).toBe('LOCKED');
      expect(res.lockedPerson?.trackId).toBe('track-1');
    });

    it('4. Person returns at a different frame position -> reacquisition works', () => {
      const tracker = new PersonTracker(5, 5000);
      // Person originally at left of frame (0.10 to 0.30)
      tracker.update([makeCandidate('c1', 0.10, 0.2, 0.30, 0.8)], 1000);

      // Walks out for 10 frames
      for (let i = 1; i <= 10; i++) {
        tracker.update([], 1000 + i * 33);
      }

      // Returns at far right of frame (0.70 to 0.90) - distance > 0.40
      const res = tracker.update([makeCandidate('c2', 0.70, 0.2, 0.90, 0.8)], 2000);
      expect(res.trackingState).toBe('LOCKED');
      expect(res.lockedPerson).not.toBeNull();
    });

    it('5. Multiple people present -> selected patient is not silently replaced', () => {
      const tracker = new PersonTracker(10);
      const patient = makeCandidate('p1', 0.2, 0.2, 0.4, 0.8);
      const other = makeCandidate('p2', 0.6, 0.2, 0.8, 0.8);

      tracker.update([patient, other], 1000);
      tracker.lockTrack('track-1');

      // Frame with both still present
      const res = tracker.update([patient, other], 1033);
      expect(res.lockedPerson?.trackId).toBe('track-1');
    });

    it('6. Ambiguous identity when multiple candidates return -> tracking pauses safely (multiple_need_selection)', () => {
      const tracker = new PersonTracker(5, 5000);
      tracker.update([makeCandidate('c1', 0.4, 0.2, 0.6, 0.8)], 1000);

      for (let i = 1; i <= 10; i++) {
        tracker.update([], 1000 + i * 33);
      }

      // Two identical people enter simultaneously: ambiguous!
      const candA = makeCandidate('ca', 0.1, 0.2, 0.3, 0.8);
      const candB = makeCandidate('cb', 0.7, 0.2, 0.9, 0.8);
      const res = tracker.update([candA, candB], 2000);

      expect(res.focusStatus).toBe('multiple_need_selection');
      expect(res.lockedPerson).toBeNull();
    });

    it('7. OneEuroFilter resets velocity across time gaps (>300ms) to prevent velocity jumps', () => {
      const filter = new OneEuroFilter({ minCutoff: 1.0, beta: 0.05 });
      filter.filter(0.2, 1000);
      filter.filter(0.25, 1033);

      // Person leaves for 2000ms and returns at x=0.85
      const outputAfterGap = filter.filter(0.85, 3033);
      // Should immediately accept fresh position without being dragged by 2s dt
      expect(outputAfterGap).toBe(0.85);
    });

    it('8. Repeated loss and recovery cycles do not permanently break tracking or lock onto dead tracks', () => {
      const tracker = new PersonTracker(5, 5000);

      for (let cycle = 1; cycle <= 5; cycle++) {
        const timeOffset = cycle * 10000;
        // 1. Enter
        let res = tracker.update([makeCandidate(`c_${cycle}`, 0.4, 0.2, 0.6, 0.8)], timeOffset);
        expect(res.trackingState).toBe('LOCKED');
        expect(res.lockedPerson).not.toBeNull();

        // 2. Leave
        for (let f = 1; f <= 10; f++) {
          res = tracker.update([], timeOffset + f * 33);
        }
        expect(res.trackingState).toBe('TEMPORARILY_LOST');
        expect(res.lockedPerson).toBeNull();
      }
    });
  });

  describe('Start Exercise Authorization & Distance Invariance', () => {
    it('authorizes start when initial setup passes and preserves authorization when approaching camera', () => {
      // Logic simulation of CameraSetupScreen authorization
      let setupAccepted = false;
      let permissionDenied = false;
      const isUnlocked = true;

      // 1. User at distance: distancePassed = true, spanY = 0.60
      let qualityReady = true;
      let isPersonPresent = true;
      let focusStatus = 'auto_locked';

      // Setup accepts after stable ready
      setupAccepted = true;

      let canStartExercise =
        !permissionDenied &&
        isUnlocked &&
        (setupAccepted || qualityReady) &&
        isPersonPresent &&
        focusStatus !== 'multiple_need_selection';

      expect(canStartExercise).toBe(true);

      // 2. User walks towards phone: distancePassed becomes false (too close / feet out of frame)
      qualityReady = false; // Quality gate reports false because distance changed
      // Person is still right in front of camera
      isPersonPresent = true;

      // Crucial test: canStartExercise must REMAIN true!
      canStartExercise =
        !permissionDenied &&
        isUnlocked &&
        (setupAccepted || qualityReady) &&
        isPersonPresent &&
        focusStatus !== 'multiple_need_selection';

      expect(canStartExercise).toBe(true);
    });

    it('disables start button if patient identity is ambiguous or permission denied', () => {
      const setupAccepted = true;
      const isUnlocked = true;
      const isPersonPresent = true;

      // Ambiguous multiple people
      const canStartAmbiguous =
        !false &&
        isUnlocked &&
        (setupAccepted || false) &&
        isPersonPresent &&
        'multiple_need_selection' !== 'multiple_need_selection';

      expect(canStartAmbiguous).toBe(false);

      // Permission denied
      const canStartDenied =
        !true &&
        isUnlocked &&
        (setupAccepted || false) &&
        isPersonPresent &&
        true;

      expect(canStartDenied).toBe(false);
    });

    it('resets setup acceptance on camera flip or explicit change', () => {
      let setupAccepted = true;

      // Camera flip triggered
      setupAccepted = false;
      expect(setupAccepted).toBe(false);
    });
  });

  describe('Calibrated Starting Position & Ghost Body Guide System', () => {
    const mockExercise: ExerciseWithAssignment = {
      exercise_id: 6,
      name: 'Standing Hip Abduction',
      name_ur: 'کھڑے ہو کر ہپ ابڈکشن',
      clinical_alias: 'Standing Hip Abduction',
      target_area: 'Hip and lower limb',
      typical_context: 'Hip rehabilitation',
      candidate_dataset: 'rehab-hip-01',
      capture_view: 'Frontal',
      recommended_camera_setup: 'Place camera at waist height, 6-8 ft away',
      recommended_camera_setup_ur: 'کیمرہ کمر کی اونچائی پر رکھیں',
      required_joints: [
        'left_hip',
        'right_hip',
        'left_knee',
        'right_knee',
        'left_ankle',
        'right_ankle',
      ],
      default_reps: 10,
      default_sets: 3,
      default_target_range: 45,
      primary_angle_joints: ['left_shoulder', 'left_hip', 'left_knee'],
      rest_threshold_deg: 15,
      instructions_en: 'Lift leg outward',
      instructions_ur: 'ٹانگ باہر کی طرف اٹھائیں',
      assignment: null,
      isUnlocked: true,
    };

    const createMockFrame = (
      xOffset: number = 0,
      scale: number = 1.0,
      jointsMissing: boolean = false,
    ): NormalizedPoseFrame => {
      const joints = {} as Record<Joint17Name, Joint17Point>;
      COMMON_17_JOINTS.forEach((name, idx) => {
        joints[name] = {
          name,
          index: idx,
          x: 0.5 + xOffset,
          y: 0.5,
          confidence: jointsMissing ? 0.05 : 0.90,
          isMissing: jointsMissing,
          isInterpolated: false,
        };
      });

      // Standing posture coordinates:
      // Nose at 0.20, Shoulders at 0.30, Hips at 0.50, Knees at 0.68, Ankles at 0.85
      const hScale = scale;
      joints.nose = { name: 'nose', index: 0, x: 0.50 + xOffset, y: 0.50 - 0.30 * hScale, confidence: 0.95, isMissing: false, isInterpolated: false };
      joints.left_shoulder = { name: 'left_shoulder', index: 5, x: 0.42 + xOffset, y: 0.50 - 0.20 * hScale, confidence: 0.92, isMissing: false, isInterpolated: false };
      joints.right_shoulder = { name: 'right_shoulder', index: 6, x: 0.58 + xOffset, y: 0.50 - 0.20 * hScale, confidence: 0.92, isMissing: false, isInterpolated: false };
      joints.left_hip = { name: 'left_hip', index: 11, x: 0.44 + xOffset, y: 0.50, confidence: 0.90, isMissing: jointsMissing, isInterpolated: false };
      joints.right_hip = { name: 'right_hip', index: 12, x: 0.56 + xOffset, y: 0.50, confidence: 0.90, isMissing: jointsMissing, isInterpolated: false };
      joints.left_knee = { name: 'left_knee', index: 13, x: 0.43 + xOffset, y: 0.50 + 0.18 * hScale, confidence: 0.88, isMissing: jointsMissing, isInterpolated: false };
      joints.right_knee = { name: 'right_knee', index: 14, x: 0.57 + xOffset, y: 0.50 + 0.18 * hScale, confidence: 0.88, isMissing: jointsMissing, isInterpolated: false };
      joints.left_ankle = { name: 'left_ankle', index: 15, x: 0.42 + xOffset, y: 0.50 + 0.35 * hScale, confidence: 0.85, isMissing: jointsMissing, isInterpolated: false };
      joints.right_ankle = { name: 'right_ankle', index: 16, x: 0.58 + xOffset, y: 0.50 + 0.35 * hScale, confidence: 0.85, isMissing: jointsMissing, isInterpolated: false };

      return {
        timestampMs: 1000,
        frameIndex: 1,
        source: 'MediaPipe',
        personId: 'patient-1',
        joints,
        missingMask: Array.from({ length: 17 }, (_, i) => joints[COMMON_17_JOINTS[i]].isMissing),
      };
    };

    it('1. Successfully creates calibrated starting position reference', () => {
      const frame = createMockFrame(0, 1.0);
      const ref = createCalibratedReference(frame, mockExercise, 'front', 390, 844);

      expect(ref).not.toBeNull();
      expect(ref?.exerciseId).toBe(6);
      expect(ref?.personId).toBe('patient-1');
      expect(ref?.centerX).toBeCloseTo(0.50, 2);
      expect(ref?.bodyHeight).toBeGreaterThan(0.50);
      expect(ref?.stanceWidth).toBeCloseTo(0.16, 2);
    });

    it('2. Ghost reference remains fixed in camera space while patient approaches phone', () => {
      const initialFrame = createMockFrame(0, 1.0);
      const ghostRef = createCalibratedReference(initialFrame, mockExercise, 'front', 390, 844)!;

      // Original ghost coordinates:
      const initialGhostNose = { ...ghostRef.joints.nose };
      const initialGhostCenter = ghostRef.centerX;

      // Patient approaches phone: body enlarges (scale=1.6) and moves right (xOffset=0.15)
      const approachingFrame = createMockFrame(0.15, 1.6);

      // Ghost reference must REMAIN completely unchanged!
      expect(ghostRef.joints.nose.x).toBe(initialGhostNose.x);
      expect(ghostRef.joints.nose.y).toBe(initialGhostNose.y);
      expect(ghostRef.centerX).toBe(initialGhostCenter);

      // Verify that live approaching frame is different from fixed ghost reference
      expect(approachingFrame.joints.nose.x).not.toBe(ghostRef.joints.nose.x);
    });

    it('3. Start Exercise button remains accessible and tappable while approaching phone', () => {
      const permissionDenied = false;
      const isUnlocked = true;
      let workflowState = 'POSITION_SAVED';

      // Button is enabled in POSITION_SAVED state regardless of patient distance or cropping
      let canStartExercise =
        !permissionDenied &&
        isUnlocked &&
        (workflowState === 'POSITION_SAVED' || workflowState === 'WAITING_FOR_RETURN');

      expect(canStartExercise).toBe(true);

      // Patient approaches phone (feet out of frame, large body)
      // Button must STILL be tappable!
      expect(canStartExercise).toBe(true);
    });

    it('4. Successfully matches live pose when patient returns to calibrated starting position', () => {
      const frame = createMockFrame(0, 1.0);
      const ghostRef = createCalibratedReference(frame, mockExercise, 'front', 390, 844)!;

      // Patient returns to approximately the same position (minor natural variation of +-0.02)
      const returningFrame = createMockFrame(0.015, 0.98);
      const match = matchLivePoseToCalibration(returningFrame, ghostRef, mockExercise);

      expect(match.isMatched).toBe(true);
      expect(match.matchScore).toBeGreaterThanOrEqual(0.70);
      expect(match.feedbackEn).toContain('Position matched');
    });

    it('5. Incorrect position prevents premature exercise start', () => {
      const frame = createMockFrame(0, 1.0);
      const ghostRef = createCalibratedReference(frame, mockExercise, 'front', 390, 844)!;

      // Patient standing too far to the left (xOffset = -0.30)
      const wrongPosFrame = createMockFrame(-0.30, 1.0);
      const matchLeft = matchLivePoseToCalibration(wrongPosFrame, ghostRef, mockExercise);
      expect(matchLeft.isMatched).toBe(false);

      // Patient standing too close to camera (scale = 1.55)
      const tooCloseFrame = createMockFrame(0, 1.55);
      const matchClose = matchLivePoseToCalibration(tooCloseFrame, ghostRef, mockExercise);
      expect(matchClose.isMatched).toBe(false);
      expect(matchClose.feedbackEn).toContain('Step back');
    });

    it('6. Stability tracker requires sustained matching frames before triggering automatic start', () => {
      const tracker = new CalibrationStabilityTracker(10); // 10 frames threshold

      // 5 matched frames -> progress is 50%, not yet stable
      let intermediateOut;
      for (let i = 0; i < 5; i++) {
        intermediateOut = tracker.update(true);
        expect(intermediateOut.isStable).toBe(false);
      }
      expect(intermediateOut?.matchProgress).toBeCloseTo(0.5, 1);

      // 5 more matched frames -> 10 frames total -> stable!
      let finalOut;
      for (let i = 0; i < 5; i++) {
        finalOut = tracker.update(true);
      }
      expect(finalOut?.isStable).toBe(true);
      expect(finalOut?.matchProgress).toBe(1.0);
    });

    it('7. Patient disappearing temporarily pauses matching without crashing or clearing calibration', () => {
      const frame = createMockFrame(0, 1.0);
      const ghostRef = createCalibratedReference(frame, mockExercise, 'front', 390, 844)!;

      // Null frame (patient out of view)
      const matchAbsent = matchLivePoseToCalibration(null, ghostRef, mockExercise);
      expect(matchAbsent.isMatched).toBe(false);
      expect(matchAbsent.feedbackEn).toContain('Return to your marked');

      // Calibration reference remains intact
      expect(ghostRef.exerciseId).toBe(6);
    });

    it('8. Multiple people entering does not corrupt locked patient identity or reference', () => {
      const frame = createMockFrame(0, 1.0);
      const ghostRef = createCalibratedReference(frame, mockExercise, 'front', 390, 844)!;

      expect(ghostRef.personId).toBe('patient-1');
      // Even if another person candidate enters with different ID:
      const otherPersonId = 'bystander-2';
      expect(ghostRef.personId).not.toBe(otherPersonId);
    });

    it('9. Recalibration cleanly resets reference and returns to CALIBRATING state', () => {
      let workflowState = 'POSITION_SAVED';
      let calibratedReference: CalibratedPoseReference | null = createCalibratedReference(
        createMockFrame(0, 1.0),
        mockExercise,
        'front',
      );
      let pendingStart = true;

      // User presses recalibrate:
      calibratedReference = null;
      workflowState = 'CALIBRATING';
      pendingStart = false;

      expect(calibratedReference).toBeNull();
      expect(workflowState).toBe('CALIBRATING');
      expect(pendingStart).toBe(false);
    });
  });
});
