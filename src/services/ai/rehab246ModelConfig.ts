import { Joint17Name } from '../../types';

export type Rehab246ExerciseKey =
  | 'Leg_Abduction'
  | 'Squat'
  | 'Forward_Lunge';

export type Rehab246PaperExerciseCode = 'Ex4' | 'Ex5' | 'Ex6';

export interface Rehab246PaperAnnotation {
  /** Original REHAB24-6 paper exercise code (Černek et al., SISAP 2024). */
  paperExerciseCode: Rehab246PaperExerciseCode;
  /** Original exercise title in REHAB24-6 dataset documentation. */
  paperExerciseName: string;
  /** Original clinical execution definition from the REHAB24-6 paper. */
  paperExecutionDefinitionEn: string;
  paperExecutionDefinitionUr: string;
  /** Original camera viewpoints captured in REHAB24-6 (Camera 17 horizontal, Camera 18 vertical @ 30fps). */
  paperCameraViews: readonly string[];
  /** Whether the original paper allowed free choice of active leg (unilateral). */
  unilateralLegFreedom: boolean;
  /** Primary biomechanical angles monitored in the REHAB24-6 literature for this exercise. */
  monitoredBiomechanicalAngles: readonly string[];
  /** Physiotherapist-prescribed mistake categories annotated as `incorrect` in REHAB24-6. */
  paperMistakeCategories: ReadonlyArray<{
    code: string;
    labelEn: string;
    labelUr: string;
  }>;
  /** Repetition-level binary correctness annotation contract from REHAB24-6. */
  annotationContract: string;
}

export interface Rehab246LopoMetrics {
  acc: number;
  bacc: number;
  macro_f1: number;
  roc_auc: number;
  mean_person_auc: number;
}

export interface Rehab246ExerciseMapping {
  /** Integer ID used internally for REHAB24-6 (0..2) */
  rehab246Index: 0 | 1 | 2;
  /** Canonical REHAB24-6 trained model key */
  exerciseKey: Rehab246ExerciseKey;
  /** Corresponding exercise_id in FIXED_12_EXERCISES */
  appExerciseId: 6 | 7 | 9;
  /** Human-readable English display name */
  displayName: string;
  /** Bundled JSON mobile model filename */
  mobileJsonFilename: string;
  /** Bundled TFLite model filename (in model/rehab24_6_v1) */
  tfliteFilename: string;
  /** Recommended Python backend joblib model filename */
  pythonJoblibFilename: string;
  /** SHA-256 of the mobile JSON model artifact */
  expectedJsonSha256: string;
  /** Exact byte size of the mobile JSON model artifact */
  expectedJsonBytes: number;
  /** Verified max absolute probability difference vs scikit-learn */
  verifiedJsonParityDiff: number;
  /** Zero-leakage Leave-One-Person-Out (9 unseen physical people) metrics */
  zeroLeakageLopoMetrics: {
    logregJsonTflite: Rehab246LopoMetrics;
    bestPython: Rehab246LopoMetrics & { model: string };
  };
  /** Original REHAB24-6 paper annotations (Černek, Sedmidubský, Budíková, SISAP 2024) */
  paperAnnotation: Rehab246PaperAnnotation;
}

/**
 * Authoritative configuration for the RehabIQ REHAB24-6 Biomechanical Correctness Models (v1).
 * Derived directly from `model/rehab24_6_v1/deployment_manifest.json` and the original
 * REHAB24-6 paper:
 *   Černek, A., Sedmidubský, J., & Budíková, P. (2024).
 *   "REHAB24-6: Physical Therapy Dataset for Analyzing Pose Estimation Methods." SISAP 2024.
 *
 * IMPORTANT:
 * - Input poses follow COCO-17 ordering, hip-centered (+y downward), torso-normalized.
 * - Feature extraction computes 80 biomechanical channels per valid frame (36 static + 36 start-frame
 *   deltas + 8 temporal velocities) and aggregates valid frames into an 882-dim phase-aware summary.
 * - Classification threshold is strictly 0.5 (correct >= 0.5, incorrect < 0.5).
 * - This is a non-diagnostic research estimate; clinical rules remain therapist-governed.
 */
