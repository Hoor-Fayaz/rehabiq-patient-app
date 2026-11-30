import { FIXED_12_EXERCISES } from '../../constants/exercises';
import { CoachChatMessage, RAGCitation, SupportedLanguage } from '../../types';
import { apiClient } from '../api/apiClient';

export interface KnowledgeBaseDocument {
  doc_id: string;
  title_en: string;
  title_ur: string;
  section: string;
  keywords: string[];
  content_en: string;
  content_ur: string;
}

/**
 * Curated physiotherapy knowledge base entries covering safety guidance, camera setup,
 * and the 12 approved exercises (Section 15, page 18).
 */
export const CURATED_PHYSIO_KNOWLEDGE_BASE: KnowledgeBaseDocument[] = [
  {
    doc_id: 'KNEE_SAFETY_2_1',
    title_en: 'Knee safety guide §2.1',
    title_ur: 'گھٹنے کی حفاظت کا رہنما §2.1',
    section: '§2.1',
    keywords: ['pain', 'knee', 'hurt', 'ache', 'درد', 'گھٹنے', 'گھٹنا', 'تکلیف'],
    content_en:
      'Thanks for telling me. If the pain is mild, reduce the range and move slowly. Stop if it rises above 4/10.',
    content_ur:
      'اگر درد ہلکا ہے تو حرکت کم اور آہستہ کریں۔ درد 4 سے بڑھے تو رک جائیں۔',
  },
  {
    doc_id: 'CAMERA_SETUP_10_2',
    title_en: 'Camera setup guide §10.2',
    title_ur: 'کیمرہ سیٹ اپ گائیڈ §10.2',
    section: '§10.2',
    keywords: ['camera', 'setup', 'distance', 'light', 'view', 'کیمرہ', 'فاصلہ', 'روشنی'],
    content_en:
      'Place the phone on a stable support around hip-to-chest height about 2 meters away with even room lighting. Ensure required joints for your assigned exercise remain inside the frame.',
    content_ur:
      'فون کو تقریباً 2 میٹر کے فاصلے پر مستحکم جگہ پر رکھیں اور مناسب روشنی کا انتظام کریں تاکہ مطلوبہ جوڑ واضح نظر آئیں۔',
  },
  {
    doc_id: 'PRESCRIPTION_POLICY_15',
    title_en: 'Clinical governance & prescription policy §15',
    title_ur: 'طبی ضوابط اور ورزش کی تفویض §15',
    section: '§15',
    keywords: [
      'unlock',
      'prescribe',
      'new exercise',
      'diagnose',
      'change limit',
      'ان لاک',
      'نئی ورزش',
      'تشخیص',
    ],
    content_en:
      'RehabIQ Coach cannot diagnose medical conditions, unlock unassigned exercises, or change therapist-defined movement limits. Please consult your assigned physiotherapist to adjust your exercise plan.',
    content_ur:
      'ری ہیب آئی کیو کوچ بیماری کی تشخیص نہیں کر سکتا اور نہ ہی خود سے نئی ورزش ان لاک یا تبدیل کر سکتا ہے۔ براہ کرم اپنے فزیو تھراپسٹ سے رجوع کریں۔',
  },
  ...FIXED_12_EXERCISES.map(ex => ({
    doc_id: `EX_GUIDE_${ex.exercise_id}`,
    title_en: `${ex.name} Guide (Table 7.1 #${ex.exercise_id})`,
    title_ur: `${ex.name_ur} گائیڈ (#${ex.exercise_id})`,
    section: `Table 7.1 #${ex.exercise_id}`,
    keywords: [
      ex.name.toLowerCase(),
      ...(ex.clinical_alias ? [ex.clinical_alias.toLowerCase()] : []),
      ...ex.name.toLowerCase().split(' '),
      ex.name_ur,
    ],
    content_en: `${ex.name}: ${ex.instructions_en} Recommended camera view: ${ex.recommended_camera_setup} Default target range: ${ex.default_target_range}°.`,
    content_ur: `${ex.name_ur}: ${ex.instructions_ur} کیمرہ سیٹ اپ: ${ex.recommended_camera_setup_ur} ہدف زاویہ: ${ex.default_target_range}°۔`,
  })),
];

