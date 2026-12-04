import { SupportedLanguage } from '../types';

export interface ExerciseCoachingGuide {
  exerciseId: number;
  nameEn: string;
  nameUr: string;
  clinicalAliasEn?: string;
  clinicalAliasUr?: string;
  preparation: {
    startingPositionEn: string;
    startingPositionUr: string;
    postureEn: string;
    postureUr: string;
    cameraSetupEn: string;
    cameraSetupUr: string;
    safetyRangeEn: string;
    safetyRangeUr: string;
    introSpeechEn: string;
    introSpeechUr: string;
  };
  movement: {
    startCueEn: string;
    startCueUr: string;
    inflectionCueEn: string;
    inflectionCueUr: string;
    returnCueEn: string;
    returnCueUr: string;
    cadenceGuidanceEn: string;
    cadenceGuidanceUr: string;
  };
  corrections: {
    insufficientRangeEn: string;
    insufficientRangeUr: string;
    excessiveTrunkLeanEn: string;
    excessiveTrunkLeanUr: string;
    asymmetricMovementEn: string;
    asymmetricMovementUr: string;
    specificCorrectionEn: string;
    specificCorrectionUr: string;
    fastPaceEn: string;
    fastPaceUr: string;
  };
  completion: {
    congratulationsEn: string;
    congratulationsUr: string;
    summaryAdviceEn: string;
    summaryAdviceUr: string;
    transitionEn: string;
    transitionUr: string;
  };
}

