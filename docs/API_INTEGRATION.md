# API Integration & Database Architecture — RehabIQ

## 1. Conceptual Entity-Relationship Alignment (Figure 3, Page 13)

Both the mobile TypeScript data models (`src/types/index.ts`) and the FastAPI SQLAlchemy 2 ORM models (`backend/app/models.py`) implement the exact nine conceptual entities specified in Figure 3 (page 13):

1. `THERAPIST` (`therapist_id`, `full_name`, `organization`, `login_email`)
2. `PATIENT` (`patient_id`, `therapist_id`, `full_name`, `preferred_language`)
3. `RECOMMENDATION` (`recommendation_id`, `patient_id`, `approved_by`, `draft_text`, `status`)
4. `EXERCISE` (`exercise_id`, `name`, `target_area`, `capture_view`, `default_target_range`)
5. `EXERCISE_ASSIGNMENT` (`assignment_id`, `patient_id`, `exercise_id`, `target_range`, `status`)
6. `SESSION` (`session_id`, `assignment_id`, `started_at`, `rep_count`, `mean_form_score`)
7. `REPETITION_METRIC` (`metric_id`, `session_id`, `rep_no`, `form_score`, `violation_flags`)
8. `SHARE_PREFERENCE` (`share_id`, `session_id`, `mode`, `consent_given`, `video_uri`)
9. `REPORT` (`report_id`, `session_id`, `summary_metrics`, `pose_evidence_uri`, `generated_at`)

---

## 2. REST API Endpoints (`backend/app/main.py` & `src/services/api/apiClient.ts`)

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Public | Authenticates patient credentials and returns a signed JWT Bearer token (`role: "patient"`) plus patient profile. |
| `GET` | `/api/v1/patients/me` | Bearer JWT | Returns the authenticated patient's profile and assigned physiotherapist info. |
| `PATCH` | `/api/v1/patients/me/language` | Bearer JWT | Updates `preferred_language` (`"en"` or `"ur"`). |
| `GET` | `/api/v1/patients/me/assignments` | Bearer JWT | Returns therapist-assigned `ExerciseAssignment` records (`locked` / `unlocked` status and `target_range`) for the 12 exercises. |
| `GET` | `/api/v1/patients/me/recommendations` | Bearer JWT | Returns therapist-approved (`status: "approved"`) recommendations for the patient. |
| `POST` | `/api/v1/sessions` | Bearer JWT | Validates that the exercise assignment is `unlocked` and stores a completed `Session` with `RepetitionMetric` rows. |
| `GET` | `/api/v1/sessions` | Bearer JWT | Returns the patient's previous session records, repetition metrics, and sharing status. |
| `POST` | `/api/v1/sessions/{session_id}/share` | Bearer JWT | Records explicit patient consent and sharing mode (`"video"` vs. `"report-only"`). In `"report-only"` mode, `video_uri` is strictly forced to `null`. |
| `POST` | `/api/v1/rag/ask` | Bearer JWT | Queries the curated physiotherapy knowledge base and returns bilingual answers with explicit citations (`RAGCitation[]`). |
