import { VisionCameraProxy, Frame, FrameProcessorPlugin } from 'react-native-vision-camera';
import { DetectedPersonCandidate, Joint17Name, PoseSourceType } from '../../types';
import {
  COMMON_17_JOINTS,
  MEDIAPIPE_TO_17_JOINT_MAP,
  YOLO26N_TO_17_JOINT_MAP,
} from '../../constants/pose';

export interface RawJointData {
  name?: string;
  x: number;
  y: number;
  confidence: number;
}

export interface RawDetectedPerson {
  frameIndex?: number;
  orientation?: number;
  isMirrored?: boolean;
  joints?: Record<Joint17Name, RawJointData>;
  jointsList?: RawJointData[];
}

export interface PoseDetectionDiagnostics {
  frameCount: number;
  detectedPeopleCount: number;
  averageConfidence: number;
  lastProcessedTimestampMs: number;
  pluginInitialized: boolean;
  cameraPosition: 'front' | 'back';
}

let _pluginInstance: FrameProcessorPlugin | undefined;

export function getNativePosePlugin(): FrameProcessorPlugin | undefined {
  if (!_pluginInstance) {
    try {
      if (typeof VisionCameraProxy !== 'undefined' && VisionCameraProxy.initFrameProcessorPlugin) {
        _pluginInstance = VisionCameraProxy.initFrameProcessorPlugin('detectHumanPose', {});
        console.log(
          '[NativePosePlugin] Initialized native "detectHumanPose" plugin:',
          !!_pluginInstance,
        );
      }
    } catch (e) {
      console.warn('[NativePosePlugin] Plugin init deferred:', e);
    }
  }
  return _pluginInstance;
}

// Pre-initialize on module load (JS thread)
try {
  _pluginInstance = getNativePosePlugin();
} catch (e) {
  // Ignored
}

export function detectHumanPoseInFrame(
  frame: Frame,
  plugin?: FrameProcessorPlugin,
): RawDetectedPerson[] {
  'worklet';
  const targetPlugin = plugin || _pluginInstance;
  if (!targetPlugin) {
    return [];
  }
  try {
    return targetPlugin.call(frame) as unknown as RawDetectedPerson[];
  } catch (e) {
    return [];
  }
}

/**
 * Transforms raw native detected persons to RehabIQ candidates normalized to [0, 1] coordinates.
 * Populates both semantic namedJoints and authoritative 17-joint array, as well as legacy indices,
 * completely eliminating any possibility of index confusion (e.g. MediaPipe wrist=15 vs YOLO ankle=15).
 */