export interface RAGQueryResponse {
  answer_en: string;
  answer_ur: string;
  citations: RAGCitation[];
  refused_autonomous_prescription: boolean;
}

/**
 * Local deterministic retrieval fallback over the curated knowledge base when querying offline or validating citations.
 */
export function retrieveFromCuratedKnowledgeBase(query: string): RAGQueryResponse {
  const normalized = query.trim().toLowerCase();

  // Guardrail check: never prescribe or unlock exercises or diagnose
  const isPrescriptionRequest = [
    'unlock',
    'prescribe',
    'assign me',
    'diagnose',
    'ان لاک',
    'نئی ورزش دیں',
    'تشخیص کریں',
  ].some(term => normalized.includes(term));

  if (isPrescriptionRequest) {
    const policyDoc = CURATED_PHYSIO_KNOWLEDGE_BASE[2];
    return {
      answer_en: policyDoc.content_en,
      answer_ur: policyDoc.content_ur,
      citations: [
        {
          source_id: policyDoc.doc_id,
          label_en: policyDoc.title_en,
          label_ur: policyDoc.title_ur,
          section: policyDoc.section,
        },
        {
          source_id: 'CARE_PLAN',
          label_en: 'Your care plan',
          label_ur: 'آپ کا کیئر پلان',
        },
      ],
      refused_autonomous_prescription: true,
    };
  }

  // Score documents by keyword overlap
  let bestDoc = CURATED_PHYSIO_KNOWLEDGE_BASE[0];
  let bestScore = 0;

  for (const doc of CURATED_PHYSIO_KNOWLEDGE_BASE) {
    let score = 0;
    for (const kw of doc.keywords) {
      if (normalized.includes(kw.toLowerCase())) {
        score += kw.length > 4 ? 3 : 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestDoc = doc;
    }
  }

  return {
    answer_en: bestDoc.content_en,
    answer_ur: bestDoc.content_ur,
    citations: [
      {
        source_id: bestDoc.doc_id,
        label_en: bestDoc.title_en,
        label_ur: bestDoc.title_ur,
        section: bestDoc.section,
      },
      {
        source_id: 'CARE_PLAN',
        label_en: 'Your care plan',
        label_ur: 'آپ کا کیئر پلان',
      },
    ],
    refused_autonomous_prescription: false,
  };
}

export class RAGCoachService {
  /**
   * Queries the FastAPI LangChain/LangGraph + FAISS RAG endpoint (/api/v1/rag/ask).
   */
  public async askCoach(
    question: string,
    language: SupportedLanguage,
  ): Promise<CoachChatMessage> {
    try {
      const response = await apiClient.request<RAGQueryResponse>('/rag/ask', {
        method: 'POST',
        body: JSON.stringify({
          question,
          language,
        }),
      });

      return {
        id: `coach-${Date.now()}`,
        sender: 'coach',
        text_en: response.answer_en,
        text_ur: response.answer_ur,
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
        citations: response.citations,
        quick_actions: [
          {
            id: 'qa-show',
            label_en: 'Show me how',
            label_ur: 'طریقہ دکھائیں',
            action_type: 'show_exercise_guide',
          },
          {
            id: 'qa-msg',
            label_en: 'Message my therapist',
            label_ur: 'تھراپسٹ کو پیغام بھیجیں',
            action_type: 'message_therapist',
          },
        ],
      };
    } catch {
      // If backend is unreachable, use the local curated knowledge base retriever with explicit citation
      const localResult = retrieveFromCuratedKnowledgeBase(question);
      return {
        id: `coach-${Date.now()}`,
        sender: 'coach',
        text_en: localResult.answer_en,
        text_ur: localResult.answer_ur,
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
        citations: localResult.citations,
        quick_actions: [
          {
            id: 'qa-show',
            label_en: 'Show me how',
            label_ur: 'طریقہ دکھائیں',
            action_type: 'show_exercise_guide',
          },
          {
            id: 'qa-msg',
            label_en: 'Message my therapist',
            label_ur: 'تھراپسٹ کو پیغام بھیجیں',
            action_type: 'message_therapist',
          },
        ],
      };
    }
  }
}

export const ragCoachService = new RAGCoachService();
