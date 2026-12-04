import { Joint17Name } from '../../types';
import { MobiPhysioExerciseKey } from './mobiphysioModelConfig';

export type MobiPhysioPaperExerciseCode = 'E01' | 'E03' | 'E05' | 'E07' | 'E08';

export type MobiPhysioEaaqItemKey =
  | 'PF1'
  | 'PF2'
  | 'PF3'
  | 'PF4'
  | 'CF1'
  | 'CF2'
  | 'CF3';

export interface MobiPhysioTargetAngleSpec {
  key: string;
  labelEn: string;
  labelUr: string;
  shortLabelEn: string;
  /** Joint landmark where the live angle callout badge is anchored on the skeleton SVG */
  anchorJointLeft: Joint17Name;
  anchorJointRight: Joint17Name;
  targetMinDeg: number;
  targetMaxDeg: number;
  targetIdealDeg: number;
}

export interface MobiPhysioPhysioGuidelineStep {
  phase: 'SETUP' | 'START' | 'PEAK' | 'RETURN' | 'BREATHING';
  titleEn: string;
  titleUr: string;
  instructionEn: string;
  instructionUr: string;
}

export interface MobiPhysioPaperAnnotation {
  paperExerciseCode: MobiPhysioPaperExerciseCode;
  paperExerciseName: string;
  datasetCitation: string;
  datasetDoi: string;
  posturePosition: 'standing' | 'supine';
  recommendedCameraViewEn: string;
  recommendedCameraViewUr: string;
  /** Original MobiPhysio EAAQ Primary Factor focus (4 items: tempo, completion, ROM, basic path) */
  eaaqPrimaryFactorsEn: string[];
  eaaqPrimaryFactorsUr: string[];
  /** Original MobiPhysio EAAQ Control Factor focus (3 items: posture, alignment, smoothness/anti-compensation) */
  eaaqControlFactorsEn: string[];
  eaaqControlFactorsUr: string[];
  /** Step-by-step physiotherapist instructions guiding the patient throughout the movement */
  physiotherapistGuidelines: MobiPhysioPhysioGuidelineStep[];
  /** Clinical safety & stop-rule note */
  safetyNoteEn: string;
  safetyNoteUr: string;
  /** Target angles rendered live on the MediaPipe/COCO-17 skeleton overlay */
  targetAngleSpecs: MobiPhysioTargetAngleSpec[];
}

export interface MobiPhysioV2ExerciseMapping {
  appExerciseId: number;
  onnxExerciseId: 0 | 1 | 2 | 3 | 4;
  exerciseKey: MobiPhysioExerciseKey;
  paperExerciseCode: MobiPhysioPaperExerciseCode;
  displayNameEn: string;
  displayNameUr: string;
  classifierType: 'StandardScaler+LogisticRegression' | 'StandardScaler+RBF_SVC';
  regressorType: 'StandardScaler+Ridge' | 'StandardScaler+RBF_SVR';
  classificationCutoffEaaq: number;
  lopoMetrics: {
    rocAuc: number;
    meanPersonAuc: number;
    balancedAcc: number;
    accuracy: number;
    macroF1: number;
    regMae: number;
    regMaeGainVsBaseline: number;
    regSpearmanRho: number;
  };
  paperAnnotation: MobiPhysioPaperAnnotation;
}

export const MOBIPHYSIO_V2_CITATION =
  'Iqbal, M. T. B., Mostafa, M., et al. (2026). MobiPhysio: A 2D Video Dataset of Physiotherapy Exercises for AI-Driven Assessment and Monitoring. Data in Brief (Elsevier).';

export const MOBIPHYSIO_V2_DOI = 'doi:10.7910/DVN/XSI0QN';

export const MOBIPHYSIO_V2_MODEL_CONFIG = {
  MODEL_NAME: 'RehabIQ MobiPhysio v2 Biomechanical Classifier & EAAQ Scorer',
  MODEL_VERSION: 'mobiphysio_biomech_v2',
  DATASET: 'MobiPhysio v1.1 (992 Drive recordings: 550 scored P01-P24 + 442 Phase-2 experts)',
  SEQUENCE_LENGTH: 144,
  MIN_VALID_FRAMES_FOR_INFERENCE: 18,
  NUM_JOINTS: 17,
  CHANNELS_PER_JOINT: 4,
  BASE_FEATURE_DIM: 486,
  CLASSIFICATION_THRESHOLD: 0.5,
  DEPTH_Z_REQUIRED: false,
  CLINICAL_CERTIFICATION: false,
} as const;

export const MOBIPHYSIO_V2_EXERCISES_BY_APP_ID: Readonly<
  Record<number, MobiPhysioV2ExerciseMapping>