export const EXERCISE_COACHING_GUIDES: Record<number, ExerciseCoachingGuide> = {
  // 1. Shoulder Abduction
  1: {
    exerciseId: 1,
    nameEn: 'Shoulder Abduction',
    nameUr: 'شولڈر ایبڈکشن (کندھے کو سائیڈ سے اوپر اٹھانا)',
    preparation: {
      startingPositionEn: 'Stand upright facing the camera with your arms resting comfortably at your sides.',
      startingPositionUr: 'کیمرے کے سامنے سیدھے کھڑے ہوں اور دونوں بازو اپنے پہلو میں آرام سے رکھیں۔',
      postureEn: 'Keep your chest open, shoulders relaxed, and abdominal muscles gently engaged.',
      postureUr: 'سینہ تان کر رکھیں، کندھوں کو ڈھیلا اور پیٹ کے پٹھے متوازن رکھیں۔',
      cameraSetupEn: 'Place camera around chest height about 2 metres away so both arms and shoulders are visible.',
      cameraSetupUr: 'کیمرہ سینے کی اونچائی پر تقریباً 2 میٹر دور رکھیں تاکہ دونوں بازو اور کندھے واضح نظر آئیں۔',
      safetyRangeEn: 'Lift your arm only to shoulder height, within a comfortable pain-free range.',
      safetyRangeUr: 'بازو کو صرف کندھے کی اونچائی تک بغیر درد کی حد میں اٹھائیں۔',
      introSpeechEn: 'Welcome! For Shoulder Abduction, stand upright facing me. Raise your arm smoothly sideways to shoulder height.',
      introSpeechUr: 'خوش آمدید! شولڈر ایبڈکشن کے لیے کیمرے کے سامنے سیدھے کھڑے ہوں۔ اپنا بازو سائیڈ سے کندھے کی اونچائی تک اٹھائیں۔',
    },
    movement: {
      startCueEn: 'Slowly raise your arm sideways.',
      startCueUr: 'آہستہ آہستہ اپنا بازو سائیڈ سے اوپر اٹھائیں۔',
      inflectionCueEn: 'Good height. Hold steady for a moment.',
      inflectionCueUr: 'بہت اچھا! ایک لمحے کے لیے اس اونچائی پر ٹھہریں۔',
      returnCueEn: 'Lower your arm slowly with control.',
      returnCueUr: 'قابو کے ساتھ بازو کو آہستہ سے واپس نیچے لائیں۔',
      cadenceGuidanceEn: 'Take 2 seconds to lift and 2 seconds to lower.',
      cadenceGuidanceUr: 'دو سیکنڈ اوپر لے جانے اور دو سیکنڈ نیچے لانے میں لگائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Try raising your arm a little higher toward shoulder level if comfortable.',
      insufficientRangeUr: 'اگر آسانی ہو تو بازو کو تھوڑا سا اور اونچا کندھے کی سطح تک لانے کی کوشش کریں۔',
      excessiveTrunkLeanEn: 'Keep your trunk vertical. Avoid leaning your body sideways as your arm lifts.',
      excessiveTrunkLeanUr: 'اپنے دھڑ کو سیدھا رکھیں۔ بازو اٹھاتے وقت جسم کو ایک طرف مت جھکائیں۔',
      asymmetricMovementEn: 'Keep both shoulders level without hiking one side.',
      asymmetricMovementUr: 'دونوں کندھوں کو برابر رکھیں، ایک کندھے کو اوپر نہ کھینچیں۔',
      specificCorrectionEn: 'Relax your neck muscles and avoid shrugging your shoulder upward.',
      specificCorrectionUr: 'گردن کے پٹھے ڈھیلے رکھیں اور کندھے کو کان کی طرف نہ اٹھائیں۔',
      fastPaceEn: 'Slow down your pace. A smooth movement builds better joint control.',
      fastPaceUr: 'رفتار آہستہ کریں۔ متوازن حرکت جوڑوں کو زیادہ مضبوط بناتی ہے۔',
    },
    completion: {
      congratulationsEn: 'Excellent set of Shoulder Abductions! Your shoulder control was very consistent.',
      congratulationsUr: 'شاندار! شولڈر ایبڈکشن کا یہ سیٹ بہت عمدگی اور توازن کے ساتھ مکمل ہوا۔',
      summaryAdviceEn: 'Relax your arms and roll your shoulders gently to release tension.',
      summaryAdviceUr: 'بازوؤں کو آرام دیں اور کندھوں کو ہلکا سا گھما کر سکون دیں۔',
      transitionEn: 'Take a short 45-second breather before moving to your next exercise.',
      transitionUr: 'اگلی ورزش شروع کرنے سے پہلے 45 سیکنڈ کا مختصر وقفہ لیں۔',
    },
  },

  // 2. Shoulder External Rotation
  2: {
    exerciseId: 2,
    nameEn: 'Shoulder External Rotation',
    nameUr: 'شولڈر ایکسٹرنل روٹیشن (کندھے کی بیرونی گردش)',
    preparation: {
      startingPositionEn: 'Stand or sit upright facing the camera with your elbow bent at 90 degrees against your ribs.',
      startingPositionUr: 'کیمرے کے سامنے سیدھے بیٹھیں یا کھڑے ہوں، کہنی 90 درجے پر موڑ کر پہلو سے لگا کر رکھیں۔',
      postureEn: 'Maintain an upright posture with your shoulder blades gently drawn back.',
      postureUr: 'کمر سیدھی رکھیں اور کندھوں کے پچھلے پٹھے ہلکے سے پیچھے کھینچ کر رکھیں۔',
      cameraSetupEn: 'Frontal view framing your torso, upper arm and forearm clearly.',
      cameraSetupUr: 'سامنے کا منظر رکھیں جس میں آپ کا دھڑ، اوپر کا بازو اور کلائی واضح ہوں۔',
      safetyRangeEn: 'Rotate your forearm outward only as far as comfortable without forcing.',
      safetyRangeUr: 'کلائی کو صرف اتنی حد تک باہر گھمائیں جہاں تک آسانی ہو۔',
      introSpeechEn: 'Keep your elbow tucked into your side and smoothly rotate your forearm outward.',
      introSpeechUr: 'کہنی کو پہلو کے ساتھ لگا کر رکھیں اور بازو کے نچلے حصے کو آہستہ سے باہر گھمائیں۔',
    },
    movement: {
      startCueEn: 'Rotate your forearm outward away from your stomach.',
      startCueUr: 'اپنے ہاتھ کو پیٹ سے باہر کی طرف آہستہ گھمائیں۔',
      inflectionCueEn: 'Hold that external rotation for a beat.',
      inflectionCueUr: 'اس بیرونی موڑ پر ایک سیکنڈ رکیں۔',
      returnCueEn: 'Return your forearm slowly to the starting position.',
      returnCueUr: 'بازو کو آہستہ سے واپس درمیان میں لائیں۔',
      cadenceGuidanceEn: 'Keep the movement slow and controlled.',
      cadenceGuidanceUr: 'حرکت کو پرسکون اور متوازن رکھیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Gently rotate a few degrees further outward if pain-free.',
      insufficientRangeUr: 'اگر درد نہ ہو تو ہاتھ کو تھوڑا سا اور باہر گھمائیں۔',
      excessiveTrunkLeanEn: 'Keep your spine still. Do not twist your body as your arm rotates.',
      excessiveTrunkLeanUr: 'دھڑ کو ساکت رکھیں، ہاتھ گھماتے وقت جسم کو مت موڑیں۔',
      asymmetricMovementEn: 'Keep your upper arm vertical and stationary against your torso.',
      asymmetricMovementUr: 'اوپری بازو کو جسم کے ساتھ بالکل سیدھا رکھیں۔',
      specificCorrectionEn: 'Keep your elbow pinned to your side. Do not let it wing out.',
      specificCorrectionUr: 'کہنی کو پہلو سے الگ نہ ہونے دیں، اسے جسم کے ساتھ جوڑ کر رکھیں۔',
      fastPaceEn: 'Control the return motion. Do not let your forearm snap back.',
      fastPaceUr: 'واپسی پر کنٹرول رکھیں۔ ہاتھ کو جھٹکے سے اندر نہ لائیں۔',
    },
    completion: {
      congratulationsEn: 'Well done! That was great rotator cuff activation and control.',
      congratulationsUr: 'بہت خوب! آپ نے روٹیٹر کف کے پٹھوں کو بہترین انداز میں متحرک کیا۔',
      summaryAdviceEn: 'Shake your arms out gently to relax your shoulder stabilizers.',
      summaryAdviceUr: 'کندھوں کے پٹھوں کو آرام دینے کے لیے بازوؤں کو ہلکا سا ہلائیں۔',
      transitionEn: 'Rest for 30 seconds before your next activity.',
      transitionUr: 'اگلی ورزش سے پہلے 30 سیکنڈ آرام کریں۔',
    },
  },

  // 3. Shoulder Circumduction
  3: {
    exerciseId: 3,
    nameEn: 'Shoulder Circumduction',
    nameUr: 'شولڈر سرکمڈکشن (کندھے کی گول گردش)',
    preparation: {
      startingPositionEn: 'Stand tall with feet shoulder-width apart, arms hanging freely.',
      startingPositionUr: 'دونوں پاؤں کندھوں کے برابر رکھ کر سیدھے کھڑے ہوں، بازو آزاد چھوڑیں۔',
      postureEn: 'Maintain a neutral spine and relaxed shoulders.',
      postureUr: 'کمر کو سیدھا اور کندھوں کو ڈھیلا رکھیں۔',
      cameraSetupEn: 'Frontal view with head-to-hip framing and clear side clearance.',
      cameraSetupUr: 'سامنے کا منظر رکھیں جس میں سر سے کمر تک کا حصہ واضح نظر آئے۔',
      safetyRangeEn: 'Make small, pain-free circular motions. Never force past joint pinching.',
      safetyRangeUr: 'چھوٹے اور آرام دہ دائرے بنائیں، جوڑ میں چبھن کی صورت میں زبردستی نہ کریں۔',
      introSpeechEn: 'Make gentle, controlled circular motions with your shoulder. Keep the circles smooth.',
      introSpeechUr: 'اپنے کندھے سے آہستہ اور متوازن گول دائرے بنائیں۔ حرکت کو ہموار رکھیں۔',
    },
    movement: {
      startCueEn: 'Begin making smooth circular motions with your arm.',
      startCueUr: 'بازو سے آہستہ آہستہ ہموار گول دائرے بنانا شروع کریں۔',
      inflectionCueEn: 'Continue around the circle with steady control.',
      inflectionCueUr: 'توازن برقرار رکھتے ہوئے دائرہ مکمل کریں۔',
      returnCueEn: 'Smoothly complete the circle and prepare for the next rep.',
      returnCueUr: 'دائرہ مکمل کریں اور اگلی ریپیٹیشن کے لیے تیار ہوں۔',
      cadenceGuidanceEn: 'Maintain a continuous, gentle rhythmic flow.',
      cadenceGuidanceUr: 'حرکت کی رفتار کو مسلسل اور پرسکون رکھیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Gradually open up the circle slightly if your shoulder allows.',
      insufficientRangeUr: 'اگر کندھا اجازت دے تو دائرے کو تھوڑا سا بڑا کریں۔',
      excessiveTrunkLeanEn: 'Keep your trunk centered. Let your shoulder do the rotating, not your torso.',
      excessiveTrunkLeanUr: 'دھڑ کو درمیان میں سیدھا رکھیں، صرف کندھے کو گھمائیں جسم کو نہیں۔',
      asymmetricMovementEn: 'Keep the circle round rather than oval or jerky.',
      asymmetricMovementUr: 'دائرے کو ہموار گول رکھیں، جھٹکے مت دیں۔',
      specificCorrectionEn: 'Do not shrug your shoulder toward your ear while circling.',
      specificCorrectionUr: 'گھماتے وقت کندھے کو کان کے قریب مت لائیں۔',
      fastPaceEn: 'Slow down the circle. Deliberate motions are far safer for the joint.',
      fastPaceUr: 'دائرے کی رفتار دھیمی کریں۔ آہستہ حرکت جوڑ کے لیے زیادہ محفوظ ہے۔',
    },
    completion: {
      congratulationsEn: 'Great job! You maintained smooth circular mobility throughout.',
      congratulationsUr: 'بہت اچھے! آپ نے پوری ورزش میں بہترین لچک اور توازن دکھایا۔',
      summaryAdviceEn: 'Take a deep breath and let your shoulders hang loose.',
      summaryAdviceUr: 'گہرا سانس لیں اور کندھوں کو بالکل ڈھیلا چھوڑ دیں۔',
      transitionEn: 'Ready for your next exercise in 30 seconds.',
      transitionUr: '30 سیکنڈ میں ہم اگلی ورزش کی طرف بڑھیں گے۔',
    },
  },

  // 4. Arm Raising (Shoulder Flexion)
  4: {
    exerciseId: 4,
    nameEn: 'Arm Raising (Shoulder Flexion)',
    nameUr: 'آرم ریزنگ (بازو اوپر اٹھانا)',
    preparation: {
      startingPositionEn: 'Stand upright facing the camera with your thumbs pointing forward.',
      startingPositionUr: 'کیمرے کے سامنے سیدھے کھڑے ہوں اور انگوٹھے آگے کی طرف رکھیں۔',
      postureEn: 'Keep your spine erect and ribcage grounded. Do not arch your lower back.',
      postureUr: 'کمر بالکل سیدھی رکھیں اور نچلی کمر کو پیچھے مت جھکائیں۔',
      cameraSetupEn: 'Frontal framing showing from head down to mid-thigh with overhead clearance.',
      cameraSetupUr: 'سامنے کا منظر جس میں سر سے رانوں تک کا حصہ اور اوپر کی جگہ واضح ہو۔',
      safetyRangeEn: 'Raise your arms overhead within a comfortable pain-free angle.',
      safetyRangeUr: 'بغیر درد کی حد میں دونوں بازو سر سے اوپر اٹھائیں۔',
      introSpeechEn: 'Smoothly lift your arms forward and overhead, keeping your posture tall.',
      introSpeechUr: 'دھڑ سیدھا رکھتے ہوئے دونوں بازو آہستہ سے سامنے سے سر کے اوپر اٹھائیں۔',
    },
    movement: {
      startCueEn: 'Lift your arms forward and smoothly overhead.',
      startCueUr: 'دونوں بازو آگے سے اوپر کی طرف اٹھائیں۔',
      inflectionCueEn: 'Reach upward comfortably and pause at the top.',
      inflectionCueUr: 'اوپر پہنچ کر ایک لمحے کے لیے رکیں۔',
      returnCueEn: 'Lower your arms slowly back to your thighs.',
      returnCueUr: 'بازوؤں کو آہستہ سے واپس نیچے رانوں تک لائیں۔',
      cadenceGuidanceEn: 'Lift for 2 seconds, hold for 1, and lower for 2 seconds.',
      cadenceGuidanceUr: 'دو سیکنڈ اوپر لے جائیں، ایک سیکنڈ رکیں اور دو سیکنڈ میں نیچے لائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Reach a little higher overhead if your shoulder allows.',
      insufficientRangeUr: 'اگر کندھے میں درد نہ ہو تو ہاتھوں کو تھوڑا اور اوپر لے جائیں۔',
      excessiveTrunkLeanEn: 'Do not arch your lower back or lean backward as your hands rise.',
      excessiveTrunkLeanUr: 'ہاتھ اوپر اٹھاتے وقت پیچھے کی طرف مت جھکیں، کمر سیدھی رکھیں۔',
      asymmetricMovementEn: 'Lift both arms equally at the same speed and height.',
      asymmetricMovementUr: 'دونوں بازوؤں کو ایک جیسی اونچائی اور رفتار سے اٹھائیں۔',
      specificCorrectionEn: 'Keep your elbows straight and thumbs pointing up.',
      specificCorrectionUr: 'کہنیوں کو سیدھا رکھیں اور انگوٹھے اوپر کی طرف رہیں۔',
      fastPaceEn: 'Lower your arms with control rather than letting them drop.',
      fastPaceUr: 'بازوؤں کو گرنے مت دیں، قابو کے ساتھ نیچے لائیں۔',
    },
    completion: {
      congratulationsEn: 'Excellent overhead shoulder elevation! Your core stability was spot on.',
      congratulationsUr: 'بہت شاندار! آپ نے دونوں بازو بہترین توازن کے ساتھ اوپر اٹھائے۔',
      summaryAdviceEn: 'Lower your arms completely and let your upper back relax.',
      summaryAdviceUr: 'بازوؤں کو نیچے کریں اور کمر کے اوپری حصے کو پرسکون رکھیں۔',
      transitionEn: 'Rest for 45 seconds before the next movement.',
      transitionUr: 'اگلی حرکت سے پہلے 45 سیکنڈ آرام کریں۔',
    },
  },

  // 5. Hip Flexion
  5: {
    exerciseId: 5,
    nameEn: 'Hip Flexion',
    nameUr: 'کولہے کو آگے موڑنا (ہپ فلیکشن)',
    preparation: {
      startingPositionEn: 'Lie flat on your back (MobiPhysio E07 supine protocol) in side view to the camera with legs extended, or stand sideways holding support.',
      startingPositionUr: 'موبی فزیو E07 پروٹوکول کے مطابق سائیڈ رخ ہو کر چٹائی پر کمر کے بل سیدھے لیٹ جائیں اور دونوں ٹانگیں سیدھی رکھیں۔',
      postureEn: 'Keep your lower back, shoulders, and opposite resting leg flat and steady on the mat.',
      postureUr: 'نچلی کمر، کندھوں اور دوسری ٹانگ کو چٹائی پر سیدھا اور پرسکون رکھیں۔',
      cameraSetupEn: 'Side-profile view capturing your full body from head to ankles.',
      cameraSetupUr: 'سائیڈ کا منظر رکھیں تاکہ سر سے ٹخنوں تک پورا جسم واضح نظر آئے۔',
      safetyRangeEn: 'Lift one leg only to your comfortable target hip angle (65°–90°) without pain.',
      safetyRangeUr: 'ایک ٹانگ کو صرف بغیر درد کی حد (65° تا 90°) تک اوپر اٹھائیں۔',
      introSpeechEn: 'For MobiPhysio Hip Flexion, lie flat in side view with your back steady, and lift one leg smoothly upward to your target angle.',
      introSpeechUr: 'موبی فزیو ہپ فلیکشن کے لیے سائیڈ رخ سیدھے لیٹ جائیں اور ایک ٹانگ کو آہستہ اوپر ہدف زاویے تک اٹھائیں۔',
    },
    movement: {
      startCueEn: 'Lift your knee forward and upward toward your chest.',
      startCueUr: 'گھٹنے کو آگے اور اوپر کی طرف اٹھائیں۔',
      inflectionCueEn: 'Hold your knee at peak height with steady balance.',
      inflectionCueUr: 'توازن کے ساتھ گھٹنے کو اس اونچائی پر روکیں۔',
      returnCueEn: 'Lower your foot gently back to the floor.',
      returnCueUr: 'پاؤں کو آہستہ سے واپس فرش پر رکھیں۔',
      cadenceGuidanceEn: 'Take 2 seconds to lift, pause, and lower smoothly.',
      cadenceGuidanceUr: 'دو سیکنڈ اوپر لے جائیں، تھوڑا رکیں اور آہستہ نیچے لائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Try lifting your knee a little closer to hip level if pain-free.',
      insufficientRangeUr: 'اگر درد نہ ہو تو گھٹنے کو تھوڑا سا اور اوپر کولہے کی سیدھ تک لائیں۔',
      excessiveTrunkLeanEn: 'Keep your upper body tall. Avoid leaning backward as your knee rises.',
      excessiveTrunkLeanUr: 'دھڑ کو سیدھا رکھیں، گھٹنا اٹھاتے ہوئے پیچھے کی طرف نہ جھکیں۔',
      asymmetricMovementEn: 'Keep your standing leg solid and upright.',
      asymmetricMovementUr: 'جس ٹانگ پر کھڑے ہیں اسے بالکل سیدھا اور مضبوط رکھیں۔',
      specificCorrectionEn: 'Do not round your lower back. Keep your pelvis stable.',
      specificCorrectionUr: 'کمر میں خم مت آنے دیں، کولہوں کو متوازن رکھیں۔',
      fastPaceEn: 'Control the descent. Place your foot down softly.',
      fastPaceUr: 'نیچے آتے وقت پاؤں کو نرمی اور قابو کے ساتھ فرش پر رکھیں۔',
    },
    completion: {
      congratulationsEn: 'Outstanding hip flexion! You showed strong hip flexor control and balance.',
      congratulationsUr: 'بہترین کارکردگی! آپ کا توازن اور کولہے کی حرکت بہت عمدہ تھی۔',
      summaryAdviceEn: 'Shake your legs out and take a couple of slow deep breaths.',
      summaryAdviceUr: 'ٹانگوں کو ہلکا سا جھٹک کر آرام دیں اور گہرے سانس لیں۔',
      transitionEn: 'We will begin the next exercise in 45 seconds.',
      transitionUr: '45 سیکنڈ میں ہم اگلی ورزش کی طرف بڑھیں گے۔',
    },
  },

  // 6. Standing Hip Abduction (Leg Abduction)
  6: {
    exerciseId: 6,
    nameEn: 'Standing Hip Abduction',
    nameUr: 'کھڑے ہو کر ٹانگ سائیڈ میں اٹھائیں (لیگ ایبڈکشن)',
    clinicalAliasEn: 'Leg Abduction',
    clinicalAliasUr: 'کھڑے ہو کر ٹانگ سائیڈ میں اٹھائیں',
    preparation: {
      startingPositionEn: 'Stand upright facing the camera with your feet hip-width apart and pelvis level.',
      startingPositionUr: 'کیمرے کے سامنے سیدھے کھڑے ہوں، پاؤں میں مناسب فاصلہ رکھیں اور کولہے برابر رکھیں۔',
      postureEn: 'Keep your spine erect, shoulders relaxed, and supporting leg firm.',
      postureUr: 'کمر سیدھی رکھیں، کندھوں کو پرسکون اور سہارا دینے والی ٹانگ کو مضبوط رکھیں۔',
      cameraSetupEn: 'Frontal view framing your full body from head to feet.',
      cameraSetupUr: 'سامنے کا منظر جس میں سر سے پاؤں تک پورا جسم مکمل نظر آئے۔',
      safetyRangeEn: 'Lift your leg outward to approximately 30 to 45 degrees without tilting.',
      safetyRangeUr: 'ٹانگ کو سائیڈ میں 30 سے 45 درجے تک اٹھائیں بغیر جسم کو ٹیڑھا کیے۔',
      introSpeechEn: 'Stand tall facing the camera. Lift your leg out to the side while keeping your knee straight and pelvis level.',
      introSpeechUr: 'کیمرے کے سامنے سیدھے کھڑے ہوں۔ گھٹنا سیدھا رکھتے ہوئے ٹانگ کو سائیڈ میں اٹھائیں اور کولہے برابر رکھیں۔',
    },
    movement: {
      startCueEn: 'Lift your leg smoothly out to the side.',
      startCueUr: 'اپنی ٹانگ کو سائیڈ کی طرف آہستہ سے اٹھائیں۔',
      inflectionCueEn: 'Hold that side lift steady for a second.',
      inflectionCueUr: 'اس اونچائی پر ایک سیکنڈ کے لیے توازن برقرار رکھیں۔',
      returnCueEn: 'Bring your leg slowly back down to the floor.',
      returnCueUr: 'ٹانگ کو آہستہ سے واپس نیچے لائیں۔',
      cadenceGuidanceEn: 'Count 2 seconds out, hold 1, and 2 seconds back.',
      cadenceGuidanceUr: 'دو سیکنڈ باہر، ایک سیکنڈ توقف اور دو سیکنڈ میں واپس لائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Try raising your leg a little further out to the side if comfortable.',
      insufficientRangeUr: 'اگر آسانی ہو تو ٹانگ کو تھوڑا سا اور سائیڈ میں اٹھانے کی کوشش کریں۔',
      excessiveTrunkLeanEn: 'Keep your pelvis level. Do not lean your upper body to the opposite side.',
      excessiveTrunkLeanUr: 'کولہوں کو برابر رکھیں اور دوسری طرف ضرورت سے زیادہ مت جھکیں۔',
      asymmetricMovementEn: 'Keep your toes pointing forward, not turned outward.',
      asymmetricMovementUr: 'پنجوں کو بالکل سامنے کی طرف رکھیں، باہر مت گھمائیں۔',
      specificCorrectionEn: 'Keep your lifting knee straight. Do not bend your knee as you lift.',
      specificCorrectionUr: 'اٹھانے والے گھٹنے کو بالکل سیدھا رکھیں، اسے موڑیں نہیں۔',
      fastPaceEn: 'Slow down. Quality of movement is far more effective than speed.',
      fastPaceUr: 'رفتار دھیمی رکھیں۔ تیز کرنے سے زیادہ فائدہ درست طریقے سے کرنے میں ہے۔',
    },
    completion: {
      congratulationsEn: 'Superb work on Standing Hip Abduction! Your pelvic stability was outstanding.',
      congratulationsUr: 'بہت خوب! آپ نے ٹانگ اٹھانے کی یہ ورزش شاندار توازن کے ساتھ مکمل کی۔',
      summaryAdviceEn: 'Rest your hips and shift weight gently from side to side.',
      summaryAdviceUr: 'کولہوں کو آرام دیں اور وزن کو باری باری دونوں پاؤں پر منتقل کریں۔',
      transitionEn: 'Rest for 45 seconds before the next exercise.',
      transitionUr: 'اگلی ورزش سے پہلے 45 سیکنڈ کا وقفہ لیں۔',
    },
  },

  // 7. Squat
  7: {
    exerciseId: 7,
    nameEn: 'Squat',
    nameUr: 'اسکواٹ (گھٹنے موڑ کر بیٹھنا)',
    preparation: {
      startingPositionEn: 'Stand in side or front-oblique view with your feet slightly wider than shoulder-width.',
      startingPositionUr: 'سائیڈ یا ہلکے ترچھے رخ کھڑے ہوں اور پاؤں کندھوں سے تھوڑے چوڑے رکھیں۔',
      postureEn: 'Keep your chest tall, gaze forward, and weight balanced over your mid-foot and heels.',
      postureUr: 'سینہ تان کر رکھیں، نگاہیں سامنے اور جسم کا وزن ایڑیوں پر رکھیں۔',
      cameraSetupEn: 'Frame showing head down to feet with space to descend.',
      cameraSetupUr: 'کیمرہ اس طرح رکھیں کہ سر سے پاؤں تک کا حصہ اور نیچے بیٹھنے کی جگہ واضح ہو۔',
      safetyRangeEn: 'Lower your hips to around 90 degrees or a comfortable knee-safe depth.',
      safetyRangeUr: 'کولہوں کو نوے درجے تک یا جتنی حد گھٹنوں کے لیے محفوظ ہو نیچے لے جائیں۔',
      introSpeechEn: 'Lower your hips slowly as if sitting into a chair while keeping knees aligned over toes.',
      introSpeechUr: 'گھٹنوں کو پنجوں کی سیدھ میں رکھتے ہوئے آہستہ سے کرسی پر بیٹھنے کے انداز میں نیچے جائیں۔',
    },
    movement: {
      startCueEn: 'Bend your knees and push your hips back and down.',
      startCueUr: 'گھٹنے موڑیں اور کولہوں کو پیچھے اور نیچے کی طرف لے جائیں۔',
      inflectionCueEn: 'Hold at the bottom of the squat for a moment.',
      inflectionCueUr: 'اسکواٹ کی نچلی سطح پر ایک سیکنڈ کے لیے رکیں۔',
      returnCueEn: 'Push through your heels to stand fully upright.',
      returnCueUr: 'ایڑیوں پر زور دیتے ہوئے دوبارہ مکمل سیدھے کھڑے ہو جائیں۔',
      cadenceGuidanceEn: 'Take 3 seconds to lower and 2 seconds to rise.',
      cadenceGuidanceUr: 'تین سیکنڈ نیچے جانے اور دو سیکنڈ اوپر آنے میں لگائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Try descending a little deeper into the squat if your knees feel comfortable.',
      insufficientRangeUr: 'اگر گھٹنوں میں درد نہ ہو تو تھوڑا سا اور نیچے بیٹھنے کی کوشش کریں۔',
      excessiveTrunkLeanEn: 'Keep your chest up. Avoid collapsing your chest toward your thighs.',
      excessiveTrunkLeanUr: 'سینہ اوپر رکھیں، جھک کر سینے کو رانوں کے قریب مت لائیں۔',
      asymmetricMovementEn: 'Distribute your weight equally between both legs.',
      asymmetricMovementUr: 'اپنے جسم کا وزن دونوں ٹانگوں پر بالکل برابر رکھیں۔',
      specificCorrectionEn: 'Keep your knees tracking over your toes. Do not let your knees buckle inward.',
      specificCorrectionUr: 'گھٹنوں کو پنجوں کی سیدھ میں رکھیں، گھٹنے اندر کی طرف نہیں جھکنے چاہئیں۔',
      fastPaceEn: 'Lower yourself under control. Avoid bouncing at the bottom.',
      fastPaceUr: 'قابو کے ساتھ نیچے جائیں، نیچے جا کر جھٹکے مت دیں۔',
    },
    completion: {
      congratulationsEn: 'Strong and stable squats! You showed great lower limb power and knee tracking.',
      congratulationsUr: 'بہت مضبوط اور شاندار اسکواٹس! آپ کے گھٹنوں کا توازن قابل تعریف تھا۔',
      summaryAdviceEn: 'Stand upright and gently stretch your quadriceps and calves.',
      summaryAdviceUr: 'سیدھے کھڑے ہو کر رانوں اور پنڈلیوں کے پٹھوں کو ہلکا سا کھینچیں۔',
      transitionEn: 'Catch your breath for 60 seconds before moving forward.',
      transitionUr: 'اگلی ورزش سے پہلے ایک منٹ کا پرسکون وقفہ لیں۔',
    },
  },

  // 8. Seated Knee Flexion/Extension
  8: {
    exerciseId: 8,
    nameEn: 'Seated Knee Flexion/Extension',
    nameUr: 'بیٹھ کر گھٹنا موڑنا اور سیدھا کرنا',
    preparation: {
      startingPositionEn: 'Sit upright on a stable chair in a side view with your feet flat on the floor.',
      startingPositionUr: 'کسی مضبوط کرسی پر سائیڈ رخ سیدھے بیٹھیں اور دونوں پاؤں فرش پر رکھیں۔',
      postureEn: 'Keep your back supported and upright without slouching.',
      postureUr: 'کمر کو سیدھا رکھیں اور کرسی پر پیچھے نہ جھکیں۔',
      cameraSetupEn: 'Side view clearly capturing hip, knee, ankle and foot.',
      cameraSetupUr: 'سائیڈ کا منظر رکھیں جس میں کولہا، گھٹنا اور ٹخنہ واضح نظر آئیں۔',
      safetyRangeEn: 'Straighten your leg fully as tolerated without hyperextending.',
      safetyRangeUr: 'ٹانگ کو مکمل سیدھا کریں جہاں تک آسانی سے ممکن ہو بغیر جھٹکے کے۔',
      introSpeechEn: 'Sit upright in side view and slowly extend your knee until your leg is straight.',
      introSpeechUr: 'سائیڈ رخ بیٹھ کر گھٹنے کو آہستہ سے مکمل سیدھا کریں اور پھر واپس لائیں۔',
    },
    movement: {
      startCueEn: 'Slowly straighten your knee, lifting your foot forward.',
      startCueUr: 'گھٹنے کو آہستہ آہستہ سیدھا کریں اور پاؤں کو آگے اٹھائیں۔',
      inflectionCueEn: 'Hold your leg straight and squeeze your thigh muscle.',
      inflectionCueUr: 'ٹانگ کو سیدھا رکھ کر ران کے پٹھے پر ہلکا دباؤ دیں۔',
      returnCueEn: 'Lower your foot slowly back to the ground.',
      returnCueUr: 'پاؤں کو آہستہ سے واپس نیچے فرش پر لے جائیں۔',
      cadenceGuidanceEn: 'Lift in 2 seconds, hold for 1, and lower in 2 seconds.',
      cadenceGuidanceUr: 'دو سیکنڈ اوپر، ایک سیکنڈ توقف اور دو سیکنڈ میں نیچے لائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Try extending your leg a few degrees straighter if pain-free.',
      insufficientRangeUr: 'اگر تکلیف نہ ہو تو ٹانگ کو تھوڑا سا اور سیدھا کرنے کی کوشش کریں۔',
      excessiveTrunkLeanEn: 'Keep your back firmly against the chair. Do not lean back as the leg straightens.',
      excessiveTrunkLeanUr: 'کمر کرسی کے ساتھ سیدھی رکھیں، ٹانگ اٹھاتے وقت پیچھے مت جھکیں۔',
      asymmetricMovementEn: 'Keep your thigh stationary on the seat; move only from the knee.',
      asymmetricMovementUr: 'ران کو کرسی پر ساکت رکھیں، صرف گھٹنے سے حرکت ہونی چاہیے۔',
      specificCorrectionEn: 'Pull your toes toward your shin as you reach full extension.',
      specificCorrectionUr: 'ٹانگ سیدھی کرتے وقت پنجے کو اپنی طرف کھینچ کر رکھیں۔',
      fastPaceEn: 'Lower your leg under control rather than dropping it.',
      fastPaceUr: 'ٹانگ کو تیزی سے نیچے مت گرائیں، قابو کے ساتھ نیچے لائیں۔',
    },
    completion: {
      congratulationsEn: 'Excellent knee extensions! You achieved great quadriceps engagement.',
      congratulationsUr: 'بہت خوب! آپ نے گھٹنے کو سیدھا کرنے کی یہ مشق نہایت اچھے انداز میں کی۔',
      summaryAdviceEn: 'Rest your leg flat and take a brief moment of recovery.',
      summaryAdviceUr: 'پاؤں کو فرش پر رکھ کر تھوڑا آرام دیں۔',
      transitionEn: 'We will continue in 30 seconds.',
      transitionUr: 'ہم 30 سیکنڈ بعد اگلی مشق جاری رکھیں گے۔',
    },
  },

  // 9. Forward Lunge
  9: {
    exerciseId: 9,
    nameEn: 'Forward Lunge',
    nameUr: 'فارورڈ لنج (آگے قدم بڑھا کر گھٹنا موڑنا)',
    preparation: {
      startingPositionEn: 'Stand tall in side or front-oblique view with room to take a step forward.',
      startingPositionUr: 'سائیڈ یا ترچھے رخ کھڑے ہوں اور آگے قدم بڑھانے کے لیے جگہ رکھیں۔',
      postureEn: 'Maintain an upright torso, shoulders back, and hands on your hips for balance.',
      postureUr: 'دھڑ سیدھا رکھیں، کندھے پیچھے اور توازن کے لیے دونوں ہاتھ کولہوں پر رکھیں۔',
      cameraSetupEn: 'Wide framing capturing your full height and the forward stride area.',
      cameraSetupUr: 'کیمرہ ایسا رکھیں جس میں آپ کا پورا قد اور آگے بڑھایا جانے والا قدم واضح ہو۔',
      safetyRangeEn: 'Step into a moderate depth where your front knee remains stable and pain-free.',
      safetyRangeUr: 'اتنی حد تک آگے قدم بڑھائیں جہاں گھٹنا مستحکم اور بغیر درد کے رہے۔',
      introSpeechEn: 'Step forward with one leg and lower your hips until the front knee is controlled.',
      introSpeechUr: 'ایک پاؤں آگے بڑھائیں اور دھڑ کو سیدھا رکھتے ہوئے گھٹنے کو متوازن حد تک موڑیں۔',
    },
    movement: {
      startCueEn: 'Take a controlled step forward and lower your hips.',
      startCueUr: 'ایک متوازن قدم آگے بڑھائیں اور کولہوں کو نیچے جھکائیں۔',
      inflectionCueEn: 'Pause at the bottom with your torso tall.',
      inflectionCueUr: 'نیچے رک کر دھڑ کو بالکل سیدھا رکھیں۔',
      returnCueEn: 'Push firmly off your front heel to step back.',
      returnCueUr: 'سامنے والی ایڑی سے زور لگا کر واپس پیچھے کھڑے ہو جائیں۔',
      cadenceGuidanceEn: 'Step forward in 2 seconds and push back steadily.',
      cadenceGuidanceUr: 'دو سیکنڈ میں آگے جائیں اور مضبوطی سے واپس ابتدائی پوزیشن پر آئیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Step a little further forward to achieve a deeper knee bend if comfortable.',
      insufficientRangeUr: 'اگر آسانی ہو تو تھوڑا لمبا قدم بڑھا کر گھٹنے کو مناسب موڑیں۔',
      excessiveTrunkLeanEn: 'Keep your chest upright. Do not pitch your torso over your front knee.',
      excessiveTrunkLeanUr: 'سینہ سیدھا رکھیں، سامنے والے گھٹنے کے اوپر مت جھکیں۔',
      asymmetricMovementEn: 'Keep your front foot pointing straight ahead without wobbling.',
      asymmetricMovementUr: 'سامنے والا پاؤں بالکل سیدھا رکھیں، ڈگمگانے مت دیں۔',
      specificCorrectionEn: 'Keep your front knee directly above your ankle, not past your toes.',
      specificCorrectionUr: 'سامنے والا گھٹنا ٹخنے کی سیدھ میں رکھیں، پنجوں سے آگے نہ نکلنے دیں۔',
      fastPaceEn: 'Control the step landing. Do not slam your back knee into the ground.',
      fastPaceUr: 'قدم نرمی سے رکھیں، پچھلا گھٹنا فرش پر زور سے مت لگنے دیں۔',
    },
    completion: {
      congratulationsEn: 'Tremendous lunges! Your single-leg stability and balance are progressing well.',
      congratulationsUr: 'بہت شاندار لنجز! آپ کا توازن اور ٹانگوں کی طاقت بہت بہترین رہی۔',
      summaryAdviceEn: 'Stand comfortably and shake out both legs.',
      summaryAdviceUr: 'آرام سے کھڑے ہو جائیں اور دونوں ٹانگوں کو ڈھیلا چھوڑیں۔',
      transitionEn: 'Take a full 60-second recovery before the next exercise.',
      transitionUr: 'اگلی ورزش سے پہلے پورا ایک منٹ آرام کریں۔',
    },
  },

  // 10. Lumbar Flexion
  10: {
    exerciseId: 10,
    nameEn: 'Lumbar Flexion',
    nameUr: 'کمر کا آگے جھکاؤ (لمبر فلیکشن)',
    preparation: {
      startingPositionEn: 'Lie flat on your back (MobiPhysio E08 Both Leg Flexion protocol) in side view to the camera with shoulders relaxed on the mat.',
      startingPositionUr: 'موبی فزیو E08 پروٹوکول کے مطابق سائیڈ رخ ہو کر چٹائی پر سیدھے لیٹ جائیں اور کندھوں کو پرسکون رکھیں۔',
      postureEn: 'Keep your head and upper back flat on the mat and move both legs symmetrically together.',
      postureUr: 'سر اور اوپری کمر کو چٹائی پر رکھیں اور دونوں ٹانگوں کو یکساں ایک ساتھ حرکت دیں۔',
      cameraSetupEn: 'Side-profile view capturing your shoulders, hips, knees and ankles.',
      cameraSetupUr: 'سائیڈ کا منظر رکھیں جس میں کندھے، کولہے، گھٹنے اور ٹخنے واضح نظر آئیں۔',
      safetyRangeEn: 'Draw both knees toward your chest only within a gentle, strictly pain-free lumbar stretch.',
      safetyRangeUr: 'دونوں گھٹنوں کو صرف آرام دہ اور بغیر درد کی حد تک سینے کی طرف لائیں۔',
      introSpeechEn: 'For MobiPhysio Lumbar Flexion, lie flat in side view and gently draw both knees together toward your chest with smooth control.',
      introSpeechUr: 'موبی فزیو لمبر فلیکشن کے لیے سائیڈ رخ لیٹ جائیں اور دونوں گھٹنوں کو آہستہ ایک ساتھ سینے کی طرف لائیں۔',
    },
    movement: {
      startCueEn: 'Gently round your spine forward, letting your hands slide down.',
      startCueUr: 'کمر کو آہستہ سے آگے جھکائیں اور ہاتھوں کو نیچے کی طرف جانے دیں۔',
      inflectionCueEn: 'Pause at your comfortable forward bend.',
      inflectionCueUr: 'جہاں تک آسانی سے جھک سکیں، وہاں ایک لمحہ رکیں۔',
      returnCueEn: 'Slowly uncurl your back and stand upright.',
      returnCueUr: 'آہستہ آہستہ کمر کو سیدھا کرتے ہوئے دوبارہ کھڑے ہو جائیں۔',
      cadenceGuidanceEn: 'Take 3 full seconds down and 3 seconds to uncurl.',
      cadenceGuidanceUr: 'تین سیکنڈ نیچے جانے اور تین سیکنڈ اوپر آنے میں لگائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'You can gently reach a few centimeters lower if your back feels loose.',
      insufficientRangeUr: 'اگر کمر میں کوئی تناؤ نہ ہو تو چند سینٹی میٹر اور نیچے جھک سکتے ہیں۔',
      excessiveTrunkLeanEn: 'Do not lock your knees back. Keep a soft micro-bend in the knees.',
      excessiveTrunkLeanUr: 'گھٹنوں کو بالکل اکڑائیں مت، ان میں ہلکی سی لچک رکھیں۔',
      asymmetricMovementEn: 'Bend symmetrically forward without rotating to either side.',
      asymmetricMovementUr: 'کسی ایک طرف مڑے بغیر بالکل سیدھا آگے کی طرف جھکیں۔',
      specificCorrectionEn: 'Never force through sharp back pain. Stop immediately if discomfort spikes.',
      specificCorrectionUr: 'کمر میں تیز درد ہو تو فوراً رک جائیں، زبردستی مت کریں۔',
      fastPaceEn: 'Move slowly and smoothly. Back muscles respond best to gentle pacing.',
      fastPaceUr: 'حرکت نہایت دھیمی رکھیں۔ کمر کے پٹھے آہستہ حرکت سے زیادہ محفوظ رہتے ہیں۔',
    },
    completion: {
      congratulationsEn: 'Great job with Lumbar Flexion! You showed careful spinal control.',
      congratulationsUr: 'بہت اچھے! آپ نے کمر کو جھکانے کی یہ مشق بہت احتیاط اور توازن سے کی۔',
      summaryAdviceEn: 'Stand upright and place hands on your hips to take gentle deep breaths.',
      summaryAdviceUr: 'سیدھے کھڑے ہو جائیں، ہاتھ کمر پر رکھیں اور گہرے سانس لیں۔',
      transitionEn: 'Rest for 45 seconds before proceeding.',
      transitionUr: 'اگلی ورزش سے پہلے 45 سیکنڈ آرام کریں۔',
    },
  },

  // 11. Trunk Lateral Bending
  11: {
    exerciseId: 11,
    nameEn: 'Trunk Lateral Bending',
    nameUr: 'کمر کا سائیڈ میں جھکاؤ (ٹرنک لیٹرل بینڈنگ)',
    preparation: {
      startingPositionEn: 'Stand upright facing the camera with your feet planted shoulder-width apart.',
      startingPositionUr: 'کیمرے کے سامنے دونوں پاؤں کندھوں کی چوڑائی پر رکھ کر سیدھے کھڑے ہوں۔',
      postureEn: 'Keep both feet firmly grounded and hips level.',
      postureUr: 'دونوں پاؤں مضبوطی سے فرش پر جمائے رکھیں اور کولہے برابر رکھیں۔',
      cameraSetupEn: 'Frontal view showing your head down to your knees.',
      cameraSetupUr: 'سامنے کا منظر جس میں سر سے گھٹنوں تک کا حصہ واضح ہو۔',
      safetyRangeEn: 'Slide your hand sideways down your outer thigh within an easy range.',
      safetyRangeUr: 'اپنے ہاتھ کو ران کے سائیڈ پر اتنی حد تک نیچے لے جائیں جو آرام دہ ہو۔',
      introSpeechEn: 'Stand facing the camera and slide one hand down the side of your thigh without twisting.',
      introSpeechUr: 'کیمرے کے سامنے کھڑے ہو کر جسم کو موڑے بغیر ایک طرف آہستہ جھکائیں۔',
    },
    movement: {
      startCueEn: 'Slide your hand down the side of your leg, gently bending sideways.',
      startCueUr: 'ہاتھ کو ٹانگ کے سائیڈ سے آہستہ آہستہ نیچے لے جائیں۔',
      inflectionCueEn: 'Hold that side stretch for a brief pause.',
      inflectionCueUr: 'اس سائیڈ کھچاؤ پر ایک سیکنڈ کے لیے رکیں۔',
      returnCueEn: 'Slowly return to the tall center position.',
      returnCueUr: 'آہستہ سے واپس درمیان میں سیدھے کھڑے ہو جائیں۔',
      cadenceGuidanceEn: '2 seconds to bend and 2 seconds to return upright.',
      cadenceGuidanceUr: 'دو سیکنڈ جھکنے میں اور دو سیکنڈ واپس سیدھا ہونے میں لگائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Reach a little further down the side of your thigh if pain-free.',
      insufficientRangeUr: 'اگر درد نہ ہو تو ہاتھ کو تھوڑا سا اور نیچے لے جانے کی کوشش کریں۔',
      excessiveTrunkLeanEn: 'Do not lean forward or twist your shoulders. Move strictly sideways.',
      excessiveTrunkLeanUr: 'آگے کی طرف نہ جھکیں اور نہ کندھوں کو موڑیں، بالکل سائیڈ میں جھکیں۔',
      asymmetricMovementEn: 'Keep both feet flat on the floor; do not lift the opposite heel.',
      asymmetricMovementUr: 'دونوں پاؤں فرش پر جمے رہیں، مخالف ایڑی اوپر مت اٹھائیں۔',
      specificCorrectionEn: 'Keep your hips steady. Do not push your pelvis excessively to the side.',
      specificCorrectionUr: 'کولہوں کو ایک طرف زیادہ مت دھکیلیں، حرکت کمر سے ہونی چاہیے۔',
      fastPaceEn: 'Control the side-bend smoothly without bouncing.',
      fastPaceUr: 'جھٹکے مت دیں، بالکل ہموار انداز میں سائیڈ پر جائیں۔',
    },
    completion: {
      congratulationsEn: 'Very nicely done! That provided great lateral mobility for your spine.',
      congratulationsUr: 'بہت خوب! اس ورزش سے آپ کی ریڑھ کی ہڈی کو بہترین لچک ملی۔',
      summaryAdviceEn: 'Roll your shoulders and relax your side core muscles.',
      summaryAdviceUr: 'کندھوں کو گھمائیں اور پہلو کے پٹھوں کو پرسکون کریں۔',
      transitionEn: 'Prepare for the next exercise in 30 seconds.',
      transitionUr: '30 سیکنڈ بعد ہم اگلی ورزش شروع کریں گے۔',
    },
  },

  // 12. Trunk Rotation
  12: {
    exerciseId: 12,
    nameEn: 'Trunk Rotation',
    nameUr: 'دھڑ کی گردش (ٹرنک روٹیشن)',
    preparation: {
      startingPositionEn: 'Stand upright facing the camera with your arms crossed over your chest.',
      startingPositionUr: 'کیمرے کے سامنے سیدھے کھڑے ہوں اور دونوں ہاتھ سینے پر کراس کر کے رکھیں۔',
      postureEn: 'Keep your pelvis firmly facing forward and knees relaxed.',
      postureUr: 'کولہوں کو بالکل سامنے کی طرف رکھیں اور گھٹنوں کو معمولی ڈھیلا رکھیں۔',
      cameraSetupEn: 'Frontal or slight oblique view framing from head to hips.',
      cameraSetupUr: 'سامنے کا منظر جس میں سر سے کولہوں تک کا حصہ واضح ہو۔',
      safetyRangeEn: 'Gently rotate your upper torso to the side within a pain-free range.',
      safetyRangeUr: 'کمر کے اوپری حصے کو آرام سے بغیر درد کی حد میں ایک طرف گھمائیں۔',
      introSpeechEn: 'Keep your pelvis steady and gently rotate your upper trunk from side to side.',
      introSpeechUr: 'کولہوں کو مستحکم رکھتے ہوئے اپنے دھڑ کے اوپری حصے کو آہستہ گھمائیں۔',
    },
    movement: {
      startCueEn: 'Gently turn your shoulders and upper trunk to the side.',
      startCueUr: 'کندھوں اور دھڑ کے اوپری حصے کو آہستہ سے سائیڈ میں گھمائیں۔',
      inflectionCueEn: 'Hold that rotation comfortably for a moment.',
      inflectionCueUr: 'اس موڑ پر ایک لمحے کے لیے ٹھہریں۔',
      returnCueEn: 'Smoothly rotate back to face the center.',
      returnCueUr: 'آہستہ سے واپس درمیان میں سیدھا رخ کر لیں۔',
      cadenceGuidanceEn: 'Take 2 seconds to rotate and 2 seconds back.',
      cadenceGuidanceUr: 'دو سیکنڈ گھمانے میں اور دو سیکنڈ واپس آنے میں لگائیں۔',
    },
    corrections: {
      insufficientRangeEn: 'Turn a little further if your spine feels loose and comfortable.',
      insufficientRangeUr: 'اگر کمر میں کھچاؤ نہ ہو تو تھوڑا سا اور گھومنے کی کوشش کریں۔',
      excessiveTrunkLeanEn: 'Keep your spine vertical. Do not lean your body as you rotate.',
      excessiveTrunkLeanUr: 'ریڑھ کی ہڈی کو سیدھا رکھیں، گھومتے وقت کسی طرف مت جھکیں۔',
      asymmetricMovementEn: 'Rotate with your chest and shoulders moving as a single unit.',
      asymmetricMovementUr: 'سینہ اور کندھے ایک ساتھ متوازن انداز میں گھومنے چاہئیں۔',
      specificCorrectionEn: 'Lock your hips facing forward so the twist comes from your mid-back.',
      specificCorrectionUr: 'کولہوں کو آگے کی طرف ساکت رکھیں تاکہ حرکت کمر کے اوپری حصے سے آئے۔',
      fastPaceEn: 'Do not swing or whip into rotation. Controlled movement is essential.',
      fastPaceUr: 'جھٹکے سے مت گھومیں، قابو کے ساتھ آہستہ گھمائیں۔',
    },
    completion: {
      congratulationsEn: 'Excellent set of Trunk Rotations! Your thoracic mobility was great.',
      congratulationsUr: 'بہت شاندار! آپ نے دھڑ کی گردش کی یہ ورزش بہت عمدگی سے مکمل کی۔',
      summaryAdviceEn: 'Relax your arms down and take a gentle deep breath.',
      summaryAdviceUr: 'بازو نیچے کریں اور ایک گہرا اور پرسکون سانس لیں۔',
      transitionEn: 'You have completed this exercise segment. Fantastic effort today!',
      transitionUr: 'آپ کا یہ مرحلہ مکمل ہو گیا۔ آج آپ نے بہت شاندار محنت کی!',
    },
  },
};

/**
 * Retrieves the comprehensive coaching guide for any of the 12 approved exercises.
 * Defaults to Exercise 6 (Standing Hip Abduction) if unassigned.
 */
export function getExerciseCoachingGuide(exerciseId: number): ExerciseCoachingGuide {
  return EXERCISE_COACHING_GUIDES[exerciseId] || EXERCISE_COACHING_GUIDES[6];
}
