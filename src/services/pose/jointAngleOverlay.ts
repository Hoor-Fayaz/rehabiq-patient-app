import { isSupportedExerciseId } from '../../constants/exercises';
import {
  Joint17Name,
  NormalizedPoseFrame,
  SupportedLanguage,
} from '../../types';
import { FilteredJointOutput } from '../../utils/oneEuroFilter';
import {
  computeRehab246AngleOverlayGeometry,
  getRehab246ExerciseThresholds,
  Rehab246AngleMarker,
  ScreenPoint2D,
} from '../ai/rehab246Evaluation';

/** Minimum landmark confidence required before green target-achieved feedback may activate. */
export const MIN_OVERLAY_JOINT_CONFIDENCE = 0.45;
/** Default hysteresis (degrees) to prevent green/normal flicker from minor landmark jitter. */
export const TARGET_REACHED_HYSTERESIS_DEG = 4;

export interface ExerciseJointAngleOverlayGeometry {
  exerciseId: number;
  activeSide: 'left' | 'right';
  jointLabelEn: string;
  jointLabelUr: string;
  vertex: ScreenPoint2D;
  rayAEnd: ScreenPoint2D;
  rayBEnd: ScreenPoint2D;
  targetGuideEnd: ScreenPoint2D;
  targetTickPoint: ScreenPoint2D;
  arcPath: string;
  sectorPath: string;
  arcRadius: number;
  markers: Rehab246AngleMarker[];
  currentAngleDeg: number;
  targetAngleDeg: number;
  targetAchievementDeg: number;
  isTargetReached: boolean;
  trackingReliable: boolean;
  progressRatio: number;
  labelPosition: ScreenPoint2D;
  labelText: string;
  statusText: string;
  isReferenceRayDashed: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function angle3Points2DDeg(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return 180;
  const cos = clamp((v1x * v2x + v1y * v2y) / (m1 * m2), -1, 1);
  return Math.round((Math.acos(cos) * 180) / Math.PI);
}

/**
 * Applies anti-flicker hysteresis to target-angle achievement.
 * Never returns true when `trackingReliable` is false.
 */
export function evaluateTargetReachedWithHysteresis(params: {
  currentAngleDeg: number;
  targetAchievementDeg: number;
  previousTargetReached?: boolean;
  trackingReliable: boolean;
  hysteresisDeg?: number;
}): boolean {
  if (!params.trackingReliable) {
    return false;
  }
  const h = params.hysteresisDeg ?? TARGET_REACHED_HYSTERESIS_DEG;
  if (params.previousTargetReached) {
    return params.currentAngleDeg >= Math.max(0, params.targetAchievementDeg - h);
  }
  return params.currentAngleDeg >= params.targetAchievementDeg;
}

/**
 * Returns the target-achievement angle threshold (degrees) for each of the 8 supported
 * exercises, scaled dynamically from the therapist's configured `targetAngleDeg`.
 */
export function getExerciseOverlayTargetThresholdDeg(
  exerciseId: number,
  targetAngleDeg: number,
): number {
  const safeTarget = Math.max(15, Math.round(targetAngleDeg));
  if (exerciseId === 6 || exerciseId === 7 || exerciseId === 9) {
    return getRehab246ExerciseThresholds(exerciseId, safeTarget).targetAchievementDeg;
  }
  if (exerciseId === 1) {
    // Shoulder Abduction: 88% of configured target (e.g. 79° for 90°)
    return Math.min(safeTarget, Math.round(safeTarget * 0.88));
  }
  if (exerciseId === 3) {
    // Shoulder Circumduction: 88% of full circular target (e.g. 317° for 360°)
    return Math.min(safeTarget, Math.round(safeTarget * 0.88));
  }
  // Exercises 2 (Shoulder External Rotation), 5 (Hip Flexion), 10 (Lumbar Flexion)
  return Math.min(safeTarget, Math.round(safeTarget * 0.85));
}

function buildShortestArc(
  vertex: ScreenPoint2D,
  radius: number,
  startAngleRad: number,
  endAngleRad: number,
): { arcPath: string; sectorPath: string; bisectorAngleRad: number } {
  let delta = endAngleRad - startAngleRad;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  const clampedDelta =
    Math.abs(delta) < 0.03 ? (delta >= 0 ? 0.03 : -0.03) : delta;
  const effectiveEnd = startAngleRad + clampedDelta;

  const sx = vertex.x + radius * Math.cos(startAngleRad);
  const sy = vertex.y + radius * Math.sin(startAngleRad);
  const ex = vertex.x + radius * Math.cos(effectiveEnd);
  const ey = vertex.y + radius * Math.sin(effectiveEnd);
  const largeArcFlag = Math.abs(clampedDelta) > Math.PI ? 1 : 0;
  const sweepFlag = clampedDelta >= 0 ? 1 : 0;

  return {
    arcPath: `M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 ${largeArcFlag} ${sweepFlag} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    sectorPath: `M ${vertex.x.toFixed(1)} ${vertex.y.toFixed(1)} L ${sx.toFixed(1)} ${sy.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 ${largeArcFlag} ${sweepFlag} ${ex.toFixed(1)} ${ey.toFixed(1)} Z`,
    bisectorAngleRad: startAngleRad + clampedDelta / 2,
  };
}

/**
 * Computes live anatomical joint-angle overlay geometry and green-feedback state
 * for ALL 8 supported RehabIQ exercises:
 * - REHAB24-6: 6 (Leg Abduction), 7 (Squat), 9 (Forward Lunge)
 * - MobiPhysio: 1 (Shoulder Abduction), 2 (Shoulder External Rotation),
 *   3 (Shoulder Circumduction), 5 (Hip Flexion), 10 (Lumbar Flexion)
 */
export function computeExerciseJointAngleOverlay(params: {
  exerciseId: number;
  frame: NormalizedPoseFrame | null;
  smoothedJoints: Record<Joint17Name, FilteredJointOutput> | null;
  screenPoints: Partial<Record<Joint17Name, ScreenPoint2D>> | null;
  targetAngleDeg: number;
  preferredSide?: 'left' | 'right' | 'bilateral';
  viewportWidth: number;
  viewportHeight: number;
  language?: SupportedLanguage;
  previousTargetReached?: boolean;
  /** Optional accumulated sweep angle (used by Shoulder Circumduction Ex#3). */
  circumductionSweepDeg?: number;
}): ExerciseJointAngleOverlayGeometry | null {
  const {
    exerciseId,
    frame,
    smoothedJoints,
    screenPoints,
    targetAngleDeg,
    preferredSide,
    viewportWidth,
    viewportHeight,
    language = 'en',
    previousTargetReached = false,
    circumductionSweepDeg,
  } = params;

  if (!isSupportedExerciseId(exerciseId)) {
    return null;
  }
  if (!frame || !smoothedJoints || !screenPoints) {
    return null;
  }
  if (!Number.isFinite(targetAngleDeg) || targetAngleDeg <= 0) {
    return null;
  }

  const safeTargetDeg = Math.round(targetAngleDeg);
  const targetAchievementDeg = getExerciseOverlayTargetThresholdDeg(
    exerciseId,
    safeTargetDeg,
  );
  const isUr = language === 'ur';

  const getLm = (name: Joint17Name) => {
    const s = smoothedJoints[name];
    const raw = frame.joints[name];
    if (!s || s.isMissing || !screenPoints[name]) {
      return null;
    }
    const conf = Math.min(s.confidence, raw?.confidence ?? s.confidence);
    return {
      x: s.x,
      y: s.y,
      confidence: conf,
      isReliable: conf >= MIN_OVERLAY_JOINT_CONFIDENCE,
      screen: screenPoints[name]!,
    };
  };

  // =========================================================================
  // EXISTING 3 REHAB24-6 EXERCISES (6, 7, 9): preserve geometry + add strict
  // confidence gating & anti-flicker hysteresis
  // =========================================================================
  if (exerciseId === 6 || exerciseId === 7 || exerciseId === 9) {
    const base = computeRehab246AngleOverlayGeometry({
      exerciseId,
      frame,
      smoothedJoints,
      screenPoints,
      targetAngleDeg: safeTargetDeg,
      preferredSide,
      viewportWidth,
      viewportHeight,
      language,
    });
    if (!base) return null;

    const requiredJoints: Joint17Name[] = base.markers
      .map(m => m.joint)
      .filter((j): j is Joint17Name => j !== 'vertical_ref');
    const trackingReliable = requiredJoints.every(j => {
      const lm = getLm(j);
      return Boolean(lm && lm.isReliable);
    });

    const isTargetReached = evaluateTargetReachedWithHysteresis({
      currentAngleDeg: base.currentAngleDeg,
      targetAchievementDeg,
      previousTargetReached,
      trackingReliable,
    });

    const statusText = !trackingReliable
      ? isUr
        ? 'ٹریکنگ واضح نہیں'
        : 'Tracking Unclear'
      : isTargetReached
        ? isUr
          ? 'ہدف مکمل ✓'
          : 'Target Reached ✓'
        : isUr
          ? `ہدف ${safeTargetDeg}°`
          : `Target ${safeTargetDeg}°`;

    return {
      ...base,
      targetAchievementDeg,
      isTargetReached,
      trackingReliable,
      labelText: `${base.currentAngleDeg}° / ${safeTargetDeg}°${isTargetReached ? ' ✓' : ''}`,
      statusText,
    };
  }

  // Helper to pick best visible anatomical side when bilateral/unspecified
  const pickSide = (
    leftScore: number,
    rightScore: number,
    leftOk: boolean,
    rightOk: boolean,
  ): 'left' | 'right' => {
    if (preferredSide === 'left' && leftOk) return 'left';
    if (preferredSide === 'right' && rightOk) return 'right';
    if (!leftOk && rightOk) return 'right';
    if (leftOk && !rightOk) return 'left';
    return rightScore > leftScore + 4 ? 'right' : 'left';
  };

  // =========================================================================
  // 1. SHOULDER ABDUCTION (exercise_id === 1)
  // Vertex: {side}_shoulder; Ref: vertical downward; Moving: shoulder -> elbow/wrist
  // =========================================================================
  if (exerciseId === 1) {
    const lSh = getLm('left_shoulder');
    const lEl = getLm('left_elbow');
    const lWr = getLm('left_wrist');
    const rSh = getLm('right_shoulder');
    const rEl = getLm('right_elbow');
    const rWr = getLm('right_wrist');

    const leftOk = Boolean(lSh && lEl && lWr);
    const rightOk = Boolean(rSh && rEl && rWr);
    if (!leftOk && !rightOk) return null;

    const armAbductionDeg = (
      sh: { x: number; y: number },
      el: { x: number; y: number },
      wr: { x: number; y: number },
    ) => {
      const dx = wr.x - sh.x;
      const dy = wr.y - sh.y;
      const degW = Math.round((Math.atan2(Math.abs(dx), dy) * 180) / Math.PI);
      const degE = Math.round(
        (Math.atan2(Math.abs(el.x - sh.x), el.y - sh.y) * 180) / Math.PI,
      );
      return clamp(Math.round((degW + degE) / 2), 0, 180);
    };

    const leftDeg = lSh && lEl && lWr ? armAbductionDeg(lSh, lEl, lWr) : -1;
    const rightDeg = rSh && rEl && rWr ? armAbductionDeg(rSh, rEl, rWr) : -1;
    const activeSide = pickSide(leftDeg, rightDeg, leftOk, rightOk);

    const sh = activeSide === 'right' ? rSh! : lSh!;
    const el = activeSide === 'right' ? rEl! : lEl!;
    const wr = activeSide === 'right' ? rWr! : lWr!;
    const trackingReliable = sh.isReliable && el.isReliable && wr.isReliable;
    const currentAngleDeg = activeSide === 'right' ? rightDeg : leftDeg;
    const isTargetReached = evaluateTargetReachedWithHysteresis({
      currentAngleDeg,
      targetAchievementDeg,
      previousTargetReached,
      trackingReliable,
    });

    const vertex = sh.screen;
    const armLen = Math.max(48, Math.hypot(wr.screen.x - vertex.x, wr.screen.y - vertex.y));
    const refRayLen = Math.min(armLen, Math.max(60, viewportHeight * 0.18));
    const rayAEnd: ScreenPoint2D = { x: vertex.x, y: Math.min(viewportHeight - 24, vertex.y + refRayLen) };
    const rayBEnd = wr.screen;

    const otherSh = activeSide === 'right' ? lSh : rSh;
    const outwardSign =
      Math.abs(wr.screen.x - vertex.x) > 8
        ? Math.sign(wr.screen.x - vertex.x)
        : otherSh
          ? Math.sign(vertex.x - otherSh.screen.x) || 1
          : activeSide === 'left'
            ? -1
            : 1;

    const startRad = Math.PI / 2;
    const endRad = Math.atan2(rayBEnd.y - vertex.y, rayBEnd.x - vertex.x);
    const targetRad = startRad - outwardSign * ((safeTargetDeg * Math.PI) / 180);
    const arcRadius = clamp(armLen * 0.34, 30, 58);
    const { arcPath, sectorPath, bisectorAngleRad } = buildShortestArc(
      vertex,
      arcRadius,
      startRad,
      endRad,
    );

    return {
      exerciseId: 1,
      activeSide,
      jointLabelEn: 'Shoulder Abduction',
      jointLabelUr: 'کندھے کا زاویہ',
      vertex,
      rayAEnd,
      rayBEnd,
      targetGuideEnd: {
        x: vertex.x + refRayLen * Math.cos(targetRad),
        y: vertex.y + refRayLen * Math.sin(targetRad),
      },
      targetTickPoint: {
        x: vertex.x + arcRadius * Math.cos(targetRad),
        y: vertex.y + arcRadius * Math.sin(targetRad),
      },
      arcPath,
      sectorPath,
      arcRadius,
      markers: [
        { joint: `${activeSide}_shoulder`, x: vertex.x, y: vertex.y, isVertex: true },
        { joint: `${activeSide}_elbow`, x: el.screen.x, y: el.screen.y, isVertex: false },
        { joint: `${activeSide}_wrist`, x: wr.screen.x, y: wr.screen.y, isVertex: false },
      ],
      currentAngleDeg,
      targetAngleDeg: safeTargetDeg,
      targetAchievementDeg,
      isTargetReached,
      trackingReliable,
      progressRatio: clamp(currentAngleDeg / safeTargetDeg, 0, 1),
      labelPosition: {
        x: clamp(vertex.x + (arcRadius + 38) * Math.cos(bisectorAngleRad), 64, viewportWidth - 64),
        y: clamp(vertex.y + (arcRadius + 38) * Math.sin(bisectorAngleRad), 56, viewportHeight - 56),
      },
      labelText: `${currentAngleDeg}° / ${safeTargetDeg}°${isTargetReached ? ' ✓' : ''}`,
      statusText: !trackingReliable
        ? isUr ? 'ٹریکنگ واضح نہیں' : 'Tracking Unclear'
        : isTargetReached
          ? isUr ? 'ہدف مکمل ✓' : 'Target Reached ✓'
          : isUr ? `ہدف ${safeTargetDeg}°` : `Target ${safeTargetDeg}°`,
      isReferenceRayDashed: true,
    };
  }

  // =========================================================================
  // 2. SHOULDER EXTERNAL ROTATION (exercise_id === 2)
  // Vertex: {side}_elbow; Outward forearm rotation angle (elbow -> wrist)
  // =========================================================================
  if (exerciseId === 2) {
    const lSh = getLm('left_shoulder');
    const lEl = getLm('left_elbow');
    const lWr = getLm('left_wrist');
    const rSh = getLm('right_shoulder');
    const rEl = getLm('right_elbow');
    const rWr = getLm('right_wrist');

    const leftOk = Boolean(lSh && lEl && lWr);
    const rightOk = Boolean(rSh && rEl && rWr);
    if (!leftOk && !rightOk) return null;

    const extRotDeg = (
      sh: { x: number; y: number },
      el: { x: number; y: number },
      wr: { x: number; y: number },
      otherSh?: { x: number; y: number } | null,
    ) => {
      const upperArmLen = Math.max(0.05, Math.hypot(el.x - sh.x, el.y - sh.y));
      const outwardSign =
        otherSh && Math.abs(sh.x - otherSh.x) > 1e-4
          ? sh.x > otherSh.x ? 1 : -1
          : 1;
      const outwardDx = Math.max(0, (wr.x - el.x) * outwardSign);
      const ratio = clamp(outwardDx / upperArmLen, 0, 1);
      return Math.round((Math.asin(ratio) * 180) / Math.PI);
    };

    const leftDeg = lSh && lEl && lWr ? extRotDeg(lSh, lEl, lWr, rSh) : -1;
    const rightDeg = rSh && rEl && rWr ? extRotDeg(rSh, rEl, rWr, lSh) : -1;
    const activeSide = pickSide(leftDeg, rightDeg, leftOk, rightOk);

    const sh = activeSide === 'right' ? rSh! : lSh!;
    const el = activeSide === 'right' ? rEl! : lEl!;
    const wr = activeSide === 'right' ? rWr! : lWr!;
    const trackingReliable = sh.isReliable && el.isReliable && wr.isReliable;
    const currentAngleDeg = activeSide === 'right' ? rightDeg : leftDeg;
    const isTargetReached = evaluateTargetReachedWithHysteresis({
      currentAngleDeg,
      targetAchievementDeg,
      previousTargetReached,
      trackingReliable,
    });

    const vertex = el.screen;
    const forearmLen = Math.max(40, Math.hypot(wr.screen.x - vertex.x, wr.screen.y - vertex.y));
    const refRayLen = Math.min(forearmLen, 72);
    // Anterior neutral reference ray (downward/neutral from elbow)
    const rayAEnd: ScreenPoint2D = { x: vertex.x, y: Math.min(viewportHeight - 24, vertex.y + refRayLen) };
    const rayBEnd = wr.screen;

    const otherSh = activeSide === 'right' ? lSh : rSh;
    const outwardSign =
      otherSh && Math.abs(sh.screen.x - otherSh.screen.x) > 8
        ? Math.sign(sh.screen.x - otherSh.screen.x)
        : activeSide === 'left' ? -1 : 1;

    const startRad = Math.PI / 2;
    const endRad = Math.atan2(rayBEnd.y - vertex.y, rayBEnd.x - vertex.x);
    const targetRad = startRad - outwardSign * ((safeTargetDeg * Math.PI) / 180);
    const arcRadius = clamp(forearmLen * 0.42, 26, 50);
    const { arcPath, sectorPath, bisectorAngleRad } = buildShortestArc(
      vertex,
      arcRadius,
      startRad,
      endRad,
    );

    return {
      exerciseId: 2,
      activeSide,
      jointLabelEn: 'External Rotation',
      jointLabelUr: 'کندھے کی بیرونی گردش',
      vertex,
      rayAEnd,
      rayBEnd,
      targetGuideEnd: {
        x: vertex.x + refRayLen * Math.cos(targetRad),
        y: vertex.y + refRayLen * Math.sin(targetRad),
      },
      targetTickPoint: {
        x: vertex.x + arcRadius * Math.cos(targetRad),
        y: vertex.y + arcRadius * Math.sin(targetRad),
      },
      arcPath,
      sectorPath,
      arcRadius,
      markers: [
        { joint: `${activeSide}_elbow`, x: vertex.x, y: vertex.y, isVertex: true },
        { joint: `${activeSide}_shoulder`, x: sh.screen.x, y: sh.screen.y, isVertex: false },
        { joint: `${activeSide}_wrist`, x: wr.screen.x, y: wr.screen.y, isVertex: false },
      ],
      currentAngleDeg,
      targetAngleDeg: safeTargetDeg,
      targetAchievementDeg,
      isTargetReached,
      trackingReliable,
      progressRatio: clamp(currentAngleDeg / safeTargetDeg, 0, 1),
      labelPosition: {
        x: clamp(vertex.x + (arcRadius + 36) * Math.cos(bisectorAngleRad), 64, viewportWidth - 64),
        y: clamp(vertex.y + (arcRadius + 36) * Math.sin(bisectorAngleRad), 56, viewportHeight - 56),
      },
      labelText: `${currentAngleDeg}° / ${safeTargetDeg}°${isTargetReached ? ' ✓' : ''}`,
      statusText: !trackingReliable
        ? isUr ? 'ٹریکنگ واضح نہیں' : 'Tracking Unclear'
        : isTargetReached
          ? isUr ? 'ہدف مکمل ✓' : 'Target Reached ✓'
          : isUr ? `ہدف ${safeTargetDeg}°` : `Target ${safeTargetDeg}°`,
      isReferenceRayDashed: true,
    };
  }

  // =========================================================================
  // 3. SHOULDER CIRCUMDUCTION (exercise_id === 3)
  // Vertex: {side}_shoulder; Circular sweep angle vs configured target (e.g. 360°)
  // =========================================================================
  if (exerciseId === 3) {
    const lSh = getLm('left_shoulder');
    const lEl = getLm('left_elbow');
    const lWr = getLm('left_wrist');
    const rSh = getLm('right_shoulder');
    const rEl = getLm('right_elbow');
    const rWr = getLm('right_wrist');

    const leftOk = Boolean(lSh && lEl && lWr);
    const rightOk = Boolean(rSh && rEl && rWr);
    if (!leftOk && !rightOk) return null;

    const activeSide = pickSide(
      leftOk ? lWr!.confidence * 100 : -1,
      rightOk ? rWr!.confidence * 100 : -1,
      leftOk,
      rightOk,
    );
    const sh = activeSide === 'right' ? rSh! : lSh!;
    const el = activeSide === 'right' ? rEl! : lEl!;
    const wr = activeSide === 'right' ? rWr! : lWr!;
    const trackingReliable = sh.isReliable && el.isReliable && wr.isReliable;

    const bearingDeg = Math.round(
      ((Math.atan2(wr.y - sh.y, wr.x - sh.x) * 180) / Math.PI + 360) % 360,
    );
    const currentAngleDeg = clamp(
      typeof circumductionSweepDeg === 'number' && Number.isFinite(circumductionSweepDeg)
        ? Math.round(circumductionSweepDeg)
        : bearingDeg,
      0,
      360,
    );
    const isTargetReached = evaluateTargetReachedWithHysteresis({
      currentAngleDeg,
      targetAchievementDeg,
      previousTargetReached,
      trackingReliable,
    });

    const vertex = sh.screen;
    const armLen = Math.max(46, Math.hypot(wr.screen.x - vertex.x, wr.screen.y - vertex.y));
    const refRayLen = Math.min(armLen, 72);
    const rayAEnd: ScreenPoint2D = { x: vertex.x, y: Math.min(viewportHeight - 24, vertex.y + refRayLen) };
    const rayBEnd = wr.screen;

    const startRad = Math.PI / 2;
    const sweepRad = (clamp(currentAngleDeg, 2, 355) * Math.PI) / 180;
    const endRad = startRad - sweepRad;
    const arcRadius = clamp(armLen * 0.36, 28, 54);
    const { arcPath, sectorPath } = buildShortestArc(
      vertex,
      arcRadius,
      startRad,
      endRad,
    );
    const targetRad = startRad - ((clamp(safeTargetDeg, 15, 355) * Math.PI) / 180);

    return {
      exerciseId: 3,
      activeSide,
      jointLabelEn: 'Shoulder Circle',
      jointLabelUr: 'کندھے کی گول گردش',
      vertex,
      rayAEnd,
      rayBEnd,
      targetGuideEnd: {
        x: vertex.x + refRayLen * Math.cos(targetRad),
        y: vertex.y + refRayLen * Math.sin(targetRad),
      },
      targetTickPoint: {
        x: vertex.x + arcRadius * Math.cos(targetRad),
        y: vertex.y + arcRadius * Math.sin(targetRad),
      },
      arcPath,
      sectorPath,
      arcRadius,
      markers: [
        { joint: `${activeSide}_shoulder`, x: vertex.x, y: vertex.y, isVertex: true },
        { joint: `${activeSide}_elbow`, x: el.screen.x, y: el.screen.y, isVertex: false },
        { joint: `${activeSide}_wrist`, x: wr.screen.x, y: wr.screen.y, isVertex: false },
      ],
      currentAngleDeg,
      targetAngleDeg: safeTargetDeg,
      targetAchievementDeg,
      isTargetReached,
      trackingReliable,
      progressRatio: clamp(currentAngleDeg / safeTargetDeg, 0, 1),
      labelPosition: {
        x: clamp(vertex.x + (activeSide === 'right' ? 54 : -54), 64, viewportWidth - 64),
        y: clamp(vertex.y - 34, 56, viewportHeight - 56),
      },
      labelText: `${currentAngleDeg}° / ${safeTargetDeg}°${isTargetReached ? ' ✓' : ''}`,
      statusText: !trackingReliable
        ? isUr ? 'ٹریکنگ واضح نہیں' : 'Tracking Unclear'
        : isTargetReached
          ? isUr ? 'ہدف مکمل ✓' : 'Target Reached ✓'
          : isUr ? `ہدف ${safeTargetDeg}°` : `Target ${safeTargetDeg}°`,
      isReferenceRayDashed: true,
    };
  }

  // =========================================================================
  // 5. HIP FLEXION (exercise_id === 5) & 10. LUMBAR FLEXION (exercise_id === 10)
  // Vertex: {side}_hip; Angle: 180° - angle(shoulder, hip, knee) (rotation-invariant)
  // =========================================================================
  const lSh = getLm('left_shoulder');
  const lHip = getLm('left_hip');
  const lKnee = getLm('left_knee');
  const rSh = getLm('right_shoulder');
  const rHip = getLm('right_hip');
  const rKnee = getLm('right_knee');

  const leftOk = Boolean(lSh && lHip && lKnee);
  const rightOk = Boolean(rSh && rHip && rKnee);
  if (!leftOk && !rightOk) return null;

  const leftFlexDeg = lSh && lHip && lKnee ? clamp(180 - angle3Points2DDeg(lSh, lHip, lKnee), 0, 150) : -1;
  const rightFlexDeg = rSh && rHip && rKnee ? clamp(180 - angle3Points2DDeg(rSh, rHip, rKnee), 0, 150) : -1;
  const activeSide = pickSide(leftFlexDeg, rightFlexDeg, leftOk, rightOk);

  const sh = activeSide === 'right' ? rSh! : lSh!;
  const hip = activeSide === 'right' ? rHip! : lHip!;
  const knee = activeSide === 'right' ? rKnee! : lKnee!;
  const trackingReliable = sh.isReliable && hip.isReliable && knee.isReliable;
  const currentAngleDeg = activeSide === 'right' ? rightFlexDeg : leftFlexDeg;
  const isTargetReached = evaluateTargetReachedWithHysteresis({
    currentAngleDeg,
    targetAchievementDeg,
    previousTargetReached,
    trackingReliable,
  });

  const vertex = hip.screen;
  // Reference ray extends straight opposite shoulder->hip (0° flexion baseline)
  const shDx = sh.screen.x - vertex.x;
  const shDy = sh.screen.y - vertex.y;
  const shLen = Math.max(40, Math.hypot(shDx, shDy));
  const kneeLen = Math.max(40, Math.hypot(knee.screen.x - vertex.x, knee.screen.y - vertex.y));
  const refLen = Math.min(kneeLen, 96);

  const refRayAngle = Math.atan2(-shDy, -shDx); // straight extended leg line
  const rayAEnd: ScreenPoint2D = {
    x: vertex.x + refLen * Math.cos(refRayAngle),
    y: vertex.y + refLen * Math.sin(refRayAngle),
  };
  const rayBEnd = exerciseId === 10 ? sh.screen : knee.screen;

  const startRad = exerciseId === 10
    ? Math.atan2(knee.screen.y - vertex.y, knee.screen.x - vertex.x) - Math.PI
    : refRayAngle;
  const endRad = Math.atan2(rayBEnd.y - vertex.y, rayBEnd.x - vertex.x);
  let sweepDir = endRad - startRad;
  while (sweepDir > Math.PI) sweepDir -= 2 * Math.PI;
  while (sweepDir < -Math.PI) sweepDir += 2 * Math.PI;
  const dirSign = sweepDir >= 0 ? 1 : -1;
  const targetRad = startRad + dirSign * ((safeTargetDeg * Math.PI) / 180);

  const arcRadius = clamp(Math.min(shLen, kneeLen) * 0.36, 28, 56);
  const { arcPath, sectorPath, bisectorAngleRad } = buildShortestArc(
    vertex,
    arcRadius,
    startRad,
    endRad,
  );

  return {
    exerciseId,
    activeSide,
    jointLabelEn: exerciseId === 5 ? 'Hip Flexion' : 'Lumbar Flexion',
    jointLabelUr: exerciseId === 5 ? 'کولہے کا زاویہ' : 'کمر کا جھکاؤ',
    vertex,
    rayAEnd,
    rayBEnd,
    targetGuideEnd: {
      x: vertex.x + refLen * Math.cos(targetRad),
      y: vertex.y + refLen * Math.sin(targetRad),
    },
    targetTickPoint: {
      x: vertex.x + arcRadius * Math.cos(targetRad),
      y: vertex.y + arcRadius * Math.sin(targetRad),
    },
    arcPath,
    sectorPath,
    arcRadius,
    markers: [
      { joint: `${activeSide}_hip`, x: vertex.x, y: vertex.y, isVertex: true },
      { joint: `${activeSide}_knee`, x: knee.screen.x, y: knee.screen.y, isVertex: false },
      { joint: `${activeSide}_shoulder`, x: sh.screen.x, y: sh.screen.y, isVertex: false },
    ],
    currentAngleDeg,
    targetAngleDeg: safeTargetDeg,
    targetAchievementDeg,
    isTargetReached,
    trackingReliable,
    progressRatio: clamp(currentAngleDeg / safeTargetDeg, 0, 1),
    labelPosition: {
      x: clamp(vertex.x + (arcRadius + 40) * Math.cos(bisectorAngleRad), 64, viewportWidth - 64),
      y: clamp(vertex.y + (arcRadius + 40) * Math.sin(bisectorAngleRad), 56, viewportHeight - 56),
    },
    labelText: `${currentAngleDeg}° / ${safeTargetDeg}°${isTargetReached ? ' ✓' : ''}`,
    statusText: !trackingReliable
      ? isUr ? 'ٹریکنگ واضح نہیں' : 'Tracking Unclear'
      : isTargetReached
        ? isUr ? 'ہدف مکمل ✓' : 'Target Reached ✓'
        : isUr ? `ہدف ${safeTargetDeg}°` : `Target ${safeTargetDeg}°`,
    isReferenceRayDashed: true,
  };
}
