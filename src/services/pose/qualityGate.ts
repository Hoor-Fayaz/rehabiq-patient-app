import { CAPTURE_QUALITY_CONSTANTS } from '../../constants/pose';
import {
  CaptureQualityStatus,
  ExerciseDefinition,
  Joint17Name,
  NormalizedPoseFrame,
} from '../../types';

export interface FrameQualityMetrics {
  brightness: number; // [0, 1]
  sharpness: number; // [0, 1]
  detectedPeopleCount: number;
  patientSelected: boolean;
  selectedPersonId: string | null;
  consecutiveMissingRequiredFrames: number;
  sessionDurationMs?: number;
}

/**
 * Evaluates capture-quality controls for a given exercise (Section 10.2 & Table 7.1).
 * Accurately determines body visibility, required joint coverage, and framing states.
 */
export function evaluateCaptureQualityGate(
  frame: NormalizedPoseFrame | null,
  exercise: ExerciseDefinition,
  metrics: FrameQualityMetrics,
): CaptureQualityStatus {
  const lightingPassed =
    metrics.brightness >= CAPTURE_QUALITY_CONSTANTS.MIN_BRIGHTNESS &&
    metrics.brightness <= CAPTURE_QUALITY_CONSTANTS.MAX_BRIGHTNESS &&
    metrics.sharpness >= CAPTURE_QUALITY_CONSTANTS.MIN_SHARPNESS;

  const multiplePeopleDetected = metrics.detectedPeopleCount > 1;

  // Multiple people in view and patient has not been selected yet
  if (multiplePeopleDetected && !metrics.patientSelected) {
    return {
      isReady: false,
      framingPassed: false,
      distancePassed: true,
      lightingPassed,
      requiredJointsVisible: false,
      missingRequiredJoints: [...exercise.required_joints],
      multiplePeopleDetected: true,
      patientSelected: false,
      selectedPersonId: null,
      trackingLost: false,
      prolongedGapDetected: false,
      guidanceMessageEn: 'Multiple people detected. Select the patient to continue.',
      guidanceMessageUr: 'ایک سے زیادہ افراد موجود ہیں۔ جاری رکھنے کے لیے مریض کو منتخب کریں۔',
    };
  }

  // When no body has been detected yet
  if (!frame) {
    const isTimeout =
      typeof metrics.sessionDurationMs === 'number' &&
      metrics.sessionDurationMs >= 8000;

    let guidanceMessageEn = isTimeout
      ? 'Unable to detect body. Ensure good room lighting, step back 2–3 meters, and face the camera directly.'
      : 'Searching for body — stand in front of the camera.';
    let guidanceMessageUr = isTimeout
      ? 'جسم کا پتہ نہیں چل سکا۔ کمرے کی روشنی بہتر کریں، 2 سے 3 میٹر پیچھے ہٹیں، اور کیمرے کے سامنے سیدھے کھڑے ہوں۔'
      : 'کیمرہ باڈی تلاش کر رہا ہے — براہ کرم کیمرے کے سامنے آئیں۔';

    if (metrics.patientSelected && metrics.selectedPersonId) {
      guidanceMessageEn = 'Patient not detected — return to frame';
      guidanceMessageUr = 'مریض کا پتہ نہیں چل سکا — براہ کرم کیمرے کے سامنے آئیں';
    }

    return {
      isReady: false,
      framingPassed: false,
      distancePassed: false,
      lightingPassed,
      requiredJointsVisible: false,
      missingRequiredJoints: [...exercise.required_joints],
      multiplePeopleDetected,
      patientSelected: metrics.patientSelected,
      selectedPersonId: metrics.selectedPersonId,
      trackingLost: true,
      prolongedGapDetected: true,
      guidanceMessageEn,
      guidanceMessageUr,
    };
  }

  // Check required joints for the selected exercise
  const missingRequiredJoints: Joint17Name[] = [];
  const reqVisibleYs: number[] = [];
  const reqVisibleXs: number[] = [];

  for (const jointName of exercise.required_joints) {
    const joint = frame.joints[jointName];
    if (
      !joint ||
      joint.isMissing ||
      joint.confidence < CAPTURE_QUALITY_CONSTANTS.MIN_JOINT_CONFIDENCE
    ) {
      missingRequiredJoints.push(jointName);
    } else {
      reqVisibleXs.push(joint.x);
      reqVisibleYs.push(joint.y);
    }
  }

  // Collect all visible joints across the frame for spatial framing checks
  const allVisibleYs: number[] = [];
  const allVisibleXs: number[] = [];
  Object.values(frame.joints).forEach(joint => {
    if (joint && !joint.isMissing) {
      allVisibleXs.push(joint.x);
      allVisibleYs.push(joint.y);
    }
  });

  const requiredJointsVisible = missingRequiredJoints.length === 0;

  // Evaluate framing & distance from visible landmarks
  let distancePassed = false;
  let framingPassed = false;
  let isTooClose = false;
  let isOffCenter = false;

  if (allVisibleYs.length >= 2) {
    const minY = Math.min(...allVisibleYs);
    const maxY = Math.max(...allVisibleYs);
    const minX = Math.min(...allVisibleXs);
    const maxX = Math.max(...allVisibleXs);
    const spanY = maxY - minY;
    const avgX = allVisibleXs.reduce((a, b) => a + b, 0) / allVisibleXs.length;

    // Too close if body spans more than 94% of frame height or feet cut off at edges
    isTooClose =
      spanY > 0.94 ||
      (maxY > 0.98 &&
        missingRequiredJoints.some(
          j => j.includes('ankle') || j.includes('knee'),
        ));
    // Off-center if average X is too close to left or right margin
    isOffCenter = avgX < 0.16 || avgX > 0.84;

    // Reject if any required joint is cut off at the edge of the viewport
    const isRequiredCutOff =
      reqVisibleYs.some(y => y < 0.04 || y > 0.96) ||
      reqVisibleXs.some(x => x < 0.04 || x > 0.96);

    const notCropped = minX > 0.01 && maxX < 0.99 && minY > 0.01 && maxY < 0.99 && !isRequiredCutOff;
    distancePassed = !isTooClose && spanY >= 0.15;
    framingPassed = notCropped && !isOffCenter && requiredJointsVisible;
  }

  const anklesVisible =
    Boolean(frame.joints['left_ankle'] && !frame.joints['left_ankle'].isMissing &&
            frame.joints['right_ankle'] && !frame.joints['right_ankle'].isMissing);

  const legsRequired = exercise.required_joints.some(
    j => j.includes('ankle') || j.includes('knee'),
  );

  const legVisibilitySatisfied = !legsRequired || anklesVisible;

  const prolongedGapDetected =
    metrics.consecutiveMissingRequiredFrames >
    CAPTURE_QUALITY_CONSTANTS.MAX_SHORT_GAP_FRAMES;

  const isReady =
    lightingPassed &&
    distancePassed &&
    framingPassed &&
    requiredJointsVisible &&
    legVisibilitySatisfied &&
    !prolongedGapDetected &&
    (!multiplePeopleDetected || metrics.patientSelected);

  // Dynamic context-aware clinical guidance cues
  let guidanceMessageEn = anklesVisible
    ? 'Full body visible — Ready to begin.'
    : 'Upper body visible — Ready to begin.';
  let guidanceMessageUr = anklesVisible
    ? 'پورا جسم واضح ہے — ورزش شروع کرنے کے لیے تیار۔'
    : 'اوپری جسم واضح ہے — ورزش شروع کرنے کے لیے تیار۔';

  if (!lightingPassed) {
    guidanceMessageEn =
      'Lighting is low or uneven. Please improve room lighting or avoid strong backlighting.';
    guidanceMessageUr =
      'روشنی کم یا غیر مساوی ہے۔ براہ کرم کمرے کی روشنی بہتر کریں یا کیمرے کا رخ بدلیں۔';
  } else if (isTooClose) {
    guidanceMessageEn = 'Move farther away so your full body is in frame.';
    guidanceMessageUr = 'تھوڑا پیچھے ہٹیں تاکہ آپ کا پورا جسم کیمرے میں آئے۔';
  } else if (isOffCenter) {
    guidanceMessageEn = 'Move into the centre of the camera frame.';
    guidanceMessageUr = 'کیمرے کے فریم کے درمیان میں آئیں۔';
  } else if (legsRequired && !anklesVisible) {
    guidanceMessageEn = 'Your feet are outside the frame — step back so your feet and legs are visible.';
    guidanceMessageUr = 'آپ کے پاؤں فریم سے باہر ہیں — پیچھے ہٹیں تاکہ پاؤں اور ٹانگیں واضح نظر آئیں۔';
  } else if (
    missingRequiredJoints.some(j => j.includes('ankle'))
  ) {
    guidanceMessageEn = 'Your feet are outside the frame — step back so your feet are visible.';
    guidanceMessageUr = 'آپ کے پاؤں فریم سے باہر ہیں — تھوڑا پیچھے ہٹیں تاکہ پاؤں نظر آئیں۔';
  } else if (
    missingRequiredJoints.some(j => j.startsWith('left_')) &&
    !missingRequiredJoints.some(j => j.startsWith('right_'))
  ) {
    guidanceMessageEn = 'Show your left leg to complete body framing.';
    guidanceMessageUr = 'اپنا بایاں پاؤں اور ٹانگ فریم میں دکھائیں۔';
  } else if (
    missingRequiredJoints.some(j => j.startsWith('right_')) &&
    !missingRequiredJoints.some(j => j.startsWith('left_'))
  ) {
    guidanceMessageEn = 'Show your right leg to complete body framing.';
    guidanceMessageUr = 'اپنا دایاں پاؤں اور ٹانگ فریم میں دکھائیں۔';
  } else if (!requiredJointsVisible || prolongedGapDetected) {
    const formatted = missingRequiredJoints
      .map(j => j.replace(/_/g, ' '))
      .slice(0, 3)
      .join(', ');
    guidanceMessageEn = `Required joints not visible: ${formatted}. Step back into full view.`;
    guidanceMessageUr = `مطلوبہ جوڑ واضح نہیں ہیں (${formatted})۔ براہ کرم پورا جسم فریم میں رکھیں۔`;
  } else if (!distancePassed || !framingPassed) {
    guidanceMessageEn =
      'Adjust your position so your movement stays inside the framing guide.';
    guidanceMessageUr =
      'اپنی پوزیشن درست کریں تاکہ آپ کی حرکت فریم کے اندر رہے۔';
  } else if (multiplePeopleDetected && metrics.patientSelected) {
    guidanceMessageEn = 'Patient selected — tracking locked. Ready to begin.';
    guidanceMessageUr = 'مریض منتخب — ٹریکنگ لاک۔ شروع کرنے کے لیے تیار۔';
  }

  return {
    isReady,
    framingPassed,
    distancePassed,
    lightingPassed,
    requiredJointsVisible,
    missingRequiredJoints,
    multiplePeopleDetected,
    patientSelected: metrics.patientSelected,
    selectedPersonId: metrics.selectedPersonId,
    trackingLost: !requiredJointsVisible && prolongedGapDetected,
    prolongedGapDetected,
    guidanceMessageEn,
    guidanceMessageUr,
  };
}
