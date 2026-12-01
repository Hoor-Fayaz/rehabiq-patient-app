import { ExerciseProtocol } from './types';

/**
 * Lumbar Flexion Protocol (App Exercise ID: 10, MobiPhysio ONNX ID: 1).
 */
export const lumbarFlexionProtocol: ExerciseProtocol = {
  protocol_id: 'proto-mobiphysio-lumbar-flexion',
  exercise_id: 10,
  onnx_exercise_id: 1,
  exercise_key: 'Lumbar_Flexion',
  exercise_name_en: 'Lumbar Flexion',
  exercise_name_ur: 'کمر کا آگے جھکاؤ (لمبر فلیکشن)',
  therapist_approved_purpose_en: null,
  therapist_approved_purpose_ur: null,
  starting_position_en:
    'Stand sideways to the camera with feet hip-width apart and knees soft.',
  starting_position_ur:
    'کیمرے کے سائیڈ رخ کھڑے ہوں، پاؤں میں مناسب فاصلہ رکھیں اور گھٹنے معمولی نرم رکھیں۔',
  preparation_instructions_en: [
    'Side view; include shoulders, hips and pelvis.',
    'Relax your arms and keep your neck comfortably aligned.',
  ],
  preparation_instructions_ur: [
    'سائیڈ کا منظر؛ کندھے، کولہے اور کمر واضح رکھیں۔',
    'بازوؤں کو ڈھیلا رکھیں اور گردن کو سیدھا رکھیں۔',
  ],
  movement_instructions_en: [
    'Stand in side view and gently bend your trunk forward within a pain-free range.',
    'Slowly uncurl your back and stand upright.',
  ],
  movement_instructions_ur: [
    'سائیڈ رخ کھڑے ہو کر بغیر درد کی حد میں کمر کو آہستہ آگے جھکائیں۔',
    'آہستہ آہستہ کمر کو سیدھا کرتے ہوئے دوبارہ کھڑے ہو جائیں۔',
  ],
  movement_phases: [
    {
      phase_id: 'READY',
      label_en: 'Upright Start',
      label_ur: 'سیدھا کھڑا ہونا',
      cue_en: 'Stand upright in side view with soft knees.',
      cue_ur: 'سائیڈ رخ سیدھے کھڑے ہوں اور گھٹنے ہلکے نرم رکھیں۔',
    },
    {
      phase_id: 'FLEXING',
      label_en: 'Bending Forward',
      label_ur: 'آگے جھکنا',
      cue_en: 'Gently round your spine forward within a pain-free range.',
      cue_ur: 'کمر کو آہستہ سے بغیر درد کی حد میں آگے جھکائیں۔',
    },
    {
      phase_id: 'HOLD',
      label_en: 'Gentle Hold',
      label_ur: 'ہلکا توقف',
      cue_en: 'Pause at your comfortable forward bend.',
      cue_ur: 'جہاں تک آسانی سے جھک سکیں، وہاں ایک لمحہ رکیں۔',
    },
    {
      phase_id: 'RETURNING',
      label_en: 'Uncurling Upright',
      label_ur: 'واپس سیدھا ہونا',
      cue_en: 'Slowly uncurl your back and stand upright.',
      cue_ur: 'آہستہ آہستہ کمر کو سیدھا کرتے ہوئے دوبارہ کھڑے ہو جائیں۔',
    },
  ],
  relevant_joints: [
    'left_shoulder',
    'right_shoulder',
    'left_hip',
    'right_hip',
    'left_knee',
    'right_knee',
    'left_ankle',
    'right_ankle',
  ],
  required_tracking_joints: ['left_shoulder', 'left_hip', 'left_knee'],
  approved_movement_parameters: {
    target_range_deg: null,
    min_valid_rep_range_deg: null,
    rest_angle_deg: null,
    max_safe_speed_deg_per_sec: null,
    min_landmark_confidence: null,
    requires_therapist_approval: true,
    approval_status: 'pending',
  },
  common_compensatory_movements: [
    {
      code: 'LUMBAR_EXCESSIVE_KNEE_BEND',
      description_en: 'Bending the knees excessively instead of controlled trunk flexion.',
      description_ur: 'کمر کے بجائے گھٹنوں کو ضرورت سے زیادہ موڑنا۔',
    },
    {
      code: 'LUMBAR_FAST_PACE',
      description_en: 'Bending forward or rising too quickly without spinal control.',
      description_ur: 'بہت تیزی سے جھکنا یا اوپر اٹھنا۔',
    },
    {
      code: 'LUMBAR_EXCESSIVE_FLEXION',
      description_en: 'Bending beyond the therapist-prescribed safe flexion angle.',
      description_ur: 'تجویز کردہ محفوظ حد سے زیادہ آگے جھکنا۔',
    },
  ],
  error_detection_rules: [
    {
      rule_id: 'LF_EXCESSIVE_RANGE',
      exercise_id: 10,
      onnx_exercise_id: 1,
      name: 'Excessive Lumbar Flexion Depth',
      condition_description:
        'Forward trunk flexion exceeds therapist-approved safe limit.',
      required_measurement: 'lumbar_flexion_angle_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Bend forward only within your comfortable, pain-free prescribed range.',
      correction_ur:
        'کمر کو صرف اپنی آرام دہ اور تجویز کردہ محفوظ حد تک آگے جھکائیں۔',
      cooldown_ms: 4500,
      requires_session_pause: false,
      requires_therapist_review: true,
      affected_joints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'],
      affected_bones: [
        ['left_shoulder', 'left_hip'],
        ['right_shoulder', 'right_hip'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum safe lumbar flexion angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'LF_KNEE_COMPENSATION',
      exercise_id: 10,
      onnx_exercise_id: 1,
      name: 'Excessive Knee Bending Compensation',
      condition_description:
        'Knee angle drops below physiotherapist-approved soft-knee limit.',
      required_measurement: 'knee_flexion_angle_deg',
      operator: 'lt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep only a soft micro-bend in your knees rather than squatting down.',
      correction_ur:
        'گھٹنوں میں صرف ہلکی سی لچک رکھیں، زیادہ نہ موڑیں۔',
      cooldown_ms: 5000,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_hip', 'left_knee', 'left_ankle'],
      affected_bones: [
        ['left_hip', 'left_knee'],
        ['left_knee', 'left_ankle'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Minimum permitted knee angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'LF_FAST_PACE',
      exercise_id: 10,
      onnx_exercise_id: 1,
      name: 'Excessive Spinal Movement Speed',
      condition_description:
        'Trunk flexion angular speed exceeds physiotherapist-approved gentle pace limit.',
      required_measurement: 'angular_velocity_deg_per_sec',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg/s',
      severity: null,
      correction_en:
        'Move slowly and smoothly. Back muscles respond best to gentle pacing.',
      correction_ur:
        'حرکت نہایت دھیمی رکھیں۔ کمر کے پٹھے آہستہ حرکت سے زیادہ محفوظ رہتے ہیں۔',
      cooldown_ms: 5000,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_shoulder', 'left_hip'],
      affected_bones: [['left_shoulder', 'left_hip']],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum safe trunk flexion angular speed (deg/s)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
  ],
  breathing_instructions_en: null,
  breathing_instructions_ur: null,
  safety_precautions_en: [
    'Bend forward only within a gentle, strictly pain-free range.',
    'Never force through sharp back pain.',
  ],
  safety_precautions_ur: [
    'کمر کو صرف اتنی حد تک آگے جھکائیں جس میں درد بالکل نہ ہو۔',
    'کمر میں تیز درد ہو تو زبردستی مت کریں۔',
  ],
  stop_conditions: [
    {
      code: 'STOP_SHARP_BACK_PAIN',
      description_en:
        'Stop immediately if sharp back pain or radiating discomfort occurs and consult your physiotherapist.',
      description_ur:
        'کمر میں تیز درد یا تکلیف ہو تو فوراً رک جائیں اور اپنے فزیو تھراپسٹ سے رجوع کریں۔',
      requires_therapist_approval: true,
      approval_status: 'pending',
    },
  ],
  easier_variation_en: null,
  easier_variation_ur: null,
  protocol_version: '1.0.0-draft',
  requires_therapist_approval: true,
  approval_status: 'pending',
  approving_therapist_id: null,
  approving_therapist_name: null,
  approved_at: null,
  source_attribution:
    'Draft structured from existing RehabIQ project definitions (src/constants/exercises.ts & src/constants/exerciseCoaching.ts); pending formal physiotherapist approval.',
  pending_approval_items: [
    'Therapist-approved clinical purpose statement (EN/UR)',
    'Approved target ROM, minimum valid rep range, rest angle, and max safe speed',
    'Approved thresholds and severities for LF_EXCESSIVE_RANGE, LF_KNEE_COMPENSATION, LF_FAST_PACE',
    'Approved breathing instructions and easier variation (if applicable)',
    'Formal physiotherapist sign-off and approval timestamp',
  ],
};