export const REHAB246_MODEL_CONFIG = {
  MODEL_NAME: 'RehabIQ REHAB24-6 Biomechanical Correctness Classifier',
  MODEL_VERSION: 'rehab24_6_biomech_v1',
  DATASET: 'REHAB24-6 (Černek et al., SISAP 2024 — 9 physical participants, 1,158 sequences)',
  MANIFEST_FILENAME: 'deployment_manifest.json',
  MANIFEST_SHA256:
    '45a781f33b734f56c184a5a2d8188d5741dbe964012bb3436a444e375f2968d5',
  PAPER_CITATION:
    'Černek, A., Sedmidubský, J., & Budíková, P. (2024). REHAB24-6: Physical Therapy Dataset for Analyzing Pose Estimation Methods (SISAP 2024, Zenodo).',
  PAPER_ORIGINAL_FPS: 30,
  PAPER_CAMERAS: ['Camera17 (Horizontal, wide FoV)', 'Camera18 (Vertical, narrow FoV)'] as const,
  PAPER_MOCAP_MARKERS: 41,
  PAPER_MOCAP_JOINTS: 26,

  // Deployed input/output contract (from deployment_manifest.json)
  NUM_JOINTS: 17,
  JOINT_ORDER_SPEC: 'COCO-17 (hip-centered, +y downward)',
  CHANNELS_PER_JOINT: 4,
  CHANNELS: ['x', 'y', 'z', 'visibility'] as const,
  SEQUENCE_LENGTH: 144,
  TARGET_FPS: 25,
  BIOMECH_FEATURE_DIM: 80,
  TABULAR_SUMMARY_DIM: 882,
  MIN_VALID_FRAMES_FOR_INFERENCE: 15,
  CLASSIFICATION_THRESHOLD: 0.5,
  CLINICAL_CERTIFICATION: false,
} as const;

/**
 * Exact COCO-17 17-joint ordering expected by the REHAB24-6 biomechanical feature extractor.
 */
export const REHAB246_17_JOINT_ORDER: readonly Joint17Name[] = [
  'nose', // 0
  'left_eye', // 1
  'right_eye', // 2
  'left_ear', // 3
  'right_ear', // 4
  'left_shoulder', // 5
  'right_shoulder', // 6
  'left_elbow', // 7
  'right_elbow', // 8
  'left_wrist', // 9
  'right_wrist', // 10
  'left_hip', // 11
  'right_hip', // 12
  'left_knee', // 13
  'right_knee', // 14
  'left_ankle', // 15
  'right_ankle', // 16
] as const;

/**
 * Exact COCO-17 left/right swap indices matching `rehab24_6_biomechanics.py`.
 */
export const REHAB246_COCO17_SWAP: readonly number[] = [
  0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15,
] as const;

/**
 * Exact three deployed REHAB24-6 exercises mapped to RehabIQ FIXED_12_EXERCISES and
 * original REHAB24-6 paper codes (Ex4, Ex5, Ex6).
 */
export const REHAB246_EXERCISES_BY_KEY: Readonly<
  Record<Rehab246ExerciseKey, Rehab246ExerciseMapping>