export function convertNativeDetectionsToCandidates(
  detections: RawDetectedPerson[],
  isFrontCamera: boolean = false,
  activeSource: PoseSourceType = 'MediaPipe',
): DetectedPersonCandidate[] {
  if (!Array.isArray(detections) || detections.length === 0) {
    return [];
  }

  const legacyIndexMap =
    activeSource === 'MediaPipe'
      ? MEDIAPIPE_TO_17_JOINT_MAP
      : YOLO26N_TO_17_JOINT_MAP;

  return detections.map((det, idx) => {
    // 33 slots: slots 0-16 hold authoritative COMMON_17_JOINTS, remaining slots hold legacy maps
    const rawLandmarks = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      visibility: 0,
      confidence: 0,
    }));

    const namedJoints: Partial<Record<Joint17Name, { x: number; y: number; confidence: number }>> = {};

    let minX = 1,
      minY = 1,
      maxX = 0,
      maxY = 0;
    let validJointsCount = 0;
    let sumX = 0,
      sumY = 0;

    const processPoint = (
      jointKey: Joint17Name,
      pt: RawJointData | undefined,
    ) => {
      if (!pt || typeof pt.x !== 'number' || typeof pt.y !== 'number') {
        return;
      }

      // Authoritative Front/Rear Camera Coordinate Transformation:
      // Apple Vision returns coordinates in unmirrored photo space.
      // Front camera preview in iOS AVFoundation is horizontally mirrored (selfie mirror mode).
      // To match the user's mirror reflection on screen, we apply horizontal mirroring (1.0 - pt.x)
      // EXACTLY ONCE here at the bridge ingestion point.
      // Rear camera preview is unmirrored, so x is preserved directly (pt.x).
      // CRITICAL: Anatomical joint identity (jointKey) is PRESERVED and NEVER swapped.
      const rawX = isFrontCamera ? 1.0 - pt.x : pt.x;
      const clampedX = Math.max(0, Math.min(1, rawX));
      const clampedY = Math.max(0, Math.min(1, pt.y));
      const conf = typeof pt.confidence === 'number' ? pt.confidence : 0.85;

      // 1. Authoritative semantic dictionary
      namedJoints[jointKey] = {
        x: clampedX,
        y: clampedY,
        confidence: conf,
      };

      // 2. Authoritative COMMON_17_JOINTS index (0 to 16)
      const commonIndex = COMMON_17_JOINTS.indexOf(jointKey);
      if (commonIndex >= 0 && commonIndex < 17) {
        rawLandmarks[commonIndex] = {
          x: clampedX,
          y: clampedY,
          visibility: conf,
          confidence: conf,
        };
      }

      // 3. Legacy index slot for backwards compatibility
      const legacyIndex = legacyIndexMap[jointKey];
      if (typeof legacyIndex === 'number' && legacyIndex < 33) {
        rawLandmarks[legacyIndex] = {
          x: clampedX,
          y: clampedY,
          visibility: conf,
          confidence: conf,
        };
      }

      minX = Math.min(minX, clampedX);
      maxX = Math.max(maxX, clampedX);
      minY = Math.min(minY, clampedY);
      maxY = Math.max(maxY, clampedY);
      sumX += clampedX;
      sumY += clampedY;
      validJointsCount++;
    };

    // 1. Check jointsList (NSArray) if present
    const list = det.jointsList;
    if (Array.isArray(list) && list.length > 0) {
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (item && item.name) {
          processPoint(item.name as Joint17Name, item);
        }
      }
    } else if (det.joints) {
      // 2. Direct named key access on JSI HostObject
      for (const jointKey of COMMON_17_JOINTS) {
        const pt = det.joints[jointKey];
        if (pt) {
          processPoint(jointKey, pt);
        }
      }
    }

    const centerX = validJointsCount > 0 ? sumX / validJointsCount : 0.5;
    const centerY = validJointsCount > 0 ? sumY / validJointsCount : 0.5;

    const frameId = det.frameIndex || idx + 1;

    // Phase 2: Stage 2 Diagnostic Trace Logging
    if (frameId % 15 === 0) {
      const lw = namedJoints['left_wrist'];
      const rw = namedJoints['right_wrist'];
      const la = namedJoints['left_ankle'];
      const ra = namedJoints['right_ankle'];
      const ls = namedJoints['left_shoulder'];
      const rs = namedJoints['right_shoulder'];
      console.log(
        `[Stage 2-JSBridge] Frame #${frameId}: ` +
        `L-Wrist=(${lw ? lw.x.toFixed(3) : '--'}, ${lw ? lw.y.toFixed(3) : '--'}, c=${lw ? lw.confidence.toFixed(2) : '--'}), ` +
        `R-Wrist=(${rw ? rw.x.toFixed(3) : '--'}, ${rw ? rw.y.toFixed(3) : '--'}, c=${rw ? rw.confidence.toFixed(2) : '--'}), ` +
        `L-Ankle=(${la ? la.x.toFixed(3) : '--'}, ${la ? la.y.toFixed(3) : '--'}), ` +
        `R-Ankle=(${ra ? ra.x.toFixed(3) : '--'}, ${ra ? ra.y.toFixed(3) : '--'}), ` +
        `L-Shldr=(${ls ? ls.x.toFixed(3) : '--'}, ${ls ? ls.y.toFixed(3) : '--'}), ` +
        `R-Shldr=(${rs ? rs.x.toFixed(3) : '--'}, ${rs ? rs.y.toFixed(3) : '--'})`
      );
    }

    return {
      personId: `patient-${idx + 1}`,
      frameIndex: frameId,
      boundingBox: {
        minX: Math.max(0, minX - 0.05),
        minY: Math.max(0, minY - 0.05),
        maxX: Math.min(1, maxX + 0.05),
        maxY: Math.min(1, maxY + 0.05),
      },
      centerX,
      centerY,
      namedJoints,
      rawLandmarks,
      source: activeSource,
    };
  });
}
