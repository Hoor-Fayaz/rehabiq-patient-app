"""
RehabIQ Coach Physiotherapy Voice & Chat Assistant logic.
Provides empathetic, clinically grounded, non-diagnostic guidance in English and Urdu.
Strictly disallows medical diagnoses, drug prescription, or unlocking unassigned exercises.
"""

from typing import Any, Dict, List, Optional

EXERCISE_COACH_KNOWLEDGE: Dict[int, Dict[str, Any]] = {
    1: {
        "name_en": "Shoulder Abduction",
        "name_ur": "شولڈر ایبڈکشن (کندھے کو سائیڈ سے اوپر اٹھانا)",
        "prep_en": "Stand upright with your back straight and arms at your side. Face the camera directly.",
        "prep_ur": "کیمرے کے سامنے سیدھے کھڑے ہوں، کمر سیدھی رکھیں اور دونوں بازو پہلو میں رکھیں۔",
        "movement_en": "Slowly raise your arm out to the side toward shoulder height, keeping your movement smooth and controlled.",
        "movement_ur": "آہستہ آہستہ اپنا بازو سائیڈ سے کندھے کی اونچائی تک اٹھائیں۔ حرکت پر مکمل قابو رکھیں۔",
        "correction_en": "Keep your shoulder relaxed and do not shrug or tilt your neck to the side.",
        "correction_ur": "کندھے پر ضرورت سے زیادہ دباؤ نہ ڈالیں اور گردن کو ایک طرف نہ جھکائیں۔",
        "completion_en": "Great effort! Slowly lower your arm back to your side. Well done on finishing this set.",
        "completion_ur": "بہت خوب! بازو کو آہستہ سے واپس نیچے لائیں۔ آپ نے یہ سیٹ کامیابی سے مکمل کر لیا ہے۔",
    },
    2: {
        "name_en": "Shoulder External Rotation",
        "name_ur": "شولڈر ایکسٹرنل روٹیشن (کندھے کی بیرونی گردش)",
        "prep_en": "Stand or sit upright with your elbow bent at ninety degrees tucked close to your ribcage.",
        "prep_ur": "سیدھے بیٹھیں یا کھڑے ہوں، کہنی کو نوے درجے پر موڑ کر اپنے پہلو کے ساتھ رکھیں۔",
        "movement_en": "Gently rotate your forearm outward away from your stomach while keeping your elbow pinned to your side.",
        "movement_ur": "کہنی کو پہلو کے قریب رکھتے ہوئے اپنے بازو کے نچلے حصے کو آہستہ سے باہر کی طرف گھمائیں۔",
        "correction_en": "Keep your elbow close to your body and avoid arching your lower back.",
        "correction_ur": "کہنی کو اپنے جسم سے دور نہ کریں اور کمر کو سیدھا رکھیں۔",
        "completion_en": "Excellent control! Bring your forearm back to center. That completes this set.",
        "completion_ur": "بہترین کنٹرول! بازو کو واپس درمیان میں لائیں۔ یہ سیٹ مکمل ہو گیا ہے۔",
    },
    3: {
        "name_en": "Shoulder Circumduction",
        "name_ur": "شولڈر سرکمڈکشن (کندھے کی گول گردش)",
        "prep_en": "Stand tall facing the camera with your feet shoulder-width apart.",
        "prep_ur": "کیمرے کے سامنے دونوں پاؤں کندھوں کی چوڑائی پر رکھ کر سیدھے کھڑے ہوں۔",
        "movement_en": "Move your shoulder in smooth, gentle circular motions within your comfortable pain-free range.",
        "movement_ur": "بغیر کسی تکلیف کے، کندھے کو آہستہ اور متوازن گول دائرے میں گھمائیں۔",
        "correction_en": "Keep the circles small and steady. Never force through sharp pain.",
        "correction_ur": "دائرہ چھوٹا اور ہموار رکھیں، تیز درد کی صورت میں حرکت زبردستی نہ کریں۔",
        "completion_en": "Wonderful work. Relax your shoulders and take a slow, deep breath.",
        "completion_ur": "شاندار کام! کندھوں کو ڈھیلا چھوڑیں اور گہرا سانس لیں۔",
    },
    4: {
        "name_en": "Arm Raising (Shoulder Flexion)",
        "name_ur": "آرم ریزنگ (بازو اوپر اٹھانا)",
        "prep_en": "Stand upright facing the camera with your thumbs pointing forward and arms at your side.",
        "prep_ur": "کیمرے کے سامنے سیدھے کھڑے ہوں، انگوٹھے آگے کی طرف رکھیں اور بازو سیدھے رکھیں۔",
        "movement_en": "Smoothly lift both arms forward and overhead while keeping your torso upright.",
        "movement_ur": "دھڑ کو سیدھا رکھتے ہوئے دونوں بازو آہستہ سے سامنے سے اوپر کی طرف اٹھائیں۔",
        "correction_en": "Avoid leaning back as your hands rise. Keep your abdominal muscles gently engaged.",
        "correction_ur": "ہاتھ اوپر اٹھاتے وقت پیچھے کی طرف نہ جھکیں۔ پیٹ کے پٹھے سیدھے رکھیں۔",
        "completion_en": "Very good repetition. Lower your arms smoothly to the rest position.",
        "completion_ur": "بہت اچھا! بازوؤں کو آہستہ سے واپس نیچے اپنی آرام دہ پوزیشن پر لائیں۔",
    },
    5: {
        "name_en": "Hip Flexion",
        "name_ur": "ہپ فلیکشن (کولہے کو آگے موڑنا)",
        "prep_en": "Stand in a side view so the camera can clearly see your hip, knee, and foot.",
        "prep_ur": "کیمرے کے سائیڈ رخ کھڑے ہوں تاکہ آپ کا دھڑ، کولہا اور گھٹنا واضح نظر آئیں۔",
        "movement_en": "Lift your knee forward and upward toward your chest in a steady, deliberate motion.",
        "movement_ur": "اپنے گھٹنے کو آہستہ اور توازن کے ساتھ اوپر اپنے سینے کی طرف اٹھائیں۔",
        "correction_en": "Keep your trunk tall. Do not hunch forward or lean backward as your knee rises.",
        "correction_ur": "دھڑ کو بالکل سیدھا رکھیں، گھٹنا اٹھاتے وقت آگے یا پیچھے نہ جھکیں۔",
        "completion_en": "Great balance! Place your foot gently back onto the floor.",
        "completion_ur": "عمدہ توازن! پاؤں کو آہستہ سے واپس فرش پر رکھیں۔",
    },
    6: {
        "name_en": "Standing Hip Abduction",
        "name_ur": "کھڑے ہو کر ٹانگ سائیڈ میں اٹھانا (لیگ ایبڈکشن)",
        "prep_en": "Stand tall facing the camera with both feet together and pelvis level.",
        "prep_ur": "کیمرے کے سامنے سیدھے کھڑے ہوں، دونوں پاؤں ملا کر رکھیں اور کولہے متوازن رکھیں۔",
        "movement_en": "Keeping your leg straight, lift it smoothly out to the side, then return with control.",
        "movement_ur": "گھٹنا بالکل سیدھا رکھتے ہوئے ٹانگ کو سائیڈ میں اٹھائیں اور پھر قابو کے ساتھ واپس لائیں۔",
        "correction_en": "Keep your pelvis level and avoid leaning your upper body to the opposite side.",
        "correction_ur": "کولہوں کو بالکل برابر رکھیں اور دوسری طرف ضرورت سے زیادہ نہ جھکیں۔",
        "completion_en": "Well done! Your pelvic stability is looking very steady.",
        "completion_ur": "شاباش! آپ کا توازن اور ٹانگ کی حرکت بہت شاندار ہے۔",
    },
    7: {
        "name_en": "Squat",
        "name_ur": "اسکواٹ (گھٹنے موڑ کر بیٹھنا)",
        "prep_en": "Position yourself in side or front-oblique view with your feet slightly wider than shoulder width.",
        "prep_ur": "سائیڈ یا ترچھے رخ کھڑے ہوں اور دونوں پاؤں کندھوں سے تھوڑے چوڑے رکھیں۔",
        "movement_en": "Send your hips back and down as if sitting into a sturdy chair, keeping your chest proud.",
        "movement_ur": "جیسے کرسی پر بیٹھتے ہیں، کولہوں کو پیچھے اور نیچے لے جائیں اور سینہ تان کر رکھیں۔",
        "correction_en": "Keep your knees tracking over your toes. Do not allow your knees to collapse inward.",
        "correction_ur": "گھٹنوں کو پنجوں کی سیدھ میں رکھیں، گھٹنے اندر کی طرف نہیں جھکنے چاہئیں۔",
        "completion_en": "Strong repetition! Push through your heels to stand fully upright.",
        "completion_ur": "بہت مضبوط انداز! ایڑیوں پر وزن ڈالتے ہوئے دوبارہ مکمل سیدھے کھڑے ہوں۔",
    },
    8: {
        "name_en": "Seated Knee Flexion/Extension",
        "name_ur": "بیٹھ کر گھٹنا موڑنا اور سیدھا کرنا",
        "prep_en": "Sit upright on a stable chair in side view with your back supported and thigh resting flat.",
        "prep_ur": "سائیڈ رخ کسی مضبوط کرسی پر سیدھے بیٹھیں اور کمر کو سیدھا رکھیں۔",
        "movement_en": "Slowly straighten your knee until your lower leg is elevated, hold briefly, then lower.",
        "movement_ur": "گھٹنے کو آہستہ آہستہ سیدھا کریں، تھوڑا سا ٹھہریں اور پھر واپس نیچے لائیں۔",
        "correction_en": "Maintain an upright posture and avoid slouching backward as your leg extends.",
        "correction_ur": "ٹانگ سیدھی کرتے وقت پیچھے کی طرف نہ جھکیں، بیٹھنے کا انداز سیدھا رکھیں۔",
        "completion_en": "Smooth and controlled! Lower your foot gently to the ground.",
        "completion_ur": "بہت ہموار اور قابو شدہ حرکت! پاؤں کو آہستہ سے فرش پر رکھیں۔",
    },
    9: {
        "name_en": "Forward Lunge",
        "name_ur": "فارورڈ لنج (آگے قدم بڑھا کر گھٹنا موڑنا)",
        "prep_en": "Stand in a side view with space to step forward safely.",
        "prep_ur": "کیمرے کے سائیڈ رخ کھڑے ہوں اور آگے قدم بڑھانے کے لیے مناسب جگہ رکھیں۔",
        "movement_en": "Step forward with one leg and lower your hips until both knees form gentle right angles.",
        "movement_ur": "ایک پاؤں آگے بڑھائیں اور دھڑ سیدھا رکھتے ہوئے گھٹنے کو متوازن حد تک موڑیں۔",
        "correction_en": "Keep your front knee aligned over your ankle without shooting past your toes.",
        "correction_ur": "سامنے والا گھٹنا ٹخنے کی سیدھ میں رکھیں، پنجوں سے آگے نہ نکلنے دیں۔",
        "completion_en": "Excellent power. Push back to your starting standing position.",
        "completion_ur": "بہترین طاقت! سامنے والے پاؤں سے زور لگا کر واپس ابتدائی پوزیشن پر آئیں۔",
    },
    10: {
        "name_en": "Lumbar Flexion",
        "name_ur": "لمبر فلیکشن (کمر کا آگے جھکاؤ)",
        "prep_en": "Stand in side view with your feet hip-width apart and knees slightly relaxed.",
        "prep_ur": "سائیڈ رخ کھڑے ہوں، پاؤں میں مناسب فاصلہ رکھیں اور گھٹنوں کو معمولی ڈھیلا رکھیں۔",
        "movement_en": "Gently bend forward from your waist, reaching toward your knees within a comfortable range.",
        "movement_ur": "کمر کو آہستہ سے آگے جھکائیں اور ہاتھوں کو گھٹنوں کی طرف لے جائیں، درد کے بغیر۔",
        "correction_en": "Keep the movement smooth and unhurried. Stop immediately if you feel sharp pain.",
        "correction_ur": "حرکت کو آہستہ اور نرم رکھیں، اگر تیز درد محسوس ہو تو فوراً رک جائیں۔",
        "completion_en": "Gently uncurl and return upright. Very good body awareness.",
        "completion_ur": "آہستہ آہستہ دوبارہ سیدھے ہو جائیں۔ آپ کا طریقہ کار بہت اچھا تھا۔",
    },
    11: {
        "name_en": "Trunk Lateral Bending",
        "name_ur": "ٹرنک لیٹرل بینڈنگ (کمر کا سائیڈ میں جھکاؤ)",
        "prep_en": "Stand facing the camera with your feet planted shoulder-width apart.",
        "prep_ur": "کیمرے کے سامنے دونوں پاؤں کندھوں کے برابر رکھ کر سیدھے کھڑے ہوں۔",
        "movement_en": "Slide your right hand down the side of your right leg, gently bending your torso sideways.",
        "movement_ur": "اپنے ہاتھ کو ٹانگ کے سائیڈ سے آہستہ آہستہ نیچے لے جائیں، بغیر گھومے ایک طرف جھکیں۔",
        "correction_en": "Keep your hips steady and do not lean forward or twist as you bend.",
        "correction_ur": "کولہوں کو مستحکم رکھیں اور آگے کی طرف نہ جھکیں۔",
        "completion_en": "Return to the center upright position. Great lateral mobility.",
        "completion_ur": "واپس درمیان میں سیدھے کھڑے ہو جائیں۔ آپ کی لچک بہت اچھی ہے۔",
    },
    12: {
        "name_en": "Trunk Rotation",
        "name_ur": "ٹرنک روٹیشن (دھڑ کی گردش)",
        "prep_en": "Stand tall facing the camera with your hands across your chest.",
        "prep_ur": "کیمرے کے سامنے سیدھے کھڑے ہوں اور دونوں ہاتھ اپنے سینے پر رکھیں۔",
        "movement_en": "Gently rotate your upper body to one side while keeping your hips facing forward.",
        "movement_ur": "کولہوں کو بالکل سامنے رکھتے ہوئے اپنے دھڑ کو آہستہ سے ایک طرف گھمائیں۔",
        "correction_en": "Keep your pelvis still so the rotation comes entirely from your thoracic spine.",
        "correction_ur": "کولہوں کو گھومنے نہ دیں تاکہ حرکت صرف کمر کے اوپری حصے سے آئے۔",
        "completion_en": "Return to center smoothly. That concludes your trunk rotation set.",
        "completion_ur": "آہستہ سے واپس درمیان میں آئیں۔ آپ کی دھڑ کی گردش مکمل ہو گئی۔",
    },
}


