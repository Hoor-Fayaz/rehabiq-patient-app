import { ExerciseProtocol } from './types';

/**
 * Shoulder External Rotation Protocol (App Exercise ID: 2, MobiPhysio ONNX ID: 4).
 */
export const shoulderExternalRotationProtocol: ExerciseProtocol = {
  protocol_id: 'proto-mobiphysio-shoulder-external-rotation',
  exercise_id: 2,
  onnx_exercise_id: 4,
  exercise_key: 'Shoulder_External_Rotation',
  exercise_name_en: 'Shoulder External Rotation',
  exercise_name_ur: 'کندھے کی بیرونی گردش (شولڈر ایکسٹرنل روٹیشن)',
  therapist_approved_purpose_en: null,
  therapist_approved_purpose_ur: null,
  starting_position_en:
    'Stand or sit upright facing the camera with your elbow bent at 90 degrees against your ribs.',
  starting_position_ur:
    'کیمرے کے سامنے سیدھے بیٹھیں یا کھڑے ہوں، کہنی 90 درجے پر موڑ کر پہلو سے لگا کر رکھیں۔',
  preparation_instructions_en: [
    'Frontal or slight oblique; keep upper arms and forearms visible.',
    'Maintain an upright posture with your shoulder blades gently drawn back.',
  ],
  preparation_instructions_ur: [
    'سامنے یا ہلکا ترچھا منظر؛ بازو کے اوپری اور نچلے حصے واضح رکھیں۔',
    'کمر سیدھی رکھیں اور کندھوں کے پچھلے پٹھے ہلکے سے پیچھے کھینچ کر رکھیں۔',
  ],
  movement_instructions_en: [
    'Keep your elbow bent at 90 degrees close to your side and rotate your forearm outward.',
    'Return your forearm slowly to the starting position.',
  ],
  movement_instructions_ur: [
    'کہنی کو 90 درجے پر موڑ کر جسم کے قریب رکھیں اور کلائی کو باہر کی طرف گھمائیں۔',
    'بازو کو آہستہ سے واپس درمیان میں لائیں۔',
  ],
  movement_phases: [
    {
      phase_id: 'READY',
      label_en: 'Elbow Tucked at 90°',
      label_ur: 'کہنی 90 درجے پر پہلو کے ساتھ',
      cue_en: 'Keep your elbow bent at 90 degrees tucked at your side.',
      cue_ur: 'کہنی کو 90 درجے پر موڑ کر پہلو کے ساتھ رکھیں۔',
    },
    {
      phase_id: 'ROTATING_OUT',
      label_en: 'Rotating Outward',
      label_ur: 'باہر کی طرف گردش',
      cue_en: 'Rotate your forearm outward away from your stomach.',
      cue_ur: 'اپنے ہاتھ کو پیٹ سے باہر کی طرف آہستہ گھمائیں۔',
    },
    {
      phase_id: 'HOLD',
      label_en: 'External Rotation Hold',
      label_ur: 'بیرونی گردش پر توقف',
      cue_en: 'Hold that external rotation for a beat.',
      cue_ur: 'اس بیرونی موڑ پر ایک سیکنڈ رکیں۔',
    },
    {
      phase_id: 'ROTATING_IN',
      label_en: 'Returning to Center',
      label_ur: 'واپس درمیان میں آنا',
      cue_en: 'Return your forearm slowly to the starting position.',
      cue_ur: 'بازو کو آہستہ سے واپس درمیان میں لائیں۔',
    },
  ],
  relevant_joints: [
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
    'left_shoulder',
    'right_shoulder',
    'left_elbow',
    'right_elbow',
    'left_wrist',
    'right_wrist',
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
      code: 'SER_ELBOW_WINGING',
      description_en: 'Letting the elbow drift away from the ribcage during outward rotation.',
      description_ur: 'گردش کے دوران کہنی کا پہلو سے دور ہو جانا۔',
    },
    {
      code: 'SER_TRUNK_TWIST_LEAN',
      description_en: 'Leaning or twisting the torso instead of rotating at the shoulder.',
      description_ur: 'کندھے کے بجائے پورے جسم کو گھمانا یا جھکانا۔',
    },
    {
      code: 'SER_ELBOW_ANGLE_LOSS',
      description_en: 'Straightening or over-flexing the elbow away from 90 degrees.',
      description_ur: 'کہنی کا 90 درجے کا زاویہ برقرار نہ رکھنا۔',
    },
  ],
  error_detection_rules: [
    {
      rule_id: 'SER_ELBOW_DRIFT',
      exercise_id: 2,
      onnx_exercise_id: 4,
      name: 'Elbow Winging / Drift from Side',
      condition_description:
        'Normalized elbow-to-trunk drift exceeds physiotherapist-approved threshold.',
      required_measurement: 'elbow_trunk_drift_norm',
      operator: 'gt',
      approved_threshold: null,
      units: 'torso_ratio',
      severity: null,
      correction_en:
        'Keep your elbow pinned to your side. Do not let it wing out.',
      correction_ur:
        'کہنی کو پہلو سے الگ نہ ہونے دیں، اسے جسم کے ساتھ جوڑ کر رکھیں۔',
      cooldown_ms: 4500,
      requires_session_pause: false,
      requires_therapist_review: true,
      affected_joints: ['left_shoulder', 'left_elbow', 'left_hip'],
      affected_bones: [['left_shoulder', 'left_elbow']],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum permitted elbow-to-trunk drift ratio',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
    {
      rule_id: 'SER_TRUNK_LEAN',
      exercise_id: 2,
      onnx_exercise_id: 4,
      name: 'Trunk Compensation During Rotation',
      condition_description:
        'Trunk inclination exceeds physiotherapist-approved maximum angle.',
      required_measurement: 'trunk_inclination_deg',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg',
      severity: null,
      correction_en:
        'Keep your spine still. Do not twist or lean your body as your arm rotates.',
      correction_ur:
        'دھڑ کو ساکت رکھیں، ہاتھ گھماتے وقت جسم کو مت موڑیں یا جھکائیں۔',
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
      rule_id: 'SER_FAST_RETURN',
      exercise_id: 2,
      onnx_exercise_id: 4,
      name: 'Excessive Rotation Speed',
      condition_description:
        'Forearm rotation angular speed exceeds physiotherapist-approved limit.',
      required_measurement: 'angular_velocity_deg_per_sec',
      operator: 'gt',
      approved_threshold: null,
      units: 'deg/s',
      severity: null,
      correction_en:
        'Control the return motion. Do not let your forearm snap back.',
      correction_ur:
        'واپسی پر کنٹرول رکھیں۔ ہاتھ کو جھٹکے سے اندر نہ لائیں۔',
      cooldown_ms: 5000,
      requires_session_pause: false,
      requires_therapist_review: false,
      affected_joints: ['left_elbow', 'left_wrist'],
      affected_bones: [['left_elbow', 'left_wrist']],
      requires_therapist_approval: true,
      approval_status: 'pending',
      approving_therapist_id: null,
      approved_at: null,
      missing_clinical_inputs: [
        'Maximum safe rotation angular velocity (deg/s)',
        'Therapist-assigned severity level',
        'Approving physiotherapist sign-off',
      ],
    },
  ],
  breathing_instructions_en: null,
  breathing_instructions_ur: null,
  safety_precautions_en: [
    'Rotate your forearm outward only as far as comfortable without forcing.',
  ],
  safety_precautions_ur: [
    'کلائی کو صرف اتنی حد تک باہر گھمائیں جہاں تک آسانی ہو۔',
  ],
  stop_conditions: [
    {
      code: 'STOP_ROTATOR_CUFF_PAIN',
      description_en:
        'Stop if sharp anterior or deep shoulder pain occurs and consult your physiotherapist.',
      description_ur:
        'کندھے میں تیز درد محسوس ہو تو فوراً رک جائیں اور اپنے فزیو تھراپسٹ سے مشورہ کریں۔',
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
    'Approved target external rotation angle, elbow 90° tolerance, and max safe speed',
    'Approved thresholds and severities for SER_ELBOW_DRIFT, SER_TRUNK_LEAN, SER_FAST_RETURN',
    'Approved breathing instructions and easier variation (if applicable)',
    'Formal physiotherapist sign-off and approval timestamp',
  ],
};
