import { REHAB246_EXERCISES_BY_KEY } from '../../services/ai/rehab246ModelConfig';
import { ExerciseProtocol } from './types';

/**
 * Squat Protocol — REHAB24-6 Original Paper Ex6 (App Exercise ID: 7).
 *
 * Original Paper Annotation (Černek, Sedmidubský, & Budíková, SISAP 2024):
 * - Code: Ex6 ("Squats")
 * - Definition: "Lowering the body by flexing the hips and knees while keeping the torso upright."
 * - Multi-view camera annotations: Camera 17 (Horizontal) & Camera 18 (Vertical) @ 30 FPS (front/side/half-profile).
 * - Monitored kinematics: bilateral knee flexion angle, hip flexion angle, trunk inclination,
 *   medial knee valgus alignment, left/right knee & hip symmetry.
 * - Clinical governance invariant: all thresholds and severities remain `null` / `pending` until
 *   explicitly reviewed and approved by a licensed physiotherapist.
 */
export const squatProtocol: ExerciseProtocol = {
  protocol_id: 'proto-rehab246-ex6-squat',
  exercise_id: 7,
  onnx_exercise_id: null,
  dataset_source: 'REHAB24-6',
  rehab246_paper_code: 'Ex6',
  paper_annotation: REHAB246_EXERCISES_BY_KEY.Squat.paperAnnotation,
  exercise_key: 'Squat',
  exercise_name_en: 'Squat',
  exercise_name_ur: 'اسکواٹ (گھٹنے موڑ کر بیٹھنا)',
  therapist_approved_purpose_en: null,
  therapist_approved_purpose_ur: null,
  starting_position_en:
    'Stand in frontal, side, or half-profile view with feet slightly wider than shoulder-width and chest upright (REHAB24-6 Ex6).',
  starting_position_ur:
    'سامنے، سائیڈ یا ترچھے رخ کھڑے ہوں، پاؤں کندھوں سے تھوڑے چوڑے اور سینہ سیدھا رکھیں۔',
  preparation_instructions_en: [
    'Keep head, shoulders, hips, knees, and feet fully visible inside the frame.',
    'Distribute your weight evenly across both mid-feet and heels.',
  ],
  preparation_instructions_ur: [
    'سر، کندھے، کولہے، گھٹنے اور پاؤں مکمل طور پر کیمرے کے فریم میں رکھیں۔',
    'جسم کا وزن دونوں پاؤں اور ایڑیوں پر برابر تقسیم کریں۔',
  ],
  movement_instructions_en: [
    'Lower your body slowly by flexing both hips and knees as if sitting into a chair while keeping your torso upright.',
    'Keep knees tracking over toes without collapsing inward, then drive evenly back up to standing.',
  ],
  movement_instructions_ur: [
    'دھڑ سیدھا رکھتے ہوئے دونوں کولہوں اور گھٹنوں کو موڑ کر کرسی پر بیٹھنے کے انداز میں آہستہ نیچے جائیں۔',
    'گھٹنوں کو پنجوں کی سیدھ میں رکھیں، اندر نہ جھکنے دیں، پھر برابر زور لگا کر سیدھے کھڑے ہوں۔',
  ],
  movement_phases: [
    {
      phase_id: 'READY',
      label_en: 'Standing Position',
      label_ur: 'ابتدائی پوزیشن',
      cue_en: 'Stand upright with balanced stance and tall chest.',
      cue_ur: 'سینہ سیدھا اور پاؤں متوازن رکھ کر کھڑے ہوں۔',
    },
    {
      phase_id: 'LOWERING',
      label_en: 'Squat Descent',
      label_ur: 'نیچے بیٹھنا',
      cue_en: 'Flex hips and knees smoothly while keeping chest upright.',
      cue_ur: 'سینہ سیدھا رکھتے ہوئے آہستہ نیچے بیٹھیں۔',
    },
    {
      phase_id: 'HOLD',
      label_en: 'Bottom Squat Hold',
      label_ur: 'نچلی سطح پر توقف',
      cue_en: 'Hold controlled depth with knees aligned over toes.',
      cue_ur: 'گھٹنے پنجوں کی سیدھ میں رکھتے ہوئے ایک لمحہ رکیں۔',
    },
    {
      phase_id: 'RAISING',
      label_en: 'Ascent to Standing',
      label_ur: 'اوپر اٹھنا',
      cue_en: 'Push evenly through both heels to stand fully upright.',
      cue_ur: 'دونوں ایڑیوں پر برابر زور دیتے ہوئے سیدھے کھڑے ہوں۔',
    },
  ],
  relevant_joints: [
    'nose',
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
    'nose',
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
      code: 'REHAB246_EX6_INSUFFICIENT_DEPTH',
      description_en:
        'Insufficient squat knee/hip flexion depth (REHAB24-6 Ex6 mistake).',
      description_ur: 'اسکواٹ میں مطلوبہ گہرائی تک نیچے نہ بیٹھنا۔',
    },
    {
      code: 'REHAB246_EX6_TRUNK_LEAN',
      description_en:
        'Excessive forward trunk lean collapsing chest toward thighs (REHAB24-6 Ex6 mistake).',
      description_ur: 'نیچے جاتے وقت دھڑ کا ضرورت سے زیادہ آگے جھکنا۔',
    },
    {
      code: 'REHAB246_EX6_KNEE_VALGUS',
      description_en:
        'Medial knee collapse / inward knee valgus (REHAB24-6 Ex6 mistake).',
      description_ur: 'نیچے بیٹھتے وقت گھٹنوں کا اندر کی طرف مڑنا۔',
    },
    {
      code: 'REHAB246_EX6_ASYMMETRY',
      description_en:
        'Asymmetric left/right knee flexion or uneven weight shift (REHAB24-6 Ex6 mistake).',
      description_ur: 'دونوں ٹانگوں میں غیر مساوی جھکاؤ یا وزن کا عدم توازن۔',
    },
  ],
  error_detection_rules: [
    {
      rule_id: 'SQ_TRUNK_LEAN',
      exercise_id: 7,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex6',
      name: 'Excessive Forward Trunk Lean (REHAB24-6 Ex6)',
      condition_description:
        'Trunk inclination angle exceeds physiotherapist-approved maximum forward lean.',
      required_measurement: 'trunk_inclination_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep your chest upright. Avoid collapsing your torso forward.',
      correction_ur: 'سینہ اوپر رکھیں، دھڑ کو زیادہ آگے مت جھکائیں۔',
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
        'Maximum permitted forward trunk inclination (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'SQ_KNEE_VALGUS',
      exercise_id: 7,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex6',
      name: 'Inward Knee Collapse / Valgus (REHAB24-6 Ex6)',
      condition_description:
        'Medial knee valgus offset exceeds physiotherapist-approved frontal alignment limit.',
      required_measurement: 'knee_valgus_offset_norm',
      operator: 'gt',
      approved_threshold: null,
      units: 'ratio',
      severity: null,
      correction_en:
        'Keep your knees aligned over your toes. Do not let your knees cave inward.',
      correction_ur: 'گھٹنوں کو پنجوں کی سیدھ میں رکھیں، اندر کی طرف جھکنے نہ دیں۔',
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
        'Maximum permitted normalized knee valgus offset',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'SQ_KNEE_ASYMMETRY',
      exercise_id: 7,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex6',
      name: 'Left-Right Squat Asymmetry (REHAB24-6 Ex6)',
      condition_description:
        'Absolute left-vs-right knee flexion difference exceeds physiotherapist-approved symmetry bound.',
      required_measurement: 'left_right_asymmetry_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Distribute your weight evenly between both legs as you squat.',
      correction_ur: 'نیچے بیٹھتے وقت دونوں ٹانگوں پر وزن برابر رکھیں۔',
      cooldown_ms: 4500,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_knee', 'right_knee', 'left_hip', 'right_hip'],
      affected_bones: [
        ['left_hip', 'left_knee'],
        ['right_hip', 'right_knee'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum permitted left/right knee flexion asymmetry (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'SQ_INSUFFICIENT_DEPTH',
      exercise_id: 7,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex6',
      name: 'Insufficient Squat Depth (REHAB24-6 Ex6)',
      condition_description:
        'Squat knee flexion excursion is below physiotherapist-approved minimum target depth.',
      required_measurement: 'squat_depth_knee_angle_deg',
      operator: 'lt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Lower your hips slightly deeper if your knees feel comfortable.',
      correction_ur: 'اگر گھٹنوں میں تکلیف نہ ہو تو تھوڑا اور نیچے بیٹھیں۔',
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
        'Minimum squat knee flexion depth (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
  ],
  breathing_instructions_en: null,
  breathing_instructions_ur: null,
  safety_precautions_en: [
    'Lower only to a comfortable knee-safe depth without bouncing at the bottom.',
    'Keep heels grounded on the floor throughout the squat.',
  ],
  safety_precautions_ur: [
    'گھٹنوں کے لیے محفوظ حد تک ہی نیچے جائیں اور جھٹکا نہ دیں۔',
    'پوری ورزش کے دوران دونوں ایڑیاں فرش پر مضبوط رکھیں۔',
  ],
  stop_conditions: [
    {
      code: 'STOP_SHARP_KNEE_PAIN',
      description_en:
        'Stop or pause immediately if sharp anterior knee pain or joint locking occurs.',
      description_ur:
        'اگر گھٹنے میں تیز درد یا کھنچاؤ محسوس ہو تو فوراً ورزش روک دیں۔',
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
    'REHAB24-6 Original Paper Ex6 (Černek, Sedmidubský, & Budíková, SISAP 2024) + RehabIQ Table 7.1 #7; pending formal physiotherapist approval.',
  pending_approval_items: [
    'Therapist-approved clinical purpose statement (EN/UR)',
    'Approved target squat depth ROM, minimum valid rep range, rest baseline, and max safe speed',
    'Approved thresholds and severities for SQ_TRUNK_LEAN, SQ_KNEE_VALGUS, SQ_KNEE_ASYMMETRY, SQ_INSUFFICIENT_DEPTH',
    'Formal physiotherapist sign-off and approval timestamp',
  ],
};