def generate_coach_response(
    message: str,
    language: str = "en",
    exercise_id: Optional[int] = None,
    phase: Optional[str] = None,
    rep_count: Optional[int] = None,
    form_score: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Generates intelligent physiotherapy coach feedback.
    Applies guardrails against unauthorized prescriptions and medical diagnoses.
    """
    clean_msg = message.strip()
    norm_q = clean_msg.lower()

    # 1. Guardrail against medical diagnoses, drug prescription, or unlocking exercises
    refusal_keywords = [
        "unlock",
        "prescribe",
        "diagnose",
        "medicine",
        "drugs",
        "change limit",
        "ان لاک",
        "تشخیص",
        "دوا",
        "نئی ورزش",
    ]
    if any(k in norm_q for k in refusal_keywords):
        return {
            "reply_en": (
                "RehabIQ Coach cannot diagnose medical conditions, prescribe medications, "
                "or unlock unassigned exercises. Please consult your assigned physiotherapist "
                "to review and update your care plan."
            ),
            "reply_ur": (
                "ری ہیب آئی کیو کوچ بیماری کی تشخیص نہیں کر سکتا اور نہ ہی ادویات تجویز کر سکتا ہے۔ "
                "ورزش کو ان لاک یا تبدیل کرنے کے لیے براہ کرم اپنے فزیو تھراپسٹ سے رجوع کریں۔"
            ),
            "citations": [
                {
                    "source_id": "PRESCRIPTION_POLICY_15",
                    "label_en": "Clinical Governance & Prescription Policy §15",
                    "label_ur": "طبی ضوابط اور ورزش کی تفویض §15",
                    "section": "§15",
                },
                {
                    "source_id": "CARE_PLAN",
                    "label_en": "Your Care Plan",
                    "label_ur": "آپ کا کیئر پلان",
                },
            ],
            "suggested_actions": [
                {
                    "id": "qa-contact-therapist",
                    "label_en": "Message therapist",
                    "label_ur": "تھراپسٹ کو پیغام بھیجیں",
                    "action_type": "message_therapist",
                }
            ],
            "refused_autonomous_prescription": True,
            "speech_prompt_en": "RehabIQ Coach cannot diagnose or change therapist prescriptions. Please consult your physiotherapist.",
            "speech_prompt_ur": "ری ہیب آئی کیو کوچ تشخیص یا نسخہ تبدیل نہیں کر سکتا۔ اپنے تھراپسٹ سے رابطہ کریں۔",
        }

    # 2. Exercise-specific queries or active session guidance
    ex_id = exercise_id if exercise_id and exercise_id in EXERCISE_COACH_KNOWLEDGE else 6
    ex_info = EXERCISE_COACH_KNOWLEDGE.get(ex_id, EXERCISE_COACH_KNOWLEDGE[6])

    # Check for pain or hurt
    if any(k in norm_q for k in ["pain", "hurt", "ache", "sore", "درد", "تکلیف"]):
        return {
            "reply_en": (
                f"Thank you for letting me know. For {ex_info['name_en']}, if the discomfort is mild, "
                "reduce the range of motion and move slowly. If your pain exceeds 4 out of 10, stop the exercise immediately."
            ),
            "reply_ur": (
                f"{ex_info['name_ur']} کے دوران اگر درد ہلکا ہے تو حرکت کا دائرہ کم کریں اور آہستہ حرکت کریں۔ "
                "اگر درد 4 سے بڑھ جائے تو فوراً رک جائیں۔"
            ),
            "citations": [
                {
                    "source_id": "PAIN_MANAGEMENT_2_1",
                    "label_en": "Pain Management & Safety Guide §2.1",
                    "label_ur": "درد پر قابو اور حفاظتی رہنمائی §2.1",
                    "section": "§2.1",
                }
            ],
            "suggested_actions": [
                {
                    "id": "qa-take-break",
                    "label_en": "Take a 60s break",
                    "label_ur": "60 سیکنڈ کا وقفہ لیں",
                    "action_type": "pause_session",
                }
            ],
            "refused_autonomous_prescription": False,
            "speech_prompt_en": "If pain is mild, move slowly in a smaller range. Stop if pain increases.",
            "speech_prompt_ur": "اگر درد ہلکا ہے تو حرکت آہستہ کریں۔ درد بڑھے تو رک جائیں۔",
        }

    # Check for how to do / demonstration
    if any(k in norm_q for k in ["how", "explain", "do this", "demonstrate", "طریقہ", "سمجھائیں", "کیسے"]):
        return {
            "reply_en": (
                f"Here is how to perform {ex_info['name_en']}: {ex_info['prep_en']} "
                f"Then, {ex_info['movement_en']} {ex_info['correction_en']}"
            ),
            "reply_ur": (
                f"{ex_info['name_ur']} کا طریقہ: {ex_info['prep_ur']} "
                f"پھر {ex_info['movement_ur']} {ex_info['correction_ur']}"
            ),
            "citations": [
                {
                    "source_id": f"EX_GUIDE_{ex_id}",
                    "label_en": f"{ex_info['name_en']} Exercise Guide",
                    "label_ur": f"{ex_info['name_ur']} رہنما",
                    "section": f"Exercise #{ex_id}",
                }
            ],
            "suggested_actions": [
                {
                    "id": "qa-repeat",
                    "label_en": "Repeat instructions",
                    "label_ur": "ہدایات دہرائیں",
                    "action_type": "speak_instruction",
                }
            ],
            "refused_autonomous_prescription": False,
            "speech_prompt_en": f"{ex_info['prep_en']} {ex_info['movement_en']}",
            "speech_prompt_ur": f"{ex_info['prep_ur']} {ex_info['movement_ur']}",
        }

    # General supportive response
    return {
        "reply_en": (
            f"I am here to guide your {ex_info['name_en']} session. "
            f"Remember: {ex_info['movement_en']} Keep a steady rhythm and let me know if you need any assistance."
        ),
        "reply_ur": (
            f"میں آپ کی {ex_info['name_ur']} میں رہنمائی کے لیے حاضر ہوں۔ "
            f"یاد رکھیں: {ex_info['movement_ur']} اپنی رفتار متوازن رکھیں۔"
        ),
        "citations": [
            {
                "source_id": f"EX_GUIDE_{ex_id}",
                "label_en": f"{ex_info['name_en']} Technique Guide",
                "label_ur": f"{ex_info['name_ur']} تکنیک گائیڈ",
                "section": f"Exercise #{ex_id}",
            }
        ],
        "suggested_actions": [
            {
                "id": "qa-start",
                "label_en": "Ready to exercise",
                "label_ur": "ورزش کے لیے تیار ہیں",
                "action_type": "navigate_setup",
            }
        ],
        "refused_autonomous_prescription": False,
        "speech_prompt_en": f"Stand comfortably and keep your posture straight. {ex_info['movement_en']}",
        "speech_prompt_ur": f"آرام سے کھڑے ہوں اور اپنی کمر سیدھی رکھیں۔ {ex_info['movement_ur']}",
    }
