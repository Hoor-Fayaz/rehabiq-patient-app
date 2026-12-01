import { ExerciseProtocol } from './types';

/**
 * Shoulder Circumduction Protocol (App Exercise ID: 3, MobiPhysio ONNX ID: 3).
 */
export const shoulderCircumductionProtocol: ExerciseProtocol = {
  protocol_id: 'proto-mobiphysio-shoulder-circumduction',
  exercise_id: 3,
  onnx_exercise_id: 3,
  exercise_key: 'Shoulder_Circumduction',
  exercise_name_en: 'Shoulder Circumduction',
  exercise_name_ur: 'کندھے کی گول حرکت (شولڈر سرکمڈکشن)',
  therapist_approved_purpose_en: null,
  therapist_approved_purpose_ur: null,
  starting_position_en:
    'Stand tall with feet shoulder-width apart, arms hanging freely.',
  starting_position_ur:
    'دونوں پاؤں کندھوں کے برابر رکھ کر سیدھے کھڑے ہوں، بازو آزاد چھوڑیں۔',
  preparation_instructions_en: [
    'Frontal; frame head to waist with both arms unobstructed.',
    'Maintain a neutral spine and relaxed shoulders.',
  ],
  preparation_instructions_ur: [
    'سامنے کا منظر؛ سر سے کمر تک جسم اور دونوں بازو بغیر کسی رکاوٹ کے فریم میں رکھیں۔',
    'کمر کو سیدھا اور کندھوں کو ڈھیلا رکھیں۔',
  ],
  movement_instructions_en: [
    'Perform controlled circular shoulder motions keeping both arms unobstructed.',
    'Keep the circular motion smooth and unhurried.',
  ],
  movement_instructions_ur: [
    'دونوں بازو واضح رکھتے ہوئے کندھے کو آہستہ اور متوازن گول دائرے میں گھمائیں۔',
    'حرکت کو ہموار اور پرسکون رکھیں۔',
  ],
  movement_phases: [
    {
      phase_id: 'READY',
      label_en: 'Neutral Start',
      label_ur: 'ابتدائی پوزیشن',
      cue_en: 'Stand tall with relaxed shoulders.',
      cue_ur: 'سیدھے کھڑے ہوں اور کندھوں کو ڈھیلا رکھیں۔',
    },
    {
      phase_id: 'CIRCLING',
      label_en: 'Circular Motion',
      label_ur: 'گول حرکت',
      cue_en: 'Continue smooth circular motions with steady control.',
      cue_ur: 'توازن برقرار رکھتے ہوئے ہموار گول دائرے بنائیں۔',
    },
  ],
  relevant_joints: [
    'nose',
    'left_shoulder',
    'right_shoulder',
    'left_elbow',
    'right_elbow',
    'left_wrist',
    'right_wrist',
    'left_hip',
    'right_hip',
  ],
  required_tracking_joints: [
    'nose',
    'left_shoulder',
    'right_shoulder',
    'left_elbow',
    'right_elbow',
    'left_wrist',
    'right_wrist',
    'left_hip',
    'right_hip',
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
      code: 'SC_TRUNK_SWAY',
      description_en: 'Swaying the torso instead of isolating circular shoulder movement.',
      description_ur: 'کندھے کے بجائے پورے دھڑ کو گھمانا یا جھکانا۔',
    },
    {
      code: 'SC_SHOULDER_SHRUG',
      description_en: 'Shrugging the shoulder upward toward the ear while circling.',
      description_ur: 'گھماتے وقت کندھے کو کان کے قریب اٹھانا۔',
    },
    {
      code: 'SC_JERKY_FAST_CIRCLE',
      description_en: 'Circling too rapidly or with jerky path deviations.',
      description_ur: 'دائرے کو بہت تیزی یا جھٹکے کے ساتھ گھمانا۔',
    },
  ],
  error_detection_rules: [
    {
      rule_id: 'SC_TRUNK_SWAY',
      exercise_id: 3,
      onnx_exercise_id: 3,
      name: 'Excessive Trunk Sway',
      condition_description:
        'Trunk inclination during circumduction exceeds physiotherapist-approved maximum.',
      required_measurement: 'trunk_inclination_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep your trunk centered. Let your shoulder do the rotating, not your torso.',
      correction_ur:
        'دھڑ کو درمیان میں سیدھا رکھیں، صرف کندھے کو گھمائیں جسم کو نہیں۔',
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
        'Maximum permitted trunk sway angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'SC_SHOULDER_HIKING',
      exercise_id: 3,
      onnx_exercise_id: 3,
      name: 'Shoulder Shrugging During Circumduction',
      condition_description:
        'Shoulder tilt exceeds physiotherapist-approved shrug limit.',
      required_measurement: 'shoulder_hiking_tilt_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en: 'Do not shrug your shoulder toward your ear while circling.',
      correction_ur: 'گھماتے وقت کندھے کو کان کے قریب مت لائیں۔',
      cooldown_ms: 4500,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_shoulder', 'right_shoulder'],
      affected_bones: [['left_shoulder', 'right_shoulder']],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum permitted shoulder tilt angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'SC_FAST_PACE',
      exercise_id: 3,
      onnx_exercise_id: 3,
      name: 'Excessive Circular Speed',
      condition_description:
        'Angular speed of shoulder circumduction exceeds physiotherapist-approved safe limit.',
      required_measurement: 'angular_velocity_deg_per_sec',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg/s',
      severity: null,
      correction_en:
        'Slow down the circle. Deliberate motions are far safer for the joint.',
      correction_ur:
        'دائرے کی رفتار دھیمی کریں۔ آہستہ حرکت جوڑ کے لیے زیادہ محفوظ ہے۔',
      cooldown_ms: 5000,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_shoulder', 'left_elbow', 'left_wrist'],
      affected_bones: [
        ['left_shoulder', 'left_elbow'],
        ['left_elbow', 'left_wrist'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum safe circumduction angular velocity (deg/s)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
  ],
  breathing_instructions_en: null,
  breathing_instructions_ur: null,
  safety_precautions_en: [
    'Make small, pain-free circular motions. Never force past joint pinching.',
  ],
  safety_precautions_ur: [
    'چھوٹے اور آرام دہ دائرے بنائیں، جوڑ میں چبھن کی صورت میں زبردستی نہ کریں۔',
  ],
  stop_conditions: [
    {
      code: 'STOP_JOINT_PINCHING',
      description_en:
        'Stop immediately if shoulder pinching or sharp pain occurs and follow your physiotherapist guidance.',
      description_ur:
        'جوڑ میں چبھن یا تیز درد کی صورت میں فوراً رک جائیں اور فزیو تھراپسٹ کی ہدایت پر عمل کریں۔',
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
    'Approved target circle range, minimum valid rep threshold, and max safe speed',
    'Approved thresholds and severities for SC_TRUNK_SWAY, SC_SHOULDER_HIKING, SC_FAST_PACE',
    'Approved breathing instructions and easier variation (if applicable)',
    'Formal physiotherapist sign-off and approval timestamp',
  ],
};
