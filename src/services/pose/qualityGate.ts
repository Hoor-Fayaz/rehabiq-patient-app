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

  // Check required joints for the selected exercise.
  // For side/oblique lower-limb exercises (Squat #7, Forward Lunge #9), allow single-side
  // leg visibility when in side view where the far leg is naturally occluded behind the near leg.
  const isSideObliqueLowerLimb =
    exercise.exercise_id === 7 || exercise.exercise_id === 9;
  const missingRequiredJoints: Joint17Name[] = [];
  const reqVisibleYs: number[] = [];
  const reqVisibleXs: number[] = [];

  const isJointReliable = (jointName: Joint17Name): boolean => {
    const joint = frame.joints[jointName];
    return Boolean(
      joint &&
        !joint.isMissing &&
        joint.confidence >= CAPTURE_QUALITY_CONSTANTS.MIN_JOINT_CONFIDENCE,
    );
  };

  if (isSideObliqueLowerLimb) {
    const leftLegOk =
      isJointReliable('left_hip') &&
      isJointReliable('left_knee') &&
      isJointReliable('left_ankle');
    const rightLegOk =
      isJointReliable('right_hip') &&
      isJointReliable('right_knee') &&
      isJointReliable('right_ankle');
    const hasEitherLeg = leftLegOk || rightLegOk;

    for (const jointName of exercise.required_joints) {
      const joint = frame.joints[jointName];
      const isLegJoint =
        jointName.includes('_hip') ||
        jointName.includes('_knee') ||
        jointName.includes('_ankle');
      const isShoulderJoint = jointName.includes('_shoulder');
      const hasEitherShoulder =
        isJointReliable('left_shoulder') || isJointReliable('right_shoulder');

      if (isJointReliable(jointName)) {
        reqVisibleXs.push(joint.x);
        reqVisibleYs.push(joint.y);
      } else if (isLegJoint && hasEitherLeg) {
        // Far-side leg occluded in side view while near leg is fully visible
        continue;
      } else if (isShoulderJoint && hasEitherShoulder) {
        // Far-side shoulder occluded in side view while near shoulder is visible
        continue;
      } else {
        missingRequiredJoints.push(jointName);
      }
    }
  } else {
    for (const jointName of exercise.required_joints) {
      const joint = frame.joints[jointName];
      if (!isJointReliable(jointName)) {
        missingRequiredJoints.push(jointName);
      } else {
        reqVisibleXs.push(joint.x);
        reqVisibleYs.push(joint.y);
      }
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

  // Evaluate posture-aware framing & distance from visible landmarks.
  // Hip Flexion (5) and Lumbar Flexion (10) may be performed supine (horizontal on a mat),
  // whereas standing exercises retain vertical bounding-box checks.
  const supportsSupinePosture =
    exercise.exercise_id === 5 || exercise.exercise_id === 10;

  let distancePassed = false;
  let framingPassed = false;
  let isTooClose = false;
  let isOffCenter = false;
  let isSupineHorizontal = false;

  if (allVisibleYs.length >= 2) {
    const minY = Math.min(...allVisibleYs);
    const maxY = Math.max(...allVisibleYs);
    const minX = Math.min(...allVisibleXs);
    const maxX = Math.max(...allVisibleXs);
    const spanY = maxY - minY;
    const spanX = maxX - minX;
    const avgX = allVisibleXs.reduce((a, b) => a + b, 0) / allVisibleXs.length;
    const avgY = allVisibleYs.reduce((a, b) => a + b, 0) / allVisibleYs.length;

    // Detect horizontal supine trunk alignment when exercise supports supine execution
    if (supportsSupinePosture) {
      const ls = frame.joints.left_shoulder;
      const rs = frame.joints.right_shoulder;
      const lh = frame.joints.left_hip;
      const rh = frame.joints.right_hip;
      const hasLeftTrunk = ls && !ls.isMissing && lh && !lh.isMissing;
      const hasRightTrunk = rs && !rs.isMissing && rh && !rh.isMissing;
      let trunkHorizontal = false;
      if (hasLeftTrunk || hasRightTrunk) {
        const shX =
          hasLeftTrunk && hasRightTrunk
            ? (ls.x + rs.x) / 2
            : hasLeftTrunk
              ? ls.x
              : rs.x;
        const shY =
          hasLeftTrunk && hasRightTrunk
            ? (ls.y + rs.y) / 2
            : hasLeftTrunk
              ? ls.y
              : rs.y;
        const hipX =
          hasLeftTrunk && hasRightTrunk
            ? (lh.x + rh.x) / 2
            : hasLeftTrunk
              ? lh.x
              : rh.x;
        const hipY =
          hasLeftTrunk && hasRightTrunk
            ? (lh.y + rh.y) / 2
            : hasLeftTrunk
              ? lh.y
              : rh.y;
        trunkHorizontal = Math.abs(shX - hipX) > Math.abs(shY - hipY);
      }
      isSupineHorizontal = trunkHorizontal || spanX > spanY * 1.15;
    }

    // Reject if any required joint is cut off at the edge of the viewport
    // (Allow y up to 0.992 for full-body standing exercises where feet naturally rest near the floor margin.)
    const isRehab246Standing =
      exercise.exercise_id === 6 ||
      exercise.exercise_id === 7 ||
      exercise.exercise_id === 9;
    const edgeMin = isRehab246Standing ? 0.01 : 0.02;
    const edgeMax = isRehab246Standing ? 0.992 : 0.98;
    const isRequiredCutOff =
      reqVisibleYs.some(y => y < edgeMin || y > edgeMax) ||
      reqVisibleXs.some(x => x < edgeMin || x > edgeMax);

    const notCropped = !isRequiredCutOff;

    if (isSupineHorizontal) {
      // Supine posture: body lies horizontally, so validate horizontal span and vertical centering
      isTooClose = spanX > 0.94 || spanY > 0.94;
      isOffCenter = avgX < 0.12 || avgX > 0.88 || avgY < 0.12 || avgY > 0.88;
      distancePassed = !isTooClose && spanX >= 0.25;
      framingPassed = notCropped && !isOffCenter && requiredJointsVisible;
    } else {
      // Standing posture: retain original vertical bounding-box checks with room-edge tolerance for REHAB24-6
      isTooClose =
        spanY > (isRehab246Standing ? 0.96 : 0.94) ||
        (maxY > edgeMax &&
          missingRequiredJoints.some(
            j => j.includes('ankle') || j.includes('knee'),
          ));
      isOffCenter = isRehab246Standing
        ? avgX < 0.10 || avgX > 0.90
        : avgX < 0.16 || avgX > 0.84;
      distancePassed = !isTooClose && spanY >= 0.15;
      framingPassed = notCropped && !isOffCenter && requiredJointsVisible;
    }
  }

  const leftAnkleVisible = Boolean(
    frame.joints['left_ankle'] && !frame.joints['left_ankle'].isMissing,
  );
  const rightAnkleVisible = Boolean(
    frame.joints['right_ankle'] && !frame.joints['right_ankle'].isMissing,
  );
  // Side-view / side-oblique / supine exercises may occlude the far-side ankle behind the near leg;
  // frontal bilateral lower-limb exercises continue requiring both ankles.
  const anklesVisible =
    isSupineHorizontal ||
    exercise.capture_view === 'Side' ||
    exercise.capture_view === 'Side or front-oblique'
      ? leftAnkleVisible || rightAnkleVisible
      : leftAnkleVisible && rightAnkleVisible;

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
