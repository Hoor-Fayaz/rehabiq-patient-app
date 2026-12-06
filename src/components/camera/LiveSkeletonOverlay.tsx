import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { COMMON_17_JOINTS, SKELETON_17_BONES } from '../../constants/pose';
import { RehabIQTheme } from '../../theme';
import {
  DetectedPersonCandidate,
  Joint17Name,
  MovementRuleViolation,
  NormalizedPoseFrame,
  SupportedLanguage,
} from '../../types';
import { CalibratedPoseReference } from '../../services/pose/calibrationService';
import { computeExerciseJointAngleOverlay } from '../../services/pose/jointAngleOverlay';
import { mapVideoToScreen } from '../../utils/coordinateMapper';
import { SkeletonOneEuroFilter } from '../../utils/oneEuroFilter';
import {
  getAnatomicalViolationHighlights,
  isBoneHighlighted,
  isJointHighlighted,
} from '../../utils/skeletonHighlight';
import { LiveDisplayAngleMetric } from '../../services/exerciseAnalysis/types';

export interface Rehab246AngleOverlayConfig {
  exerciseId: number;
  targetAngleDeg: number;
  preferredSide?: 'left' | 'right' | 'bilateral';
  language?: SupportedLanguage;
  /** Accumulated circular sweep angle (deg) for Shoulder Circumduction (Ex #3). */
  circumductionSweepDeg?: number;
}

export interface LiveSkeletonOverlayProps {
  frame: NormalizedPoseFrame | null;
  candidates?: DetectedPersonCandidate[];
  lockedPersonId?: string | null;
  videoAspectRatio?: number;
  debugMode?: boolean;
  bypassFilter?: boolean;
  containerWidth?: number;
  containerHeight?: number;
  ghostReference?: CalibratedPoseReference | null;
  isPositionMatched?: boolean;
  activeViolations?: MovementRuleViolation[];
  /** Optional live biomechanical target angles anchored to MediaPipe/COCO-17 landmarks */
  liveAngles?: LiveDisplayAngleMetric[];
  /** Optional therapist-defined live angle overlay (active ONLY for REHAB24-6 exercises 6, 7, 9). */
  angleOverlayConfig?: Rehab246AngleOverlayConfig | null;
}

function getSideColor(
  jointA: Joint17Name,
  jointB?: Joint17Name,
): string {
  const isLeftA = jointA.startsWith('left_');
  const isRightA = jointA.startsWith('right_');
  if (!jointB) {
    if (isLeftA) return RehabIQTheme.colors.poseLeftBlue;
    if (isRightA) return RehabIQTheme.colors.poseRightAmber;
    return RehabIQTheme.colors.poseLeftBlue;
  }
  const isLeftB = jointB.startsWith('left_');
  const isRightB = jointB.startsWith('right_');
  if (isLeftA && isLeftB) {
    return RehabIQTheme.colors.poseLeftBlue;
  }
  if (isRightA && isRightB) {
    return RehabIQTheme.colors.poseRightAmber;
  }
  return RehabIQTheme.colors.poseCenterWhite;
}

/**
 * Renders the Reference 3A Realistic Human Pose Tracking overlay:
 * - Real-time AR pose skeleton aligned via AspectFill coordinate mapping (compensating for 9:16 sensor on 19.5:9 display)
 * - Temporal landmark smoothing via adaptive velocity-aware One Euro Filter (fc_min=1.0 Hz, beta=0.05)
 * - Fine, crisp bilateral tracking lines (#4A90D9 left blue, #E89846 right amber, #F8FAFC axial white)
 * - Confidence-weighted bone opacity (smoothly fading between 0.15 and 0.40)
 * - Multi-person patient focus target framing and persistent selection indicators
 * - Diagnostic raw-vs-filtered comparison overlay and per-frame joint coordinate trace
 */
