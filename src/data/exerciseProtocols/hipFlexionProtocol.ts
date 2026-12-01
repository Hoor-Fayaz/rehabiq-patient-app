import { ExerciseProtocol } from './types';

/**
 * Hip Flexion Protocol (App Exercise ID: 5, MobiPhysio ONNX ID: 0).
 *
 * Textual preparation/movement instructions are preserved from existing project files
 * (`src/constants/exercises.ts` and `src/constants/exerciseCoaching.ts`).
 * All clinical thresholds and error-detection rules remain `approval_status: 'pending'`
 * with `approved_threshold: null` until explicitly reviewed and approved by a physiotherapist.
 */
export const hipFlexionProtocol: ExerciseProtocol = {
  protocol_id: 'proto-mobiphysio-hip-flexion',
  exercise_id: 5,
  onnx_exercise_id: 0,
  exercise_key: 'Hip_Flexion',
  exercise_name_en: 'Hip Flexion',
  exercise_name_ur: 'کولہے کو آگے موڑنا (ہپ فلیکشن)',
  therapist_approved_purpose_en: null,
  therapist_approved_purpose_ur: null,
  starting_position_en:
    'Stand sideways to the camera holding a stable surface for balance if needed.',
  starting_position_ur:
    'کیمرے کے سائیڈ رخ کھڑے ہوں، توازن کے لیے اگر ضرورت ہو تو سہارا لیں۔',
  preparation_instructions_en: [
    'Side view; include trunk, hip, knee and foot.',
    'Keep your chest tall, shoulders back, and standing leg stable.',
  ],
  preparation_instructions_ur: [
    'سائیڈ کا منظر؛ دھڑ، کولہا، گھٹنا اور پاؤں فریم میں واضح رکھیں۔',
    'سینہ سیدھا رکھیں، کندھے پیچھے اور جس ٹانگ پر کھڑے ہیں اسے مضبوط رکھیں۔',
  ],
  movement_instructions_en: [
    'Stand in side view and lift your knee forward toward your chest with a steady trunk.',
    'Lower your foot gently back to the floor.',
  ],
  movement_instructions_ur: [
    'کیمرے کے سائیڈ رخ کھڑے ہوں اور دھڑ سیدھا رکھتے ہوئے گھٹنے کو آگے اٹھائیں۔',
    'پاؤں کو آہستہ سے واپس فرش پر رکھیں۔',
  ],
  movement_phases: [
    {
      phase_id: 'READY',
      label_en: 'Starting Position',
      label_ur: 'ابتدائی پوزیشن',
      cue_en: 'Stand upright in side view.',
      cue_ur: 'سائیڈ رخ سیدھے کھڑے ہوں۔',
    },
    {
      phase_id: 'RAISING',
      label_en: 'Lifting Knee',
      label_ur: 'گھٹنا اوپر اٹھانا',
      cue_en: 'Lift your knee forward and upward toward your chest.',
      cue_ur: 'گھٹنے کو آگے اور اوپر کی طرف اٹھائیں۔',
    },
    {
      phase_id: 'HOLD',
      label_en: 'Peak Hold',
      label_ur: 'اونچائی پر توقف',
      cue_en: 'Hold your knee at peak height with steady balance.',
      cue_ur: 'توازن کے ساتھ گھٹنے کو اس اونچائی پر روکیں۔',
    },
    {
      phase_id: 'LOWERING',
      label_en: 'Lowering Foot',
      label_ur: 'پاؤں نیچے لانا',
      cue_en: 'Lower your foot gently back to the floor.',
      cue_ur: 'پاؤں کو آہستہ سے واپس فرش پر رکھیں۔',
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
  required_tracking_joints: [
    'left_shoulder',
    'left_hip',
    'left_knee',
    'left_ankle',
  ],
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
      code: 'HIP_FLEX_TRUNK_COMPENSATION',
      description_en: 'Leaning trunk backward or hunching forward while lifting the knee.',
      description_ur: 'گھٹنا اٹھاتے ہوئے دھڑ کو آگے یا پیچھے جھکانا۔',
    },
    {
      code: 'HIP_FLEX_INSUFFICIENT_RANGE',
      description_en: 'Knee lift falls short of therapist-prescribed hip flexion range.',
      description_ur: 'گھٹنے کا اٹھاؤ فزیو تھراپسٹ کی تجویز کردہ حد سے کم رہنا۔',
    },
    {
      code: 'HIP_FLEX_EXCESSIVE_SPEED',
      description_en: 'Dropping the foot quickly instead of controlled descent.',
      description_ur: 'پاؤں کو قابو کے بغیر تیزی سے نیچے گرانا۔',
    },
  ],
  error_detection_rules: [
    {
      rule_id: 'HF_TRUNK_INCLINATION',
      exercise_id: 5,
      onnx_exercise_id: 0,
      name: 'Excessive Trunk Compensation',
      condition_description:
        'Trunk sagittal inclination exceeds physiotherapist-approved maximum angle.',
      required_measurement: 'trunk_inclination_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep your upper body tall. Avoid leaning backward as your knee rises.',
      correction_ur:
        'دھڑ کو سیدھا رکھیں، گھٹنا اٹھاتے ہوئے پیچھے کی طرف نہ جھکیں۔',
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
        'Maximum permitted trunk inclination angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'HF_INSUFFICIENT_ROM',
      exercise_id: 5,
      onnx_exercise_id: 0,
      name: 'Insufficient Hip Flexion Range',
      condition_description:
        'Measured hip flexion excursion during peak phase is below physiotherapist-approved minimum.',
      required_measurement: 'hip_flexion_angle_deg',
      operator: 'lt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Try lifting your knee a little closer to hip level if pain-free.',
      correction_ur:
        'اگر درد نہ ہو تو گھٹنے کو تھوڑا سا اور اوپر کولہے کی سیدھ تک لائیں۔',
      cooldown_ms: 5000,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_hip', 'left_knee', 'right_hip', 'right_knee'],
      affected_bones: [
        ['left_hip', 'left_knee'],
        ['right_hip', 'right_knee'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Minimum hip flexion range threshold (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'HF_FAST_PACE',
      exercise_id: 5,
      onnx_exercise_id: 0,
      name: 'Excessive Movement Speed',
      condition_description:
        'Hip angular velocity exceeds physiotherapist-approved maximum speed.',
      required_measurement: 'angular_velocity_deg_per_sec',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg/s',
      severity: null,
      correction_en: 'Control the descent. Place your foot down softly.',
      correction_ur: 'نیچے آتے وقت پاؤں کو نرمی اور قابو کے ساتھ فرش پر رکھیں۔',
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
        'Maximum safe angular velocity (deg/s)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
  ],
  breathing_instructions_en: null,
  breathing_instructions_ur: null,
  safety_precautions_en: [
    'Lift your knee only to hip height or as comfortable for your hip joint.',
    'Hold a stable surface for balance if needed.',
  ],
  safety_precautions_ur: [
    'گھٹنے کو صرف کولہے کی اونچائی تک اٹھائیں جہاں تک آرام دہ ہو۔',
    'توازن کے لیے اگر ضرورت ہو تو مضبوط سہارا لیں۔',
  ],
  stop_conditions: [
    {
      code: 'STOP_PAIN_DISCOMFORT',
      description_en:
        'Stop or pause if sharp pain or discomfort increases and follow your physiotherapist guidance.',
      description_ur:
        'اگر تیز درد یا تکلیف بڑھے تو ورزش روک دیں اور اپنے فزیو تھراپسٹ کی ہدایت پر عمل کریں۔',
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
    'Approved thresholds and severities for HF_TRUNK_INCLINATION, HF_INSUFFICIENT_ROM, HF_FAST_PACE',
    'Approved breathing instructions and easier variation (if applicable)',
    'Formal physiotherapist sign-off and approval timestamp',
  ],
};
