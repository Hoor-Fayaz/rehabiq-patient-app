import { REHAB246_EXERCISES_BY_KEY } from '../../services/ai/rehab246ModelConfig';
import { ExerciseProtocol } from './types';

/**
 * Forward Lunge Protocol — REHAB24-6 Original Paper Ex5 (App Exercise ID: 9).
 *
 * Original Paper Annotation (Černek, Sedmidubský, & Budíková, SISAP 2024):
 * - Code: Ex5 ("Leg lunge")
 * - Definition: "Pushing a knee of the back leg down while keeping a right angle (90°) on the front knee."
 * - Unilateral leg freedom: participant may step forward with either left or right leg.
 * - Multi-view camera annotations: Camera 17 (Horizontal) & Camera 18 (Vertical) @ 30 FPS (side/half-profile).
 * - Monitored kinematics: front knee angle (~90° right angle), back knee angle, trunk inclination,
 *   front knee-over-ankle tracking, and foot stride distance.
 * - Clinical governance invariant: all thresholds and severities remain `null` / `pending` until
 *   explicitly reviewed and approved by a licensed physiotherapist.
 */
export const forwardLungeProtocol: ExerciseProtocol = {
  protocol_id: 'proto-rehab246-ex5-forward-lunge',
  exercise_id: 9,
  onnx_exercise_id: null,
  dataset_source: 'REHAB24-6',
  rehab246_paper_code: 'Ex5',
  paper_annotation: REHAB246_EXERCISES_BY_KEY.Forward_Lunge.paperAnnotation,
  exercise_key: 'Forward_Lunge',
  exercise_name_en: 'Forward Lunge',
  exercise_name_ur: 'فارورڈ لنج (آگے قدم بڑھا کر گھٹنا موڑنا)',
  therapist_approved_purpose_en: null,
  therapist_approved_purpose_ur: null,
  starting_position_en:
    'Stand tall in side or half-profile view with clear space to step forward and full body + both feet visible (REHAB24-6 Ex5).',
  starting_position_ur:
    'سائیڈ یا ترچھے رخ سیدھے کھڑے ہوں، آگے قدم بڑھانے کی جگہ ہو اور پورا جسم و دونوں پاؤں واضح ہوں۔',
  preparation_instructions_en: [
    'Side or front-oblique view; keep head, torso, both knees, and both feet completely in frame.',
    'Maintain an upright trunk and engage core stability before stepping forward.',
  ],
  preparation_instructions_ur: [
    'سائیڈ یا ترچھا منظر؛ سر، دھڑ، دونوں گھٹنے اور دونوں پاؤں مکمل فریم میں رکھیں۔',
    'قدم آگے بڑھانے سے پہلے دھڑ سیدھا اور توازن مضبوط رکھیں۔',
  ],
  movement_instructions_en: [
    'Step forward and push the back knee gently down while keeping a right angle (~90°) at the front knee (REHAB24-6 Ex5).',
    'Keep your torso upright and front knee aligned above the ankle, then push smoothly back to standing.',
  ],
  movement_instructions_ur: [
    'ایک قدم آگے بڑھائیں اور سامنے والے گھٹنے کو تقریباً 90 درجے پر رکھتے ہوئے پچھلا گھٹنا نیچے لے جائیں۔',
    'دھڑ سیدھا اور سامنے والا گھٹنا ٹخنے کی سیدھ میں رکھیں، پھر آہستہ واپس کھڑے ہوں۔',
  ],
  movement_phases: [
    {
      phase_id: 'READY',
      label_en: 'Starting Stance',
      label_ur: 'ابتدائی پوزیشن',
      cue_en: 'Stand tall with upright torso ready to step forward.',
      cue_ur: 'دھڑ سیدھا رکھ کر آگے قدم بڑھانے کے لیے تیار ہوں۔',
    },
    {
      phase_id: 'LOWERING',
      label_en: 'Lunge Descent',
      label_ur: 'نیچے جھکنا',
      cue_en: 'Lower the back knee gently while keeping front knee near 90°.',
      cue_ur: 'سامنے کا گھٹنا 90 درجے پر رکھتے ہوئے پچھلا گھٹنا آہستہ نیچے لے جائیں۔',
    },
    {
      phase_id: 'HOLD',
      label_en: 'Bottom Lunge Hold',
      label_ur: 'نچلی سطح پر توقف',
      cue_en: 'Hold balanced depth with torso vertical and front knee over ankle.',
      cue_ur: 'دھڑ سیدھا اور گھٹنا ٹخنے کی سیدھ میں رکھ کر ایک لمحہ رکیں۔',
    },
    {
      phase_id: 'RAISING',
      label_en: 'Return to Standing',
      label_ur: 'واپس کھڑے ہونا',
      cue_en: 'Push smoothly through your front heel to return upright.',
      cue_ur: 'سامنے والی ایڑی پر زور دے کر واپس سیدھے کھڑے ہو جائیں۔',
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
    'left_shoulder',
    'right_shoulder',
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
      code: 'REHAB246_EX5_FRONT_KNEE_ANGLE',
      description_en:
        'Front knee fails to maintain ~90° right angle or drifts excessively past toes (REHAB24-6 Ex5 mistake).',
      description_ur: 'سامنے والا گھٹنا 90 درجے پر نہ رہنا یا پنجوں سے زیادہ آگے نکلنا۔',
    },
    {
      code: 'REHAB246_EX5_BACK_KNEE_DEPTH',
      description_en:
        'Insufficient lowering depth of the back knee toward the floor (REHAB24-6 Ex5 mistake).',
      description_ur: 'پچھلے گھٹنے کو مناسب گہرائی تک نیچے نہ لے جانا۔',
    },
    {
      code: 'REHAB246_EX5_TRUNK_LEAN',
      description_en:
        'Excessive forward torso lean over the front thigh (REHAB24-6 Ex5 mistake).',
      description_ur: 'دھڑ کا سامنے والے گھٹنے کے اوپر زیادہ جھک جانا۔',
    },
    {
      code: 'REHAB246_EX5_STANCE_DISTANCE',
      description_en:
        'Too short or unstable stride distance between front and back feet (REHAB24-6 Ex5 mistake).',
      description_ur: 'دونوں پاؤں کے درمیان قدم کا فاصلہ کم یا غیر متوازن ہونا۔',
    },
  ],
  error_detection_rules: [
    {
      rule_id: 'FL_TRUNK_LEAN',
      exercise_id: 9,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex5',
      name: 'Excessive Forward Trunk Lean (REHAB24-6 Ex5)',
      condition_description:
        'Torso inclination exceeds physiotherapist-approved upright posture limit during lunge.',
      required_measurement: 'trunk_inclination_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep your torso upright. Avoid leaning forward over your front knee.',
      correction_ur: 'دھڑ سیدھا رکھیں، سامنے والے گھٹنے پر آگے مت جھکیں۔',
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
      rule_id: 'FL_FRONT_KNEE_ANGLE',
      exercise_id: 9,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex5',
      name: 'Front Knee Right-Angle Alignment (REHAB24-6 Ex5)',
      condition_description:
        'Front knee angle falls outside physiotherapist-approved target range around 90°.',
      required_measurement: 'front_knee_angle_deg',
      operator: 'outside_range',
      approved_threshold: null,
      approved_min: null,
      approved_max: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Aim for a controlled 90-degree bend on your front knee directly above your ankle.',
      correction_ur: 'سامنے والے گھٹنے کو ٹخنے کے اوپر تقریباً 90 درجے پر متوازن رکھیں۔',
      cooldown_ms: 4500,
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
        'Approved front knee minimum and maximum angle (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'FL_KNEE_OVER_TOE',
      exercise_id: 9,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex5',
      name: 'Front Knee Drift Past Ankle (REHAB24-6 Ex5)',
      condition_description:
        'Front knee horizontal displacement past ankle exceeds physiotherapist-approved threshold.',
      required_measurement: 'knee_over_toe_offset_norm',
      operator: 'gt',
      approved_threshold: null,
      units: 'ratio',
      severity: null,
      correction_en:
        'Keep your front knee stacked above your ankle rather than pushing past your toes.',
      correction_ur: 'سامنے والا گھٹنا ٹخنے کی سیدھ میں رکھیں، پنجوں سے آگے نہ نکالیں۔',
      cooldown_ms: 4500,
      requires_session_pause: false,
      requires_therapist_review: true,
      affected_joints: ['left_knee', 'left_ankle', 'right_knee', 'right_ankle'],
      affected_bones: [
        ['left_knee', 'left_ankle'],
        ['right_knee', 'right_ankle'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum permitted normalized front knee-over-ankle offset',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'FL_BACK_KNEE_DEPTH',
      exercise_id: 9,
      onnx_exercise_id: null,
      rehab246_paper_code: 'Ex5',
      name: 'Insufficient Back-Knee Lowering Depth (REHAB24-6 Ex5)',
      condition_description:
        'Back knee remains overly extended above physiotherapist-approved lunge depth.',
      required_measurement: 'back_knee_angle_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Gently lower your back knee slightly deeper while keeping balance.',
      correction_ur: 'توازن برقرار رکھتے ہوئے پچھلے گھٹنے کو تھوڑا اور نیچے لے جائیں۔',
      cooldown_ms: 5000,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_hip', 'left_knee', 'left_ankle', 'right_hip', 'right_knee', 'right_ankle'],
      affected_bones: [
        ['left_hip', 'left_knee'],
        ['right_hip', 'right_knee'],
      ],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum back knee angle at peak lunge depth (deg)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
  ],
  breathing_instructions_en: null,
  breathing_instructions_ur: null,
  safety_precautions_en: [
    'Control the landing; do not let your back knee strike the floor abruptly.',
    'Step only to a pain-free depth and hold a nearby chair if balance is unsteady.',
  ],
  safety_precautions_ur: [
    'قدم نرمی سے رکھیں اور پچھلے گھٹنے کو فرش پر زور سے نہ لگنے دیں۔',
    'بغیر درد کی حد تک ہی جھکیں اور توازن کے لیے قریب سہارا رکھیں۔',
  ],
  stop_conditions: [
    {
      code: 'STOP_KNEE_INSTABILITY_PAIN',
      description_en:
        'Stop or pause immediately if knee buckling, instability, or sharp joint pain occurs.',
      description_ur:
        'اگر گھٹنے میں تیز درد یا غیر استحکام محسوس ہو تو فوراً ورزش روک دیں۔',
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
    'REHAB24-6 Original Paper Ex5 (Černek, Sedmidubský, & Budíková, SISAP 2024) + RehabIQ Table 7.1 #9; pending formal physiotherapist approval.',
  pending_approval_items: [
    'Therapist-approved clinical purpose statement (EN/UR)',
    'Approved target lunge ROM, minimum valid rep range, rest baseline, and max safe speed',
    'Approved thresholds and severities for FL_TRUNK_LEAN, FL_FRONT_KNEE_ANGLE, FL_KNEE_OVER_TOE, FL_BACK_KNEE_DEPTH',
    'Formal physiotherapist sign-off and approval timestamp',
  ],
};