export const LiveSkeletonOverlay: React.FC<LiveSkeletonOverlayProps> = ({
  frame,
  candidates = [],
  lockedPersonId,
  videoAspectRatio = 720 / 1280,
  debugMode = false,
  bypassFilter = false,
  containerWidth,
  containerHeight,
  ghostReference,
  isPositionMatched = false,
  activeViolations = [],
  liveAngles = [],
  angleOverlayConfig = null,
}) => {
  const filterRef = useRef<SkeletonOneEuroFilter>(new SkeletonOneEuroFilter());
  const prevPersonIdRef = useRef<string | null>(null);
  const prevTargetReachedRef = useRef<boolean>(false);
  const prevOverlayKeyRef = useRef<string>('');

  const rawHighlights = useMemo(
    () => getAnatomicalViolationHighlights(activeViolations),
    [activeViolations],
  );

  // Anti-flicker temporal persistence threshold:
  // Immediate response when violation begins;
  // Hold for ~2 frames when violation clears so noisy landmarks right on threshold boundary do not strobe.
  const [persistentHighlights, setPersistentHighlights] = useState(rawHighlights);
  const cleanFramesCountRef = useRef<number>(0);

  useEffect(() => {
    // If tracking is lost or frame is empty, clear immediately with 0 persistence
    if (!frame) {
      cleanFramesCountRef.current = 0;
      if (persistentHighlights.hasViolations) {
        setPersistentHighlights({
          highlightedJoints: new Set(),
          highlightedBones: new Set(),
          hasViolations: false,
        });
      }
      return;
    }

    if (rawHighlights.hasViolations) {
      // Immediate red feedback (0 frame lag)
      cleanFramesCountRef.current = 0;
      setPersistentHighlights(rawHighlights);
    } else if (persistentHighlights.hasViolations) {
      // Violation cleared: require 2 clean frames before switching back to white
      cleanFramesCountRef.current += 1;
      if (cleanFramesCountRef.current >= 2) {
        setPersistentHighlights(rawHighlights);
      }
    }
  }, [frame, rawHighlights, persistentHighlights.hasViolations]);

  const { highlightedJoints, highlightedBones } = persistentHighlights;

  const [viewDims, setViewDims] = useState<{ width: number; height: number }>(() => {
    if (containerWidth && containerHeight && containerWidth > 0 && containerHeight > 0) {
      return { width: containerWidth, height: containerHeight };
    }
    try {
      if (typeof Dimensions !== 'undefined' && Dimensions.get) {
        const { width, height } = Dimensions.get('window');
        return { width: width || 393, height: height || 852 };
      }
    } catch {
      // Fallback in headless test environments
    }
    return { width: 393, height: 852 };
  });

  useEffect(() => {
    if (containerWidth && containerHeight && containerWidth > 0 && containerHeight > 0) {
      if (containerWidth !== viewDims.width || containerHeight !== viewDims.height) {
        setViewDims({ width: containerWidth, height: containerHeight });
      }
    }
  }, [containerWidth, containerHeight, viewDims.width, viewDims.height]);

  const width = containerWidth && containerWidth > 0 ? containerWidth : viewDims.width;
  const height = containerHeight && containerHeight > 0 ? containerHeight : viewDims.height;

  // Screen-space mapped ghost reference joint positions
  const ghostScreenPoints = useMemo(() => {
    if (!ghostReference || !ghostReference.joints) return null;
    const pts: Partial<Record<Joint17Name, { x: number; y: number }>> = {};
    for (const jointName of COMMON_17_JOINTS) {
      const j = ghostReference.joints[jointName];
      if (j && !j.isMissing) {
        pts[jointName] = mapVideoToScreen(
          j.x,
          j.y,
          width,
          height,
          videoAspectRatio,
        );
      }
    }
    return pts;
  }, [ghostReference, width, height, videoAspectRatio]);

  // Filter frame landmarks with One Euro Filter (or bypass in raw diagnostic mode)
  const smoothedJoints = useMemo(() => {
    if (!frame) {
      filterRef.current.reset();
      return null;
    }

    if (frame.personId !== prevPersonIdRef.current) {
      filterRef.current.reset();
      prevPersonIdRef.current = frame.personId;
    }

    filterRef.current.enabled = !bypassFilter;
    return filterRef.current.filterSkeleton(frame.joints, frame.timestampMs);
  }, [frame, bypassFilter]);

  // Screen-space mapped joint positions (processed)
  const screenPoints = useMemo(() => {
    if (!smoothedJoints) return null;
    const pts: Partial<Record<Joint17Name, { x: number; y: number }>> = {};
    for (const jointName of COMMON_17_JOINTS) {
      const j = smoothedJoints[jointName];
      if (j && !j.isMissing) {
        pts[jointName] = mapVideoToScreen(
          j.x,
          j.y,
          width,
          height,
          videoAspectRatio,
        );
      }
    }
    return pts;
  }, [smoothedJoints, width, height, videoAspectRatio]);

  // Screen-space mapped raw joint positions (un-filtered for debug comparison)
  const rawScreenPoints = useMemo(() => {
    if (!frame || !debugMode) return null;
    const pts: Partial<Record<Joint17Name, { x: number; y: number }>> = {};
    for (const jointName of COMMON_17_JOINTS) {
      const j = frame.joints[jointName];
      if (j && !j.isMissing && j.confidence > 0.1) {
        pts[jointName] = mapVideoToScreen(
          j.x,
          j.y,
          width,
          height,
          videoAspectRatio,
        );
      }
    }
    return pts;
  }, [frame, debugMode, width, height, videoAspectRatio]);

  // Physiotherapist-defined joint angle visualization geometry for all 8 supported exercises
  const angleOverlay = useMemo(() => {
    if (!angleOverlayConfig || !frame || !smoothedJoints || !screenPoints) {
      prevTargetReachedRef.current = false;
      return null;
    }
    const overlayKey = `${angleOverlayConfig.exerciseId}:${angleOverlayConfig.targetAngleDeg}:${angleOverlayConfig.preferredSide ?? 'auto'}`;
    if (prevOverlayKeyRef.current !== overlayKey) {
      prevOverlayKeyRef.current = overlayKey;
      prevTargetReachedRef.current = false;
    }
    const result = computeExerciseJointAngleOverlay({
      exerciseId: angleOverlayConfig.exerciseId,
      frame,
      smoothedJoints,
      screenPoints,
      targetAngleDeg: angleOverlayConfig.targetAngleDeg,
      preferredSide: angleOverlayConfig.preferredSide,
      viewportWidth: width,
      viewportHeight: height,
      language: angleOverlayConfig.language,
      previousTargetReached: prevTargetReachedRef.current,
      circumductionSweepDeg: angleOverlayConfig.circumductionSweepDeg,
    });
    prevTargetReachedRef.current = Boolean(result?.isTargetReached);
    return result;
  }, [angleOverlayConfig, frame, smoothedJoints, screenPoints, width, height]);

  // If no live frame, no ghost reference, and no candidate boxes, render nothing
  if (!frame && !ghostScreenPoints && candidates.length === 0) {
    return null;
  }

  const px = (j: Joint17Name) => screenPoints ? screenPoints[j]?.x ?? 0 : 0;
  const py = (j: Joint17Name) => screenPoints ? screenPoints[j]?.y ?? 0 : 0;
  const vis = (j: Joint17Name) => Boolean(screenPoints && screenPoints[j]) && Boolean(smoothedJoints && !smoothedJoints[j]?.isMissing);

  const gpx = (j: Joint17Name) => ghostScreenPoints ? ghostScreenPoints[j]?.x ?? 0 : 0;
  const gpy = (j: Joint17Name) => ghostScreenPoints ? ghostScreenPoints[j]?.y ?? 0 : 0;
  const gvis = (j: Joint17Name) => Boolean(ghostScreenPoints && ghostScreenPoints[j]);

  // Phase 2: Stage 4 Diagnostic Trace Logging
  if (frame && screenPoints && frame.frameIndex % 15 === 0) {
    const lw = screenPoints['left_wrist'];
    const rw = screenPoints['right_wrist'];
    const la = screenPoints['left_ankle'];
    const ra = screenPoints['right_ankle'];
    console.log(
      `[Stage 4-Screen] Frame #${frame.frameIndex}: ` +
      `L-Wrist=(${lw ? lw.x.toFixed(0) : '--'}, ${lw ? lw.y.toFixed(0) : '--'}), ` +
      `R-Wrist=(${rw ? rw.x.toFixed(0) : '--'}, ${rw ? rw.y.toFixed(0) : '--'}), ` +
      `L-Ankle=(${la ? la.x.toFixed(0) : '--'}, ${la ? la.y.toFixed(0) : '--'}), ` +
      `R-Ankle=(${ra ? ra.x.toFixed(0) : '--'}, ${ra ? ra.y.toFixed(0) : '--'}) on viewport ${width.toFixed(0)}x${height.toFixed(0)}`
    );
  }

  const midShoulderX =
    vis('left_shoulder') && vis('right_shoulder')
      ? (px('left_shoulder') + px('right_shoulder')) / 2
      : width * 0.5;
  const midShoulderY =
    vis('left_shoulder') && vis('right_shoulder')
      ? (py('left_shoulder') + py('right_shoulder')) / 2
      : height * 0.35;

  return (
    <View
      style={styles.overlay}
      pointerEvents="none"
      onLayout={e => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w > 0 && h > 0 && (w !== viewDims.width || h !== viewDims.height)) {
          setViewDims({ width: w, height: h });
        }
      }}>
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {/* Multi-person candidate bounding boxes and focus labels when >1 person is in frame */}
        {candidates.length > 1 &&
          candidates.map((c, idx) => {
            const isSelected = lockedPersonId ? c.personId === lockedPersonId : idx === 0;
            const topLeft = mapVideoToScreen(
              c.boundingBox.minX,
              c.boundingBox.minY,
              width,
              height,
              videoAspectRatio,
            );
            const bottomRight = mapVideoToScreen(
              c.boundingBox.maxX,
              c.boundingBox.maxY,
              width,
              height,
              videoAspectRatio,
            );
            const boxW = Math.max(30, bottomRight.x - topLeft.x);
            const boxH = Math.max(40, bottomRight.y - topLeft.y);
            const labelText = isSelected
              ? 'Patient Locked'
              : `Person ${idx + 1} (Tap to focus)`;

            return (
              <React.Fragment key={c.personId || `cand-${idx}`}>
                <Rect
                  x={topLeft.x}
                  y={topLeft.y}
                  width={boxW}
                  height={boxH}
                  stroke={
                    isSelected
                      ? RehabIQTheme.colors.poseLeftBlue
                      : 'rgba(255,255,255,0.45)'
                  }
                  strokeWidth={isSelected ? 2.5 : 1.5}
                  strokeDasharray={isSelected ? undefined : '6,4'}
                  fill={isSelected ? 'rgba(74,144,217,0.06)' : 'none'}
                  rx={12}
                />
                {/* Candidate label tag */}
                <Rect
                  x={topLeft.x}
                  y={Math.max(8, topLeft.y - 24)}
                  width={isSelected ? 116 : 140}
                  height={20}
                  fill={
                    isSelected
                      ? RehabIQTheme.colors.poseLeftBlue
                      : 'rgba(30,41,59,0.85)'
                  }
                  rx={6}
                />
                <SvgText
                  x={topLeft.x + 8}
                  y={Math.max(8, topLeft.y - 24) + 14}
                  fill="#FFFFFF"
                  fontSize="11"
                  fontWeight="600">
                  {labelText}
                </SvgText>
              </React.Fragment>
            );
          })}

        {/* Phase 4: Raw Vision Landmarks Debug Overlay (translucent yellow/magenta dots & lines) */}
        {debugMode && rawScreenPoints && (
          <>
            {SKELETON_17_BONES.map(([ja, jb]) => {
              const ptA = rawScreenPoints[ja];
              const ptB = rawScreenPoints[jb];
              if (!ptA || !ptB) return null;
              return (
                <Line
                  key={`raw-${ja}-${jb}`}
                  x1={ptA.x}
                  y1={ptA.y}
                  x2={ptB.x}
                  y2={ptB.y}
                  stroke="#F59E0B"
                  strokeWidth={1.5}
                  strokeDasharray="4,3"
                  strokeOpacity={0.7}
                />
              );
            })}
            {COMMON_17_JOINTS.map(j => {
              const pt = rawScreenPoints[j];
              if (!pt) return null;
              return (
                <Circle
                  key={`raw-dot-${j}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={3.5}
                  fill="#F59E0B"
                  stroke="#FFFFFF"
                  strokeWidth={1}
                />
              );
            })}
          </>
        )}

        {/* ===================================================================== */}
        {/* Calibrated Starting Position Ghost Body Guide                          */}
        {/* Translucent Sage / Emerald 17-Joint Skeleton Anchored at Saved Position*/}
        {/* ===================================================================== */}
        {ghostScreenPoints && (
          <React.Fragment key="ghost-body-guide">
            {/* Ghost Head-to-Shoulder Connectors */}
            {gvis('nose') && gvis('left_shoulder') && gvis('right_shoulder') && (
              <>
                <Line
                  x1={gpx('nose')}
                  y1={gpy('nose')}
                  x2={(gpx('left_shoulder') + gpx('right_shoulder')) / 2}
                  y2={(gpy('left_shoulder') + gpy('right_shoulder')) / 2}
                  stroke={isPositionMatched ? '#10B981' : '#6EE7B7'}
                  strokeWidth={2.8}
                  strokeDasharray="5,4"
                  strokeOpacity={isPositionMatched ? 0.90 : 0.50}
                />
              </>
            )}

            {/* Ghost 17 Bones */}
            {SKELETON_17_BONES.map(([ja, jb]) => {
              if (!gvis(ja) || !gvis(jb)) return null;
              return (
                <Line
                  key={`ghost-${ja}-${jb}`}
                  x1={gpx(ja)}
                  y1={gpy(ja)}
                  x2={gpx(jb)}
                  y2={gpy(jb)}
                  stroke={isPositionMatched ? '#10B981' : '#6EE7B7'}
                  strokeWidth={isPositionMatched ? 3.5 : 2.8}
                  strokeDasharray="6,4"
                  strokeOpacity={isPositionMatched ? 0.90 : 0.45}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Ghost Joints */}
            {COMMON_17_JOINTS.map(j => {
              if (j === 'left_eye' || j === 'right_eye' || j === 'left_ear' || j === 'right_ear' || !gvis(j)) {
                return null;
              }
              return (
                <Circle
                  key={`ghost-joint-${j}`}
                  cx={gpx(j)}
                  cy={gpy(j)}
                  r={5.0}
                  fill={isPositionMatched ? '#10B981' : 'rgba(110, 231, 183, 0.65)'}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                  strokeOpacity={0.8}
                />
              );
            })}

            {/* Ghost Position Marker Label near feet/ankles */}
            {(gvis('left_ankle') || gvis('right_ankle')) && (
              <SvgText
                x={(gpx('left_ankle') + gpx('right_ankle')) / 2}
                y={Math.max(gpy('left_ankle'), gpy('right_ankle')) + 24}
                textAnchor="middle"
                fill={isPositionMatched ? '#10B981' : '#6EE7B7'}
                fontSize="12"
                fontWeight="700">
                {isPositionMatched ? '✓ Position Matched' : '📍 Marked Starting Position'}
              </SvgText>
            )}
          </React.Fragment>
        )}

        {/* ===================================================================== */}
        {/* Real 17-Joint Anatomical Pose Skeleton Overlaid Directly Over User     */}
        {/* Crisp lines (strokeWidth 2.8), Blue (#4A90D9), Amber (#E89846), White */}
        {/* ===================================================================== */}
        {screenPoints && smoothedJoints && (
          <React.Fragment key="live-human-skeleton">
            {/* Head-to-Neck & Shoulder Triangle Connectors */}
            {vis('nose') && vis('left_shoulder') && vis('right_shoulder') && (() => {
              const isNoseRed = isJointHighlighted('nose', highlightedJoints);
              const isLeftShRed = isJointHighlighted('left_shoulder', highlightedJoints);
              const isRightShRed = isJointHighlighted('right_shoulder', highlightedJoints);
              const isShoulderLineRed = isBoneHighlighted('left_shoulder', 'right_shoulder', highlightedBones);
              const isNeckRed = isNoseRed || isShoulderLineRed;
              const isLeftClavicleRed = isShoulderLineRed || (isLeftShRed && isNoseRed);
              const isRightClavicleRed = isShoulderLineRed || (isRightShRed && isNoseRed);

              return (
                <>
                  {/* High-contrast backing lines (visible on bright white backgrounds) */}
                  <Line
                    x1={px('nose')}
                    y1={py('nose')}
                    x2={midShoulderX}
                    y2={midShoulderY}
                    stroke={isNeckRed ? 'rgba(239, 68, 68, 0.35)' : 'rgba(15, 23, 42, 0.45)'}
                    strokeWidth={isNeckRed ? 5.4 : 4.4}
                    strokeLinecap="round"
                  />
                  <Line
                    x1={midShoulderX}
                    y1={midShoulderY}
                    x2={px('left_shoulder')}
                    y2={py('left_shoulder')}
                    stroke={isLeftClavicleRed ? 'rgba(239, 68, 68, 0.35)' : 'rgba(15, 23, 42, 0.45)'}
                    strokeWidth={isLeftClavicleRed ? 5.4 : 4.2}
                    strokeLinecap="round"
                  />
                  <Line
                    x1={midShoulderX}
                    y1={midShoulderY}
                    x2={px('right_shoulder')}
                    y2={py('right_shoulder')}
                    stroke={isRightClavicleRed ? 'rgba(239, 68, 68, 0.35)' : 'rgba(15, 23, 42, 0.45)'}
                    strokeWidth={isRightClavicleRed ? 5.4 : 4.2}
                    strokeLinecap="round"
                  />

                  {/* Foreground anatomical lines (White or Red) */}
                  <Line
                    x1={px('nose')}
                    y1={py('nose')}
                    x2={midShoulderX}
                    y2={midShoulderY}
                    stroke={isNeckRed ? '#EF4444' : '#FFFFFF'}
                    strokeWidth={isNeckRed ? 3.6 : 2.8}
                    strokeLinecap="round"
                  />
                  <Line
                    x1={midShoulderX}
                    y1={midShoulderY}
                    x2={px('left_shoulder')}
                    y2={py('left_shoulder')}
                    stroke={isLeftClavicleRed ? '#EF4444' : '#FFFFFF'}
                    strokeWidth={isLeftClavicleRed ? 3.6 : 2.6}
                    strokeLinecap="round"
                  />
                  <Line
                    x1={midShoulderX}
                    y1={midShoulderY}
                    x2={px('right_shoulder')}
                    y2={py('right_shoulder')}
                    stroke={isRightClavicleRed ? '#EF4444' : '#FFFFFF'}
                    strokeWidth={isRightClavicleRed ? 3.6 : 2.6}
                    strokeLinecap="round"
                  />
                </>
              );
            })()}

            {/* 17-Joint Fine Anatomical Bone Lines: White (normal) or Red (violation) */}
            {SKELETON_17_BONES.map(([jointAName, jointBName]) => {
              const jointA = smoothedJoints[jointAName];
              const jointB = smoothedJoints[jointBName];
              if (!jointA || !jointB || jointA.isMissing || jointB.isMissing) {
                return null;
              }
              const ptA = screenPoints[jointAName];
              const ptB = screenPoints[jointBName];
              if (!ptA || !ptB) {
                return null;
              }

              const isBoneRed = isBoneHighlighted(
                jointAName,
                jointBName,
                highlightedBones,
              );
              const boneColor = isBoneRed ? '#EF4444' : '#FFFFFF';
              const rawAvgConf = (jointA.confidence + jointB.confidence) / 2;
              const opacity = isBoneRed
                ? 1.0
                : Math.max(0.35, Math.min(1.0, ((rawAvgConf - 0.15) / 0.25) * 0.65 + 0.35));

              return (
                <React.Fragment key={`${jointAName}-${jointBName}`}>
                  {/* Subtle dark or glowing contrast backing stroke */}
                  <Line
                    x1={ptA.x}
                    y1={ptA.y}
                    x2={ptB.x}
                    y2={ptB.y}
                    stroke={isBoneRed ? 'rgba(239, 68, 68, 0.35)' : 'rgba(15, 23, 42, 0.45)'}
                    strokeWidth={isBoneRed ? 5.4 : 4.4}
                    strokeLinecap="round"
                  />
                  {/* Foreground anatomical line */}
                  <Line
                    x1={ptA.x}
                    y1={ptA.y}
                    x2={ptB.x}
                    y2={ptB.y}
                    stroke={boneColor}
                    strokeOpacity={opacity}
                    strokeWidth={isBoneRed ? 3.6 : 2.8}
                    strokeLinecap="round"
                  />
                </React.Fragment>
              );
            })}

            {/* Neck Pivot Landmark Ring */}
            {vis('left_shoulder') && vis('right_shoulder') && (() => {
              const isNeckRed =
                isJointHighlighted('left_shoulder', highlightedJoints) ||
                isJointHighlighted('right_shoulder', highlightedJoints) ||
                isBoneHighlighted('left_shoulder', 'right_shoulder', highlightedBones);
              return (
                <Circle
                  cx={midShoulderX}
                  cy={midShoulderY}
                  r={isNeckRed ? 5.8 : 5.0}
                  fill={isNeckRed ? '#EF4444' : '#FFFFFF'}
                  stroke={isNeckRed ? '#FCA5A5' : 'rgba(15, 23, 42, 0.65)'}
                  strokeWidth={2.0}
                />
              );
            })()}

            {/* 17 Joint Keypoint Rings: White (normal) or Red (violation) */}
            {COMMON_17_JOINTS.map(jointName => {
              if (
                jointName === 'left_eye' ||
                jointName === 'right_eye' ||
                jointName === 'left_ear' ||
                jointName === 'right_ear'
              ) {
                return null;
              }
              const joint = smoothedJoints[jointName];
              const pt = screenPoints[jointName];
              if (!joint || joint.isMissing || !pt) {
                return null;
              }

              const isRed = isJointHighlighted(jointName, highlightedJoints);
              const dotColor = isRed
                ? '#EF4444'
                : joint.isInterpolated
                  ? '#F59E0B'
                  : '#FFFFFF';

              const ringStroke = isRed
                ? '#FCA5A5'
                : 'rgba(15, 23, 42, 0.65)';

              const opacity = isRed
                ? 1.0
                : Math.max(0.4, Math.min(1.0, joint.confidence));

              return (
                <Circle
                  key={jointName}
                  cx={pt.x}
                  cy={pt.y}
                  r={isRed ? 6.4 : 5.2}
                  fill={dotColor}
                  stroke={ringStroke}
                  strokeWidth={isRed ? 2.6 : 2.0}
                  opacity={opacity}
                />
              );
            })}

            {/* Live Target Joint Angle Callouts Anchored Directly on Active Landmarks */}
            {/* (Suppressed while the REHAB24-6 therapist angle arc is active to avoid duplicate labels.) */}
            {!angleOverlay &&
              liveAngles &&
              liveAngles.map((metric, idx) => {
                if (!metric.anchorJoint) return null;
                const pt = screenPoints[metric.anchorJoint];
                const j = smoothedJoints[metric.anchorJoint];
                if (!pt || !j || j.isMissing) return null;

                const isViolated = isJointHighlighted(
                  metric.anchorJoint,
                  highlightedJoints,
                );
                const val = Math.round(metric.valueDeg);
                const inTarget =
                  metric.targetMinDeg !== undefined &&
                  metric.targetMaxDeg !== undefined &&
                  val >= metric.targetMinDeg &&
                  val <= metric.targetMaxDeg;

                const tagText =
                  metric.targetDeg !== undefined && metric.targetDeg > 0
                    ? `${metric.shortLabelEn ?? metric.labelEn} ${val}°/${Math.round(metric.targetDeg)}°`
                    : `${metric.shortLabelEn ?? metric.labelEn} ${val}°`;
                const pillW = Math.max(66, tagText.length * 6.4 + 14);
                const pillH = 22;
                const isRightSide = metric.anchorJoint.startsWith('right_');
                const rawX = isRightSide ? pt.x - pillW - 12 : pt.x + 12;
                const rawY = pt.y - 11 + (idx % 2 === 1 ? 14 : -14);
                const pillX = Math.max(8, Math.min(width - pillW - 8, rawX));
                const pillY = Math.max(40, Math.min(height - pillH - 40, rawY));

                const bgFill = isViolated
                  ? 'rgba(220, 38, 38, 0.90)'
                  : inTarget
                    ? 'rgba(5, 150, 105, 0.90)'
                    : 'rgba(15, 23, 42, 0.86)';
                const strokeCol = isViolated
                  ? '#FCA5A5'
                  : inTarget
                    ? '#6EE7B7'
                    : '#38BDF8';

                return (
                  <React.Fragment key={`angle-callout-${metric.key}`}>
                    <Line
                      x1={pt.x}
                      y1={pt.y}
                      x2={isRightSide ? pillX + pillW : pillX}
                      y2={pillY + pillH / 2}
                      stroke={strokeCol}
                      strokeWidth={1.3}
                      strokeOpacity={0.85}
                    />
                    <Rect
                      x={pillX}
                      y={pillY}
                      width={pillW}
                      height={pillH}
                      rx={6}
                      fill={bgFill}
                      stroke={strokeCol}
                      strokeWidth={1.2}
                    />
                    <SvgText
                      x={pillX + pillW / 2}
                      y={pillY + 15}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="11"
                      fontWeight="700">
                      {tagText}
                    </SvgText>
                  </React.Fragment>
                );
              })}

            {/* ===================================================================== */}
            {/* Physiotherapist-Defined Live Joint Angle Overlay (REHAB24-6 Ex 6/7/9) */}
            {/* Renders angle arc, connecting rays, target guide, joint markers & HUD */}
            {/* ===================================================================== */}
            {angleOverlay && (() => {
              const accentColor = !angleOverlay.trackingReliable
                ? '#F59E0B'
                : angleOverlay.isTargetReached
                  ? '#10B981'
                  : '#38BDF8';
              const sectorFill = !angleOverlay.trackingReliable
                ? 'rgba(245, 158, 11, 0.16)'
                : angleOverlay.isTargetReached
                  ? 'rgba(16, 185, 129, 0.28)'
                  : 'rgba(56, 189, 248, 0.22)';
              const targetGuideColor = angleOverlay.isTargetReached ? '#10B981' : '#FBBF24';
              const pillW = angleOverlay.isTargetReached ? 124 : 112;
              const pillH = 38;
              const pillX = Math.max(
                8,
                Math.min(width - pillW - 8, angleOverlay.labelPosition.x - pillW / 2),
              );
              const pillY = Math.max(
                8,
                Math.min(height - pillH - 8, angleOverlay.labelPosition.y - pillH / 2),
              );

              return (
                <React.Fragment key={`rehab246-angle-overlay-${angleOverlay.exerciseId}`}>
                  {/* Translucent angle wedge fill */}
                  {Path ? (
                    <Path
                      testID="rehab246-angle-sector"
                      d={angleOverlay.sectorPath}
                      fill={sectorFill}
                    />
                  ) : null}

                  {/* Dashed therapist target guide ray showing how far to move */}
                  <Line
                    testID="rehab246-angle-target-guide"
                    x1={angleOverlay.vertex.x}
                    y1={angleOverlay.vertex.y}
                    x2={angleOverlay.targetGuideEnd.x}
                    y2={angleOverlay.targetGuideEnd.y}
                    stroke={targetGuideColor}
                    strokeWidth={2.2}
                    strokeDasharray="6,4"
                    strokeOpacity={0.9}
                    strokeLinecap="round"
                  />

                  {/* Connecting ray A (vertical reference or proximal limb) */}
                  <Line
                    testID="rehab246-angle-ray-a"
                    x1={angleOverlay.vertex.x}
                    y1={angleOverlay.vertex.y}
                    x2={angleOverlay.rayAEnd.x}
                    y2={angleOverlay.rayAEnd.y}
                    stroke={accentColor}
                    strokeWidth={3.4}
                    strokeDasharray={angleOverlay.isReferenceRayDashed ? '5,4' : undefined}
                    strokeLinecap="round"
                    strokeOpacity={0.95}
                  />

                  {/* Connecting ray B (distal moving limb) */}
                  <Line
                    testID="rehab246-angle-ray-b"
                    x1={angleOverlay.vertex.x}
                    y1={angleOverlay.vertex.y}
                    x2={angleOverlay.rayBEnd.x}
                    y2={angleOverlay.rayBEnd.y}
                    stroke={accentColor}
                    strokeWidth={3.8}
                    strokeLinecap="round"
                    strokeOpacity={0.98}
                  />

                  {/* Crisp SVG angle arc */}
                  {Path ? (
                    <Path
                      testID="rehab246-angle-arc"
                      d={angleOverlay.arcPath}
                      fill="none"
                      stroke={accentColor}
                      strokeWidth={3.4}
                      strokeLinecap="round"
                    />
                  ) : null}

                  {/* Target threshold marker dot along the arc radius */}
                  <Circle
                    testID="rehab246-angle-target-tick"
                    cx={angleOverlay.targetTickPoint.x}
                    cy={angleOverlay.targetTickPoint.y}
                    r={4.2}
                    fill={targetGuideColor}
                    stroke="#0F172A"
                    strokeWidth={1.4}
                  />

                  {/* Highlighted joint markers (outer glow + crisp center) */}
                  {angleOverlay.markers.map(marker => (
                    <React.Fragment key={`angle-marker-${marker.joint}`}>
                      <Circle
                        cx={marker.x}
                        cy={marker.y}
                        r={marker.isVertex ? 11.5 : 8.5}
                        fill={
                          angleOverlay.isTargetReached
                            ? 'rgba(16, 185, 129, 0.28)'
                            : 'rgba(56, 189, 248, 0.25)'
                        }
                      />
                      <Circle
                        testID={
                          marker.isVertex
                            ? 'rehab246-angle-vertex-marker'
                            : `rehab246-angle-marker-${marker.joint}`
                        }
                        cx={marker.x}
                        cy={marker.y}
                        r={marker.isVertex ? 7.2 : 5.6}
                        fill={accentColor}
                        stroke="#FFFFFF"
                        strokeWidth={2.2}
                      />
                    </React.Fragment>
                  ))}

                  {/* Numerical current vs therapist target angle readout pill */}
                  <Rect
                    testID="rehab246-angle-label-pill"
                    x={pillX}
                    y={pillY}
                    width={pillW}
                    height={pillH}
                    rx={10}
                    fill={
                      angleOverlay.isTargetReached
                        ? 'rgba(6, 78, 59, 0.92)'
                        : 'rgba(15, 23, 42, 0.88)'
                    }
                    stroke={accentColor}
                    strokeWidth={1.8}
                  />
                  <SvgText
                    testID="rehab246-angle-label-value"
                    x={pillX + pillW / 2}
                    y={pillY + 17}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="13"
                    fontWeight="800">
                    {angleOverlay.labelText}
                  </SvgText>
                  <SvgText
                    testID="rehab246-angle-label-status"
                    x={pillX + pillW / 2}
                    y={pillY + 31}
                    textAnchor="middle"
                    fill={angleOverlay.isTargetReached ? '#6EE7B7' : '#BAE6FD'}
                    fontSize="9.5"
                    fontWeight="700">
                    {angleOverlay.statusText}
                  </SvgText>
                </React.Fragment>
              );
            })()}
          </React.Fragment>
        )}
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
});