> = {
  Leg_Abduction: {
    rehab246Index: 0,
    exerciseKey: 'Leg_Abduction',
    appExerciseId: 6,
    displayName: 'Leg Abduction',
    mobileJsonFilename: 'Leg_Abduction_biomech_logreg.json',
    tfliteFilename: 'Leg_Abduction_biomech_logreg.tflite',
    pythonJoblibFilename: 'Leg_Abduction_biomech_extratrees.joblib',
    expectedJsonSha256:
      'ac7a96b4e749ff8e91f1e73477ea932c7778a4d853ff46f9d5d48da82f3925ff',
    expectedJsonBytes: 56867,
    verifiedJsonParityDiff: 1.185170128703561e-8,
    zeroLeakageLopoMetrics: {
      logregJsonTflite: {
        acc: 0.7404761904761905,
        bacc: 0.7291666666666667,
        macro_f1: 0.731449924034,
        roc_auc: 0.7892129629629631,
        mean_person_auc: 0.7936213810555915,
      },
      bestPython: {
        model: 'ExtraTrees',
        acc: 0.7595238095238095,
        bacc: 0.7409722222222223,
        macro_f1: 0.7453766229089009,
        roc_auc: 0.8396759259259259,
        mean_person_auc: 0.8533577035916218,
      },
    },
    paperAnnotation: {
      paperExerciseCode: 'Ex4',
      paperExerciseName: 'Leg abduction',
      paperExecutionDefinitionEn:
        'Sideway raising of the straightened leg in the coronal plane while keeping the trunk upright and pelvis level.',
      paperExecutionDefinitionUr:
        'سیدھی ٹانگ کو سائیڈ کی طرف اوپر اٹھانا جبکہ دھڑ سیدھا اور کولہے برابر رہیں۔',
      paperCameraViews: ['Frontal', 'Half-profile'],
      unilateralLegFreedom: true,
      monitoredBiomechanicalAngles: [
        'Leg elevation / abduction angle (from vertical)',
        'Lifting knee extension angle (straight leg)',
        'Trunk lateral inclination angle',
        'Pelvic horizontal tilt angle',
        'Inter-leg abduction angle & coronal plane deviation',
      ],
      paperMistakeCategories: [
        {
          code: 'REHAB246_EX4_KNEE_FLEXION',
          labelEn: 'Bending the lifting knee instead of keeping the leg straight',
          labelUr: 'ٹانگ سیدھی رکھنے کے بجائے اٹھاتے ہوئے گھٹنا موڑنا',
        },
        {
          code: 'REHAB246_EX4_TRUNK_TILT',
          labelEn: 'Unwanted lateral torso tilt away from the lifting leg',
          labelUr: 'ٹانگ اٹھاتے وقت دھڑ کو مخالف طرف جھکانا',
        },
        {
          code: 'REHAB246_EX4_PELVIC_TILT',
          labelEn: 'Pelvic hiking or drop losing frontal-plane stability',
          labelUr: 'کولہے کا غیر متوازن اوپر نیچے ہونا',
        },
        {
          code: 'REHAB246_EX4_INSUFFICIENT_ELEVATION',
          labelEn: 'Insufficient sideways leg elevation range of motion',
          labelUr: 'ٹانگ کو سائیڈ میں مقررہ حد سے کم اٹھانا',
        },
      ],
      annotationContract:
        'Physiotherapist-segmented repetitions (Segmentation.csv) with binary correctness labels (correct vs. incorrect) across Camera17 & Camera18.',
    },
  },
  Squat: {
    rehab246Index: 1,
    exerciseKey: 'Squat',
    appExerciseId: 7,
    displayName: 'Squat',
    mobileJsonFilename: 'Squat_biomech_logreg.json',
    tfliteFilename: 'Squat_biomech_logreg.tflite',
    pythonJoblibFilename: 'Squat_biomech_logreg.joblib',
    expectedJsonSha256:
      'a119d50d45e0b9c306de2c6dddd7b62a0a8d3acfd9efaba5464bba43151312d5',
    expectedJsonBytes: 56710,
    verifiedJsonParityDiff: 1.2057306708612714e-8,
    zeroLeakageLopoMetrics: {
      logregJsonTflite: {
        acc: 0.7384615384615385,
        bacc: 0.7047651088818204,
        macro_f1: 0.7010281385281385,
        roc_auc: 0.7991191583068266,
        mean_person_auc: 0.8718071235228099,
      },
      bestPython: {
        model: 'LogReg_L2',
        acc: 0.7384615384615385,
        bacc: 0.7047651088818204,
        macro_f1: 0.7010281385281385,
        roc_auc: 0.7991191583068266,
        mean_person_auc: 0.8718071235228099,
      },
    },
    paperAnnotation: {
      paperExerciseCode: 'Ex6',
      paperExerciseName: 'Squats',
      paperExecutionDefinitionEn:
        'Lowering the body by symmetrically flexing both hips and knees while keeping the torso upright and knees aligned over toes.',
      paperExecutionDefinitionUr:
        'دھڑ کو سیدھا اور گھٹنوں کو پنجوں کی سیدھ میں رکھتے ہوئے دونوں کولہوں اور گھٹنوں کو برابر موڑ کر نیچے بیٹھنا۔',
      paperCameraViews: ['Frontal', 'Side', 'Half-profile'],
      unilateralLegFreedom: false,
      monitoredBiomechanicalAngles: [
        'Bilateral knee flexion angle (left & right)',
        'Hip flexion angle (shoulder-hip-knee)',
        'Trunk forward/lateral inclination angle',
        'Medial knee valgus alignment proxy',
        'Left-right knee & hip symmetry',
      ],
      paperMistakeCategories: [
        {
          code: 'REHAB246_EX6_INSUFFICIENT_DEPTH',
          labelEn: 'Insufficient squat depth (incomplete knee/hip flexion)',
          labelUr: 'اسکواٹ میں مطلوبہ گہرائی تک نیچے نہ جانا',
        },
        {
          code: 'REHAB246_EX6_TRUNK_LEAN',
          labelEn: 'Excessive forward torso lean during descent',
          labelUr: 'نیچے بیٹھتے وقت دھڑ کا زیادہ آگے جھکنا',
        },
        {
          code: 'REHAB246_EX6_KNEE_VALGUS',
          labelEn: 'Inward knee collapse (medial knee valgus)',
          labelUr: 'گھٹنوں کا اندر کی طرف جھک جانا',
        },
        {
          code: 'REHAB246_EX6_ASYMMETRY',
          labelEn: 'Asymmetric weight shift or uneven left/right knee flexion',
          labelUr: 'دونوں ٹانگوں پر غیر مساوی وزن یا گھٹنوں کا عدم توازن',
        },
      ],
      annotationContract:
        'Physiotherapist-segmented repetitions (Segmentation.csv) with binary correctness labels (correct vs. incorrect) across Camera17 & Camera18.',
    },
  },
  Forward_Lunge: {
    rehab246Index: 2,
    exerciseKey: 'Forward_Lunge',
    appExerciseId: 9,
    displayName: 'Forward Lunge',
    mobileJsonFilename: 'Forward_Lunge_biomech_logreg.json',
    tfliteFilename: 'Forward_Lunge_biomech_logreg.tflite',
    pythonJoblibFilename: 'Forward_Lunge_biomech_logreg.joblib',
    expectedJsonSha256:
      '69dde0e3ce12e25a37cc048470b1f5a4c1e9816000c7dd81e548a9573094cc31',
    expectedJsonBytes: 56718,
    verifiedJsonParityDiff: 1.2964013196281599e-8,
    zeroLeakageLopoMetrics: {
      logregJsonTflite: {
        acc: 0.6551724137931034,
        bacc: 0.6496394230769231,
        macro_f1: 0.650075414781297,
        roc_auc: 0.7360443376068377,
        mean_person_auc: 0.8741200466200467,
      },
      bestPython: {
        model: 'LogReg_L2',
        acc: 0.6551724137931034,
        bacc: 0.6496394230769231,
        macro_f1: 0.650075414781297,
        roc_auc: 0.7360443376068377,
        mean_person_auc: 0.8741200466200467,
      },
    },
    paperAnnotation: {
      paperExerciseCode: 'Ex5',
      paperExerciseName: 'Leg lunge',
      paperExecutionDefinitionEn:
        'Pushing the knee of the back leg down toward the floor while maintaining a right angle (~90°) at the front knee and an upright torso.',
      paperExecutionDefinitionUr:
        'سامنے والے گھٹنے کو تقریباً 90 درجے پر رکھتے ہوئے پچھلی ٹانگ کے گھٹنے کو نیچے لے جانا جبکہ دھڑ سیدھا رہے۔',
      paperCameraViews: ['Side', 'Half-profile'],
      unilateralLegFreedom: true,
      monitoredBiomechanicalAngles: [
        'Front knee flexion angle (target ~90° right angle)',
        'Back knee flexion & lowering depth angle',
        'Trunk sagittal/lateral inclination angle',
        'Front knee-over-ankle tracking alignment',
        'Inter-ankle stride spread distance',
      ],
      paperMistakeCategories: [
        {
          code: 'REHAB246_EX5_FRONT_KNEE_ANGLE',
          labelEn: 'Improper front knee angle (not maintaining ~90° right angle or pushing past toes)',
          labelUr: 'سامنے والے گھٹنے کا 90 درجے پر نہ رہنا یا پنجوں سے آگے نکلنا',
        },
        {
          code: 'REHAB246_EX5_BACK_KNEE_DEPTH',
          labelEn: 'Insufficient lowering depth of the back knee',
          labelUr: 'پچھلے گھٹنے کو مناسب گہرائی تک نیچے نہ لے جانا',
        },
        {
          code: 'REHAB246_EX5_TRUNK_LEAN',
          labelEn: 'Excessive forward torso lean or postural imbalance',
          labelUr: 'دھڑ کا زیادہ آگے جھکنا یا توازن کھونا',
        },
        {
          code: 'REHAB246_EX5_STANCE_DISTANCE',
          labelEn: 'Improper foot stride distance restricting balanced knee alignment',
          labelUr: 'دونوں پاؤں کا غیر مناسب فاصلہ',
        },
      ],
      annotationContract:
        'Physiotherapist-segmented repetitions (Segmentation.csv) with binary correctness labels (correct vs. incorrect) across Camera17 & Camera18.',
    },
  },
};