> = {
  1: {
    appExerciseId: 1,
    onnxExerciseId: 2,
    exerciseKey: 'Shoulder_Abduction',
    paperExerciseCode: 'E01',
    displayNameEn: 'Shoulder Abduction',
    displayNameUr: 'کندھے کو سائیڈ سے اوپر اٹھانا',
    classifierType: 'StandardScaler+RBF_SVC',
    regressorType: 'StandardScaler+RBF_SVR',
    classificationCutoffEaaq: 80,
    lopoMetrics: {
      rocAuc: 0.668,
      meanPersonAuc: 0.674,
      balancedAcc: 0.659,
      accuracy: 0.664,
      macroF1: 0.668,
      regMae: 9.27,
      regMaeGainVsBaseline: 0.33,
      regSpearmanRho: 0.177,
    },
    paperAnnotation: {
      paperExerciseCode: 'E01',
      paperExerciseName: 'Abduction',
      datasetCitation: MOBIPHYSIO_V2_CITATION,
      datasetDoi: MOBIPHYSIO_V2_DOI,
      posturePosition: 'standing',
      recommendedCameraViewEn:
        'Stand upright facing the front camera (2m away) with full upper body and arms visible.',
      recommendedCameraViewUr:
        'سامنے والے کیمرے کے رخ 2 میٹر دور سیدھے کھڑے ہوں تاکہ اوپری جسم اور دونوں بازو واضح ہوں۔',
      eaaqPrimaryFactorsEn: [
        'PF1: Initiate smooth coronal sideways arm abduction from neutral side rest.',
        'PF2: Maintain steady controlled tempo (~2s raise, 1s peak hold, 2s lower).',
        'PF3: Complete full prescribed repetitions without rushing or cutting reps short.',
        'PF4: Achieve target shoulder abduction angle (~90°–150° within pain-free range).',
      ],
      eaaqPrimaryFactorsUr: [
        'PF1: پہلو سے سائیڈ کی طرف ہموار حرکت شروع کریں۔',
        'PF2: متوازن رفتار برقرار رکھیں (2 سیکنڈ اوپر، 1 سیکنڈ وقفہ، 2 سیکنڈ نیچے)۔',
        'PF3: جلد بازی کیے بغیر مقررہ تمام ریپیٹیشنز مکمل کریں۔',
        'PF4: بغیر درد کے کندھے کا ہدف زاویہ (90° تا 150°) حاصل کریں۔',
      ],
      eaaqControlFactorsEn: [
        'CF1: Keep elbow straight (~165°–180°) throughout the arc without bending.',
        'CF2: Keep torso strictly upright — avoid leaning away to compensate.',
        'CF3: Relax upper trapezius — do not hike or shrug shoulder toward ear.',
      ],
      eaaqControlFactorsUr: [
        'CF1: پوری حرکت میں کہنی سیدھی (165°–180°) رکھیں۔',
        'CF2: دھڑ کو بالکل سیدھا رکھیں اور سائیڈ میں مت جھکیں۔',
        'CF3: کندھے کو کان کی طرف اوپر مت کھینچیں۔',
      ],
      physiotherapistGuidelines: [
        {
          phase: 'SETUP',
          titleEn: 'Standing Alignment',
          titleUr: 'سیدھے کھڑے ہونے کی پوزیشن',
          instructionEn:
            'Stand tall facing the camera, feet shoulder-width apart, arms relaxed at your sides, thumbs pointing forward.',
          instructionUr:
            'کیمرے کے سامنے سیدھے کھڑے ہوں، پاؤں کندھوں کے برابر، بازو پہلو میں اور انگوٹھے آگے رکھیں۔',
        },
        {
          phase: 'START',
          titleEn: 'Controlled Sideways Lift',
          titleUr: 'آہستہ سائیڈ سے اٹھانا',
          instructionEn:
            'Inhale and raise your straightened arm smoothly out to the side in the plane of your body (2 seconds).',
          instructionUr:
            'سانس لیں اور سیدھے بازو کو جسم کی سیدھ میں آہستہ سائیڈ سے اوپر اٹھائیں (2 سیکنڈ)۔',
        },
        {
          phase: 'PEAK',
          titleEn: 'Shoulder-Level Peak Hold',
          titleUr: 'اونچائی پر کنٹرولڈ توقف',
          instructionEn:
            'Pause for 1 second at your prescribed target height without shrugging your shoulder or leaning sideways.',
          instructionUr:
            'کندھے کو اچکائے یا جسم جھکائے بغیر تجویز کردہ اونچائی پر 1 سیکنڈ رکیں۔',
        },
        {
          phase: 'RETURN',
          titleEn: 'Slow Eccentric Lowering',
          titleUr: 'آہستہ واپس نیچے لانا',
          instructionEn:
            'Exhale and lower your arm slowly back to your side (2–3 seconds) — never let it drop with gravity.',
          instructionUr:
            'سانس چھوڑتے ہوئے بازو کو 2 سے 3 سیکنڈ میں قابو کے ساتھ نیچے لائیں، گرنے مت دیں۔',
        },
      ],
      safetyNoteEn:
        'Stop immediately if you feel sharp shoulder pinching (impingement) above 90°.',
      safetyNoteUr:
        'اگر 90 درجے سے اوپر کندھے میں تیز چبھن یا درد ہو تو فوراً رک جائیں۔',
      targetAngleSpecs: [
        {
          key: 'shoulder_abduction',
          labelEn: 'Shoulder Abduction',
          labelUr: 'کندھے کا زاویہ',
          shortLabelEn: 'SH',
          anchorJointLeft: 'left_shoulder',
          anchorJointRight: 'right_shoulder',
          targetMinDeg: 85,
          targetMaxDeg: 165,
          targetIdealDeg: 90,
        },
        {
          key: 'elbow_extension',
          labelEn: 'Elbow Straight',
          labelUr: 'کہنی سیدھی',
          shortLabelEn: 'EL',
          anchorJointLeft: 'left_elbow',
          anchorJointRight: 'right_elbow',
          targetMinDeg: 155,
          targetMaxDeg: 180,
          targetIdealDeg: 175,
        },
      ],
    },
  },
  2: {
    appExerciseId: 2,
    onnxExerciseId: 4,
    exerciseKey: 'Shoulder_External_Rotation',
    paperExerciseCode: 'E03',
    displayNameEn: 'Shoulder External Rotation',
    displayNameUr: 'کندھے کی بیرونی گردش',
    classifierType: 'StandardScaler+RBF_SVC',
    regressorType: 'StandardScaler+RBF_SVR',
    classificationCutoffEaaq: 80,
    lopoMetrics: {
      rocAuc: 0.709,
      meanPersonAuc: 0.709,
      balancedAcc: 0.684,
      accuracy: 0.736,
      macroF1: 0.695,
      regMae: 9.56,
      regMaeGainVsBaseline: 0.56,
      regSpearmanRho: 0.215,
    },
    paperAnnotation: {
      paperExerciseCode: 'E03',
      paperExerciseName: 'Lateral Rotation',
      datasetCitation: MOBIPHYSIO_V2_CITATION,
      datasetDoi: MOBIPHYSIO_V2_DOI,
      posturePosition: 'standing',
      recommendedCameraViewEn:
        'Stand upright facing the front camera so upper arm, 90° bent elbow, and outward forearm arc are clearly visible.',
      recommendedCameraViewUr:
        'کیمرے کے سامنے سیدھے کھڑے ہوں تاکہ اوپری بازو، 90 درجے مڑی ہوئی کہنی اور کلائی کی بیرونی حرکت واضح نظر آئے۔',
      eaaqPrimaryFactorsEn: [
        'PF1: Begin with elbow bent at 90° and forearm pointing forward in front of abdomen.',
        'PF2: Rotate forearm smoothly outward in a controlled horizontal arc (~2s out, 1s hold, 2s in).',
        'PF3: Complete full prescribed repetitions with consistent rhythm.',
        'PF4: Achieve prescribed outward external rotation range (~45°–70° pain-free).',
      ],
      eaaqPrimaryFactorsUr: [
        'PF1: کہنی 90 درجے موڑ کر اور بازو پیٹ کے سامنے رکھ کر شروع کریں۔',
        'PF2: کلائی کو آہستہ اور متوازن رفتار سے باہر کی طرف گھمائیں۔',
        'PF3: یکساں رفتار کے ساتھ تمام مقررہ ریپیٹیشنز مکمل کریں۔',
        'PF4: بغیر درد کے 45° تا 70° بیرونی گردش حاصل کریں۔',
      ],
      eaaqControlFactorsEn: [
        'CF1: Keep elbow pinned snugly against your ribcage — do not let elbow wing outward.',
        'CF2: Hold elbow angle strictly near 90° (avoid straightening or over-flexing elbow).',
        'CF3: Keep torso and shoulders square — do not twist trunk to fake rotation.',
      ],
      eaaqControlFactorsUr: [
        'CF1: کہنی کو پسلیوں کے ساتھ جما کر رکھیں، باہر نہ نکلنے دیں۔',
        'CF2: کہنی کا زاویہ 90 درجے پر برقرار رکھیں۔',
        'CF3: دھڑ اور کندھوں کو سیدھا رکھیں، کمر کو نہ گھمائیں۔',
      ],
      physiotherapistGuidelines: [
        {
          phase: 'SETUP',
          titleEn: '90° Elbow Tuck Setup',
          titleUr: 'کہنی 90° پر پہلو سے لگانا',
          instructionEn:
            'Stand tall facing the camera. Bend your elbow to 90° and tuck it firmly against your ribs (imagine holding a folded towel under your armpit).',
          instructionUr:
            'سیدھے کھڑے ہوں، کہنی کو 90 درجے پر موڑیں اور اسے پہلو کے ساتھ جما کر رکھیں۔',
        },
        {
          phase: 'START',
          titleEn: 'Outward Rotator Cuff Sweep',
          titleUr: 'باہر کی طرف گردش',
          instructionEn:
            'Keeping your elbow glued to your side, pivot your forearm slowly outward away from your stomach (2 seconds).',
          instructionUr:
            'کہنی کو پہلو سے الگ کیے بغیر بازو کے نچلے حصے کو آہستہ باہر کی طرف گھمائیں۔',
        },
        {
          phase: 'PEAK',
          titleEn: 'End-Range Hold',
          titleUr: 'بیرونی حد پر توقف',
          instructionEn:
            'Squeeze your shoulder blade gently back and hold at comfortable outer rotation for 1 second without twisting your chest.',
          instructionUr:
            'سینے کو موڑے بغیر بیرونی حد پر 1 سیکنڈ کے لیے رکیں۔',
        },
        {
          phase: 'RETURN',
          titleEn: 'Controlled Return',
          titleUr: 'آہستہ واپسی',
          instructionEn:
            'Bring your forearm slowly back to the starting midline position (2 seconds) without snapping inward.',
          instructionUr:
            'جھٹکے کے بغیر 2 سیکنڈ میں بازو کو آہستہ واپس درمیان میں لائیں۔',
        },
      ],
      safetyNoteEn:
        'Never force rotation past anterior shoulder tightness; prioritize elbow-to-rib control over big range.',
      safetyNoteUr:
        'کندھے کے اگلے حصے میں کھنچاؤ پر زبردستی نہ کریں؛ کہنی کو پہلو کے ساتھ رکھنا زیادہ اہم ہے۔',
      targetAngleSpecs: [
        {
          key: 'external_rotation',
          labelEn: 'Outward Rotation',
          labelUr: 'بیرونی گردش',
          shortLabelEn: 'ROT',
          anchorJointLeft: 'left_wrist',
          anchorJointRight: 'right_wrist',
          targetMinDeg: 35,
          targetMaxDeg: 75,
          targetIdealDeg: 55,
        },
        {
          key: 'elbow_flexion',
          labelEn: 'Elbow 90° Lock',
          labelUr: 'کہنی 90° زاویہ',
          shortLabelEn: 'EL',
          anchorJointLeft: 'left_elbow',
          anchorJointRight: 'right_elbow',
          targetMinDeg: 75,
          targetMaxDeg: 110,
          targetIdealDeg: 90,
        },
      ],
    },
  },
  3: {
    appExerciseId: 3,
    onnxExerciseId: 3,
    exerciseKey: 'Shoulder_Circumduction',
    paperExerciseCode: 'E05',
    displayNameEn: 'Shoulder Circumduction',
    displayNameUr: 'کندھے کی گول گردش',
    classifierType: 'StandardScaler+LogisticRegression',
    regressorType: 'StandardScaler+Ridge',
    classificationCutoffEaaq: 85,
    lopoMetrics: {
      rocAuc: 0.708,
      meanPersonAuc: 0.782,
      balancedAcc: 0.627,
      accuracy: 0.627,
      macroF1: 0.626,
      regMae: 9.64,
      regMaeGainVsBaseline: 1.1,
      regSpearmanRho: 0.192,
    },
    paperAnnotation: {
      paperExerciseCode: 'E05',
      paperExerciseName: 'Circumduction',
      datasetCitation: MOBIPHYSIO_V2_CITATION,
      datasetDoi: MOBIPHYSIO_V2_DOI,
      posturePosition: 'standing',
      recommendedCameraViewEn:
        'Stand facing the front camera with generous side & overhead clearance so full 360° arm circles stay in frame.',
      recommendedCameraViewUr:
        'کیمرے کے سامنے کھڑے ہوں اور اوپر و اطراف میں کھلی جگہ رکھیں تاکہ 360° گول حرکت فریم میں رہے۔',
      eaaqPrimaryFactorsEn: [
        'PF1: Trace continuous, wide, smooth 360° circular loops around the shoulder joint.',
        'PF2: Maintain steady rhythmic angular velocity throughout each full circle.',
        'PF3: Complete all prescribed full 360° revolutions without stopping halfway.',
        'PF4: Keep circular radius consistent (round orbit rather than flat vertical oscillation).',
      ],
      eaaqPrimaryFactorsUr: [
        'PF1: کندھے کے گرد ہموار اور مکمل 360° گول دائرے بنائیں۔',
        'PF2: پورے دائرے میں یکساں اور پرسکون رفتار رکھیں۔',
        'PF3: آدھے راستے میں رکے بغیر تمام مقررہ چکر مکمل کریں۔',
        'PF4: دائرے کی گولائی برقرار رکھیں۔',
      ],
      eaaqControlFactorsEn: [
        'CF1: Keep elbow extended smoothly — let the shoulder joint lead the circle.',
        'CF2: Keep torso centered and still — avoid swaying hips or leaning sideways.',
        'CF3: Keep shoulders relaxed and level without shrugging upward.',
      ],
      eaaqControlFactorsUr: [
        'CF1: کہنی سیدھی رکھیں اور حرکت کندھے کے جوڑ سے کریں۔',
        'CF2: دھڑ کو ساکت اور درمیان میں رکھیں، جسم مت ہلائیں۔',
        'CF3: کندھوں کو ڈھیلا اور برابر رکھیں۔',
      ],
      physiotherapistGuidelines: [
        {
          phase: 'SETUP',
          titleEn: 'Balanced Stance & Clearance',
          titleUr: 'متوازن کھڑا ہونا',
          instructionEn:
            'Stand tall facing the camera with feet shoulder-width apart and clear space around your moving arm.',
          instructionUr:
            'کیمرے کے سامنے پاؤں کندھوں کے برابر رکھ کر سیدھے کھڑے ہوں اور اطراف میں کھلی جگہ رکھیں۔',
        },
        {
          phase: 'START',
          titleEn: 'Smooth Circular Initiation',
          titleUr: 'ہموار گول حرکت کا آغاز',
          instructionEn:
            'Extend your arm gently and begin tracing a smooth, controlled circle from the shoulder joint (~3 seconds per circle).',
          instructionUr:
            'بازو کو ہلکا سیدھا رکھتے ہوئے کندھے سے آہستہ گول دائرہ بنانا شروع کریں (تقریباً 3 سیکنڈ فی چکر)۔',
        },
        {
          phase: 'PEAK',
          titleEn: 'Overhead Arc Control',
          titleUr: 'اوپری حصے میں کنٹرول',
          instructionEn:
            'As your arm passes through the upper arc (180°), keep your neck relaxed and torso upright without arching back.',
          instructionUr:
            'جب بازو اوپر کے حصے (180°) سے گزرے تو گردن ڈھیلی اور کمر سیدھی رکھیں۔',
        },
        {
          phase: 'RETURN',
          titleEn: 'Complete Full 360° Loop',
          titleUr: 'مکمل 360° چکر',
          instructionEn:
            'Continue smoothly down through the back/side arc to complete a full 360° revolution before starting the next rep.',
          instructionUr:
            'آہستہ سے نیچے کی طرف لاتے ہوئے 360° کا مکمل دائرہ پورا کریں۔',
        },
      ],
      safetyNoteEn:
        'Reduce circle radius immediately if you experience clicking or painful pinching overhead.',
      safetyNoteUr:
        'اوپر کی طرف درد یا چبھن محسوس ہو تو دائرے کا سائز فوراً کم کر دیں۔',
      targetAngleSpecs: [
        {
          key: 'circumduction_sweep',
          labelEn: 'Circle Sweep',
          labelUr: 'دائرہ تکمیل',
          shortLabelEn: 'ARC',
          anchorJointLeft: 'left_shoulder',
          anchorJointRight: 'right_shoulder',
          targetMinDeg: 330,
          targetMaxDeg: 360,
          targetIdealDeg: 360,
        },
        {
          key: 'elbow_extension',
          labelEn: 'Elbow Straight',
          labelUr: 'کہنی سیدھی',
          shortLabelEn: 'EL',
          anchorJointLeft: 'left_elbow',
          anchorJointRight: 'right_elbow',
          targetMinDeg: 150,
          targetMaxDeg: 180,
          targetIdealDeg: 170,
        },
      ],
    },
  },
  5: {
    appExerciseId: 5,
    onnxExerciseId: 0,
    exerciseKey: 'Hip_Flexion',
    paperExerciseCode: 'E07',
    displayNameEn: 'Hip Flexion',
    displayNameUr: 'کولہے کو اوپر موڑنا (ہپ فلیکشن)',
    classifierType: 'StandardScaler+LogisticRegression',
    regressorType: 'StandardScaler+Ridge',
    classificationCutoffEaaq: 80,
    lopoMetrics: {
      rocAuc: 0.723,
      meanPersonAuc: 0.736,
      balancedAcc: 0.622,
      accuracy: 0.639,
      macroF1: 0.623,
      regMae: 9.07,
      regMaeGainVsBaseline: 3.39,
      regSpearmanRho: 0.622,
    },
    paperAnnotation: {
      paperExerciseCode: 'E07',
      paperExerciseName: 'Hip Joint Flexion',
      datasetCitation: MOBIPHYSIO_V2_CITATION,
      datasetDoi: MOBIPHYSIO_V2_DOI,
      posturePosition: 'supine',
      recommendedCameraViewEn:
        'MobiPhysio E07 Protocol: Lie flat on your back (supine) in side-profile to the camera with full head-to-ankle visibility (standing side-view also supported).',
      recommendedCameraViewUr:
        'موبی فزیو E07 پروٹوکول: سائیڈ رخ ہو کر سیدھے لیٹ جائیں تاکہ سر سے ٹخنے تک پورا جسم کیمرے میں واضح نظر آئے۔',
      eaaqPrimaryFactorsEn: [
        'PF1: Start lying flat with both legs extended neutrally along the mat.',
        'PF2: Raise one leg smoothly upward by flexing the hip at controlled speed (~2–3s up, 1s hold, 2–3s down).',
        'PF3: Complete full prescribed set without rushing or bouncing the heel.',
        'PF4: Reach target hip flexion angle (~65°–90° within hamstring/hip comfort).',
      ],
      eaaqPrimaryFactorsUr: [
        'PF1: چٹائی پر سیدھے لیٹ کر دونوں ٹانگیں سیدھی رکھیں۔',
        'PF2: ایک ٹانگ کو کولہے سے آہستہ اوپر اٹھائیں (2–3 سیکنڈ اوپر، 1 سیکنڈ وقفہ، 2–3 سیکنڈ نیچے)۔',
        'PF3: ایڑی کو جھٹکے دیے بغیر تمام مقررہ ریپیٹیشنز مکمل کریں۔',
        'PF4: بغیر درد کے کولہے کا ہدف زاویہ (65° تا 90°) حاصل کریں۔',
      ],
      eaaqControlFactorsEn: [
        'CF1: Keep lower back and pelvis resting flat — avoid arching or lifting your torso.',
        'CF2: Keep the resting contralateral leg relaxed and flat on the floor.',
        'CF3: Maintain steady knee control (straight-leg raise ~160°–180°, or consistent knee posture if prescribed bent).',
      ],
      eaaqControlFactorsUr: [
        'CF1: نچلی کمر اور کولہوں کو زمین پر سیدھا رکھیں، کمر کو مت اٹھائیں۔',
        'CF2: دوسری ٹانگ کو زمین پر سیدھی اور پرسکون رکھیں۔',
        'CF3: اٹھنے والی ٹانگ کے گھٹنے پر مکمل کنٹرول رکھیں۔',
      ],
      physiotherapistGuidelines: [
        {
          phase: 'SETUP',
          titleEn: 'Supine Side-Profile Setup',
          titleUr: 'سیدھے لیٹنے کی پوزیشن',
          instructionEn:
            'Lie flat on your back on a mat with the camera positioned to your side showing head, torso, hips, knees, and ankles.',
          instructionUr:
            'چٹائی پر کمر کے بل سیدھے لیٹ جائیں اور کیمرہ سائیڈ پر رکھیں تاکہ سر سے پاؤں تک پورا جسم نظر آئے۔',
        },
        {
          phase: 'START',
          titleEn: 'Controlled Hip Flexion Lift',
          titleUr: 'آہستہ ٹانگ اوپر اٹھانا',
          instructionEn:
            'Gently brace your core and lift one leg smoothly upward toward the ceiling using your hip flexors (2–3 seconds).',
          instructionUr:
            'پیٹ کے پٹھے ہلکے سے مضبوط رکھتے ہوئے ایک ٹانگ کو کولہے سے آہستہ اوپر اٹھائیں۔',
        },
        {
          phase: 'PEAK',
          titleEn: 'Pelvis-Stable Peak Hold',
          titleUr: 'اوپر کنٹرولڈ توقف',
          instructionEn:
            'Hold at your comfortable target flexion height (65°–90°) for 1 second while keeping your opposite leg and back flat.',
          instructionUr:
            'دوسری ٹانگ اور کمر کو زمین پر رکھتے ہوئے 1 سیکنڈ کے لیے اوپر رکیں۔',
        },
        {
          phase: 'RETURN',
          titleEn: 'Soft Heel Lowering',
          titleUr: 'آہستہ نیچے لانا',
          instructionEn:
            'Lower your leg slowly back to the mat (2–3 seconds) and rest briefly before lifting again.',
          instructionUr:
            '2 سے 3 سیکنڈ میں ٹانگ کو آہستہ چٹائی پر واپس لائیں، جھٹکے سے مت گرائیں۔',
        },
      ],
      safetyNoteEn:
        'Stop if you feel sharp groin pinching or radiating lower-back pain.',
      safetyNoteUr:
        'کولہے کے اندرونی حصے میں تیز چبھن یا کمر میں درد پھیلنے کی صورت میں فوراً رک جائیں۔',
      targetAngleSpecs: [
        {
          key: 'hip_flexion',
          labelEn: 'Hip Flexion',
          labelUr: 'کولہے کا زاویہ',
          shortLabelEn: 'HIP',
          anchorJointLeft: 'left_hip',
          anchorJointRight: 'right_hip',
          targetMinDeg: 60,
          targetMaxDeg: 100,
          targetIdealDeg: 85,
        },
        {
          key: 'knee_extension',
          labelEn: 'Knee Control',
          labelUr: 'گھٹنے کا زاویہ',
          shortLabelEn: 'KN',
          anchorJointLeft: 'left_knee',
          anchorJointRight: 'right_knee',
          targetMinDeg: 150,
          targetMaxDeg: 180,
          targetIdealDeg: 175,
        },
      ],
    },
  },
  10: {
    appExerciseId: 10,
    onnxExerciseId: 1,
    exerciseKey: 'Lumbar_Flexion',
    paperExerciseCode: 'E08',
    displayNameEn: 'Lumbar Flexion (Both Leg Flexion)',
    displayNameUr: 'لمبر فلیکشن (دونوں گھٹنے سینے کی طرف)',
    classifierType: 'StandardScaler+LogisticRegression',
    regressorType: 'StandardScaler+RBF_SVR',
    classificationCutoffEaaq: 85,
    lopoMetrics: {
      rocAuc: 0.691,
      meanPersonAuc: 0.764,
      balancedAcc: 0.632,
      accuracy: 0.738,
      macroF1: 0.639,
      regMae: 6.12,
      regMaeGainVsBaseline: 1.38,
      regSpearmanRho: 0.303,
    },
    paperAnnotation: {
      paperExerciseCode: 'E08',
      paperExerciseName: 'Lumbar Flexion (Both Leg Flexion)',
      datasetCitation: MOBIPHYSIO_V2_CITATION,
      datasetDoi: MOBIPHYSIO_V2_DOI,
      posturePosition: 'supine',
      recommendedCameraViewEn:
        'MobiPhysio E08 Protocol: Lie flat on your back (supine) in side-profile to the camera with shoulders, hips, knees, and ankles visible.',
      recommendedCameraViewUr:
        'موبی فزیو E08 پروٹوکول: سائیڈ رخ ہو کر چٹائی پر سیدھے لیٹ جائیں تاکہ کندھے، کولہے، گھٹنے اور ٹخنے واضح نظر آئیں۔',
      eaaqPrimaryFactorsEn: [
        'PF1: Start supine with relaxed upper back, shoulders, and head resting flat on the mat.',
        'PF2: Draw both knees smoothly together toward your chest to gently flex the lumbar spine (~2–3s in, 1–2s hold, 2–3s return).',
        'PF3: Complete full prescribed repetitions at slow, therapeutic pace.',
        'PF4: Achieve comfortable bilateral hip/lumbar flexion (~75°–110° without forcing).',
      ],
      eaaqPrimaryFactorsUr: [
        'PF1: چٹائی پر سر، کندھے اور اوپری کمر سیدھی رکھ کر لیٹ جائیں۔',
        'PF2: دونوں گھٹنوں کو ایک ساتھ آہستہ سینے کی طرف لائیں (2–3 سیکنڈ اندر، 1–2 سیکنڈ وقفہ، 2–3 سیکنڈ واپس)۔',
        'PF3: پرسکون رفتار کے ساتھ تمام مقررہ ریپیٹیشنز مکمل کریں۔',
        'PF4: بغیر زبردستی کے آرام دہ لمبر فلیکشن (75° تا 110°) حاصل کریں۔',
      ],
      eaaqControlFactorsEn: [
        'CF1: Move both legs symmetrically together — avoid pulling one knee ahead of the other.',
        'CF2: Keep head and upper shoulders relaxed on the mat — do not strain your neck upward.',
        'CF3: Return feet slowly with abdominal control without letting your lower back arch sharply.',
      ],
      eaaqControlFactorsUr: [
        'CF1: دونوں ٹانگوں کو یکساں اور ایک ساتھ حرکت دیں۔',
        'CF2: سر اور کندھوں کو زمین پر پرسکون رکھیں، گردن پر زور مت ڈالیں۔',
        'CF3: پیٹ کے کنٹرول کے ساتھ پاؤں آہستہ واپس لائیں اور کمر کو اچانک خم نہ دیں۔',
      ],
      physiotherapistGuidelines: [
        {
          phase: 'SETUP',
          titleEn: 'Supine Hook-Lying / Flat Setup',
          titleUr: 'سیدھے لیٹنے کی پوزیشن',
          instructionEn:
            'Lie flat on your back in side view to the camera with your shoulders, hips, and knees aligned comfortably on the mat.',
          instructionUr:
            'کیمرے کے سائیڈ رخ چٹائی پر کمر کے بل سیدھے لیٹ جائیں اور کندھے و کولہے پرسکون رکھیں۔',
        },
        {
          phase: 'START',
          titleEn: 'Bilateral Double-Knee Pull',
          titleUr: 'دونوں گھٹنے سینے کی طرف لانا',
          instructionEn:
            'Exhale gently and draw both knees smoothly together toward your chest to mobilize the lower spine.',
          instructionUr:
            'آہستہ سانس چھوڑتے ہوئے دونوں گھٹنوں کو ایک ساتھ سینے کی طرف لائیں۔',
        },
        {
          phase: 'PEAK',
          titleEn: 'Gentle Lumbar Stretch Hold',
          titleUr: 'کمر کی نرمی سے توقف',
          instructionEn:
            'Hold gently at your comfortable lumbar flexion stretch for 1–2 seconds while keeping your head and neck relaxed.',
          instructionUr:
            'سر اور گردن کو ڈھیلا رکھتے ہوئے 1 سے 2 سیکنڈ آرام دہ حد پر رکیں۔',
        },
        {
          phase: 'RETURN',
          titleEn: 'Controlled Lowering',
          titleUr: 'آہستہ واپسی',
          instructionEn:
            'Inhale and lower both legs smoothly back to the starting position without dropping your feet.',
          instructionUr:
            'سانس لیتے ہوئے دونوں ٹانگوں کو آہستہ اور قابو کے ساتھ واپس ابتدائی پوزیشن پر لائیں۔',
        },
      ],
      safetyNoteEn:
        'Never bounce into lumbar flexion; stop immediately if you feel sharp sciatic or lower-back pain.',
      safetyNoteUr:
        'کمر کو جھٹکے سے مت موڑیں؛ اگر کمر یا ٹانگ میں تیز درد محسوس ہو تو فوراً رک جائیں۔',
      targetAngleSpecs: [
        {
          key: 'lumbar_hip_flexion',
          labelEn: 'Lumbar / Hip Flexion',
          labelUr: 'لمبر فلیکشن',
          shortLabelEn: 'LUM',
          anchorJointLeft: 'left_hip',
          anchorJointRight: 'right_hip',
          targetMinDeg: 55,
          targetMaxDeg: 115,
          targetIdealDeg: 85,
        },
        {
          key: 'knee_flexion',
          labelEn: 'Knee Tuck',
          labelUr: 'گھٹنے کا موڑ',
          shortLabelEn: 'KN',
          anchorJointLeft: 'left_knee',
          anchorJointRight: 'right_knee',
          targetMinDeg: 45,
          targetMaxDeg: 120,
          targetIdealDeg: 80,
        },
      ],
    },
  },
};

export function getMobiPhysioV2ExerciseByAppId(
  appExerciseId: number,
): MobiPhysioV2ExerciseMapping | null {
  if (!Number.isInteger(appExerciseId)) {
    return null;
  }
  return MOBIPHYSIO_V2_EXERCISES_BY_APP_ID[appExerciseId] ?? null;
}

export function getMobiPhysioV2ExerciseByKey(
  key: string,
): MobiPhysioV2ExerciseMapping | null {
  const all = Object.values(MOBIPHYSIO_V2_EXERCISES_BY_APP_ID);
  return all.find(m => m.exerciseKey === key) ?? null;
}

export function isExerciseSupportedByMobiPhysioV2(appExerciseId: number): boolean {
  return getMobiPhysioV2ExerciseByAppId(appExerciseId) !== null;
}
