import { REHAB246_EXERCISES_BY_KEY } from '../../services/ai/rehab246ModelConfig';
import { ExerciseProtocol } from './types';

/**
 * Leg Abduction Protocol — REHAB24-6 Original Paper Ex4 (App Exercise ID: 6).
 *
 * Original Paper Annotation (Černek, Sedmidubský, & Budíková, SISAP 2024):
 * - Code: Ex4 ("Leg abduction")
 * - Definition: "Sideway raising of the straightened leg."
 * - Unilateral leg freedom: participant may raise either left or right leg.
 * - Multi-view camera annotations: Camera 17 (Horizontal, wide FoV) & Camera 18 (Vertical, narrow FoV) at 30 FPS.
 * - Monitored kinematics: leg elevation angle, lifting knee extension angle, trunk lateral inclination,
 *   pelvic horizontal tilt, inter-leg abduction angle.
 * - Clinical governance invariant: all thresholds and severities remain `null` / `pending` until
 *   explicitly reviewed and approved by a licensed physiotherapist.
 */
export const legAbductionProtocol: ExerciseProtocol = {
  protocol_id: 'proto-rehab246-ex4-leg-abduction',
  exercise_id: 6,
  onnx_exercise_id: null,
  dataset_source: 'REHAB24-6',
  rehab246_paper_code: 'Ex4',
  paper_annotation: REHAB246_EXERCISES_BY_KEY.Leg_Abduction.paperAnnotation,
  exercise_key: 'Leg_Abduction',
  exercise_name_en: 'Leg Abduction',
  exercise_name_ur: 'کھڑے ہو کر ٹانگ سائیڈ میں اٹھائیں (لیگ ایبڈکشن)',
  therapist_approved_purpose_en: null,
  therapist_approved_purpose_ur: null,
  starting_position_en:
    'Stand upright facing the camera with feet hip-width apart, knees straight, and pelvis level (REHAB24-6 Ex4).',
  starting_position_ur:
    'کیمرے کے سامنے سیدھے کھڑے ہوں، پاؤں میں مناسب فاصلہ رکھیں، گھٹنے سیدھے اور کولہے برابر رکھیں۔',
  preparation_instructions_en: [
    'Frontal or half-profile view; include pelvis and both legs/feet in full frame.',
    'Keep your spine upright, supporting leg firm, and lifting knee completely straight.',
  ],
  preparation_instructions_ur: [
    'سامنے یا ہلکا ترچھا منظر؛ کولہے اور دونوں ٹانگیں/پاؤں مکمل فریم میں رکھیں۔',
    'کمر سیدھی رکھیں، سہارا دینے والی ٹانگ مضبوط اور اٹھنے والا گھٹنا بالکل سیدھا رکھیں۔',
  ],
  movement_instructions_en: [
    'Raise your straightened leg smoothly sideways in the coronal plane (either leg).',
    'Hold briefly at peak elevation without tilting your torso, then lower smoothly back to the floor.',
  ],
  movement_instructions_ur: [
    'سیدھی ٹانگ کو آہستہ سے سائیڈ کی طرف اوپر اٹھائیں (بائیں یا دائیں ٹانگ)۔',
    'دھڑ جھکائے بغیر اونچائی پر ایک لمحہ رکیں اور پھر آہستہ واپس نیچے لائیں۔',
  ],
  movement_phases: [
    {
      phase_id: 'READY',
      label_en: 'Starting Stance',
      label_ur: 'ابتدائی پوزیشن',
      cue_en: 'Stand tall facing the camera with both knees straight.',
      cue_ur: 'دونوں گھٹنے سیدھے رکھ کر کیمرے کے سامنے سیدھے کھڑے ہوں۔',
    },
    {
      phase_id: 'RAISING',
      label_en: 'Sideways Leg Lift (Abduction)',
      label_ur: 'ٹانگ سائیڈ میں اٹھانا',
      cue_en: 'Raise your straightened leg smoothly out to the side.',
      cue_ur: 'سیدھی ٹانگ کو آہستہ سے سائیڈ کی طرف اٹھائیں۔',
    },
    {
      phase_id: 'HOLD',
      label_en: 'Peak Abduction Hold',
      label_ur: 'اونچائی پر توقف',
      cue_en: 'Hold steady with pelvis level and knee straight.',
      cue_ur: 'کولہے برابر اور گھٹنا سیدھا رکھتے ہوئے ایک لمحہ رکیں۔',
    },
    {
      phase_id: 'LOWERING',
      label_en: 'Controlled Return (Adduction)',
      label_ur: 'قابو کے ساتھ واپسی',
      cue_en: 'Lower your leg slowly back to the starting stance.',
      cue_ur: 'ٹانگ کو آہستہ سے واپس ابتدائی پوزیشن پر لائیں۔',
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
    'left_hip',
    'right_hip',
    'left_knee',
    'right_knee',
    'left_ankle',
    'right_ankle',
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
      code: 'REHAB246_EX4_KNEE_FLEXION',
      description_en:
        'Bending the lifting knee instead of raising a straightened leg (REHAB24-6 Ex4 mistake).',
      description_ur: 'ٹانگ اٹھاتے وقت گھٹنے کو سیدھا رکھنے کے بجائے موڑنا۔',
    },
    {
      code: 'REHAB246_EX4_TRUNK_TILT',
      description_en:
        'Unwanted lateral torso leaning away from the raised leg (REHAB24-6 Ex4 mistake).',
      description_ur: 'ٹانگ اٹھاتے ہوئے دھڑ کو مخالف سمت میں جھکانا۔',
    },
    {
      code: 'REHAB246_EX4_PELVIC_TILT',
      description_en:
        'Hip hiking or pelvic drop losing frontal-plane stability (REHAB24-6 Ex4 mistake).',
      description_ur: 'کولہوں کا توازن بگڑنا یا ایک کولہے کا اوپر نیچے ہونا۔',
    },
    {
      code: 'REHAB246_EX4_INSUFFICIENT_ELEVATION',
      description_en:
        'Leg abduction elevation falls short of target range of motion.',
      description_ur: 'ٹانگ کا سائیڈ میں اٹھاؤ مطلوبہ حد سے کم رہنا۔',
    },
  ],
  error_detection_rules: [
    {
      rule_id: 'LA_KNEE_BENT',
      exercise_id: 6,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex4',
      name: 'Lifting Knee Bent (REHAB24-6 Ex4)',
      condition_description:
        'Lifting knee interior extension angle drops below physiotherapist-approved straight-leg threshold.',
      required_measurement: 'knee_flexion_angle_deg',
      operator: 'lt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep your lifting knee straight throughout the sideways leg raise.',
      correction_ur: 'ٹانگ سائیڈ میں اٹھاتے ہوئے اپنا گھٹنا بالکل سیدھا رکھیں۔',
      cooldown_ms: 4000,
      requires_session_pause: false,
      requires_therapist_review: true,
      affected_joints: ['left_hip', 'left_knee', 'left_ankle', 'right_hip', 'right_knee', 'right_ankle'],
      affected_bones: [
        ['left_hip', 'left_knee'],
        ['left_knee', 'left_ankle'],
        ['right_hip', 'right_knee'],
        ['right_knee', 'right_ankle'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Minimum straight-knee extension angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'LA_TRUNK_LEAN',
      exercise_id: 6,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex4',
      name: 'Lateral Trunk Tilt (REHAB24-6 Ex4)',
      condition_description:
        'Trunk lateral inclination exceeds physiotherapist-approved maximum upright tolerance.',
      required_measurement: 'trunk_inclination_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep your torso upright. Avoid leaning away from the lifting leg.',
      correction_ur: 'دھڑ کو سیدھا رکھیں، ٹانگ اٹھاتے وقت دوسری طرف مت جھکیں۔',
      cooldown_ms: 4500,
      requires_session_pause: false,
      requires_therapist_review: true,
      affected_joints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'],
      affected_bones: [
        ['left_shoulder', 'right_shoulder'],
        ['left_shoulder', 'left_hip'],
        ['right_shoulder', 'right_hip'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum permitted trunk lateral lean (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'LA_PELVIC_TILT',
      exercise_id: 6,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex4',
      name: 'Pelvic Tilt / Hip Hiking (REHAB24-6 Ex4)',
      condition_description:
        'Pelvic horizontal tilt angle exceeds physiotherapist-approved stability threshold.',
      required_measurement: 'pelvic_tilt_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep your hips level; avoid hiking one hip upward as you lift.',
      correction_ur: 'کولہوں کو برابر رکھیں؛ ٹانگ اٹھاتے وقت کولہا اوپر نہ کھینچیں۔',
      cooldown_ms: 4500,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_hip', 'right_hip'],
      affected_bones: [['left_hip', 'right_hip']],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum permitted pelvic tilt angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'LA_INSUFFICIENT_ELEVATION',
      exercise_id: 6,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex4',
      name: 'Insufficient Leg Abduction Range (REHAB24-6 Ex4)',
      condition_description:
        'Peak leg elevation angle is below physiotherapist-approved minimum abduction ROM.',
      required_measurement: 'leg_abduction_angle_deg',
      operator: 'lt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Raise your leg slightly further out to the side if pain-free.',
      correction_ur: 'اگر درد نہ ہو تو ٹانگ کو تھوڑا اور سائیڈ میں اٹھائیں۔',
      cooldown_ms: 5000,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_hip', 'left_ankle', 'right_hip', 'right_ankle'],
      affected_bones: [
        ['left_hip', 'left_knee'],
        ['right_hip', 'right_knee'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Minimum leg abduction elevation angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
  ],
  breathing_instructions_en: null,
  breathing_instructions_ur: null,
  safety_precautions_en: [
    'Use light fingertip support on a wall or chair if needed for balance.',
    'Lift only within a comfortable pain-free hip abduction range.',
  ],
  safety_precautions_ur: [
    'توازن کے لیے ضرورت ہو تو دیوار یا کرسی کا ہلکا سہارا لیں۔',
    'ٹانگ کو صرف بغیر درد کی آرام دہ حد تک ہی سائیڈ میں اٹھائیں۔',
  ],
  stop_conditions: [
    {
      code: 'STOP_HIP_GROIN_PAIN',
      description_en:
        'Stop or pause immediately if sharp lateral hip or groin pain occurs and notify your physiotherapist.',
      description_ur:
        'اگر کولہے یا کمر میں تیز درد محسوس ہو تو فوراً ورزش روک دیں اور فزیو تھراپسٹ سے رابطہ کریں۔',
      requires_therapist_approval: true,
      approval_status: 'pending',
    },
  ],
  easier_variation_en: null,
  easier_variation_ur: null,
  protocol_version: '1.0.0-rehab246-draft',
  requires_therapist_approval: true,
  approval_status: 'pending',
  approving_therapist_id: null,
  approving_therapist_name: null,
  approved_at: null,
  source_attribution:
    'REHAB24-6 Original Paper Ex4 (Černek, Sedmidubský, & Budíková, SISAP 2024) + RehabIQ Table 7.1 #6; pending formal physiotherapist approval.',
  pending_approval_items: [
    'Therapist-approved clinical purpose statement (EN/UR)',
    'Approved target abduction ROM, minimum valid rep range, rest baseline, and max safe speed',
    'Approved thresholds and severities for LA_KNEE_BENT, LA_TRUNK_LEAN, LA_PELVIC_TILT, LA_INSUFFICIENT_ELEVATION',
    'Formal physiotherapist sign-off and approval timestamp',
  ],
};