export const REHAB246_EXERCISES_BY_APP_ID: Readonly<
  Record<number, Rehab246ExerciseMapping>
> = {
  6: REHAB246_EXERCISES_BY_KEY.Leg_Abduction,
  7: REHAB246_EXERCISES_BY_KEY.Squat,
  9: REHAB246_EXERCISES_BY_KEY.Forward_Lunge,
};

export const REHAB246_EXERCISES_BY_PAPER_CODE: Readonly<
  Record<Rehab246PaperExerciseCode, Rehab246ExerciseMapping>
> = {
  Ex4: REHAB246_EXERCISES_BY_KEY.Leg_Abduction,
  Ex5: REHAB246_EXERCISES_BY_KEY.Forward_Lunge,
  Ex6: REHAB246_EXERCISES_BY_KEY.Squat,
};

export function getRehab246ExerciseByAppId(
  appExerciseId: number,
): Rehab246ExerciseMapping | null {
  if (!Number.isInteger(appExerciseId)) {
    return null;
  }
  return REHAB246_EXERCISES_BY_APP_ID[appExerciseId] ?? null;
}

export function getRehab246ExerciseByKey(
  key: string,
): Rehab246ExerciseMapping | null {
  if (
    key === 'Leg_Abduction' ||
    key === 'Squat' ||
    key === 'Forward_Lunge'
  ) {
    return REHAB246_EXERCISES_BY_KEY[key];
  }
  return null;
}

export function getRehab246ExerciseByPaperCode(
  code: string,
): Rehab246ExerciseMapping | null {
  if (code === 'Ex4' || code === 'Ex5' || code === 'Ex6') {
    return REHAB246_EXERCISES_BY_PAPER_CODE[code];
  }
  return null;
}

export function isExerciseSupportedByRehab246Model(
  appExerciseId: number,
): boolean {
  return getRehab246ExerciseByAppId(appExerciseId) !== null;
}
