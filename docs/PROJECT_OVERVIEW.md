# Project Overview — RehabIQ Patient Mobile Application

## 1. Purpose & Motivation

Patients recovering from orthopedic injury, surgery, or chronic musculoskeletal conditions in Pakistan (particularly in Abbottabad and the wider KP region) are frequently prescribed home exercise regimens between physiotherapy visits. Due to travel distance and clinic costs, frequent in-person supervision is often impractical, leading to unmonitored or incorrect exercise execution.

**RehabIQ** provides a bilingual (Urdu and English) tele-rehabilitation patient mobile application that uses an ordinary smartphone camera and pose estimation to guide patients through therapist-assigned exercises at home, while reporting session summaries and consent-controlled evidence back to their physiotherapist.

---

## 2. Project Objectives (Section 3 of Proposal)

- **OBJ-01**: Pose-estimation and normalization pipeline mapping MediaPipe Pose Landmarker (primary) and YOLO26n-Pose (comparison/fallback) outputs into a **Common 17-joint representation** across all 12 exercises, with capture-quality checks for partial framing, low lighting, and landmark loss.
- **OBJ-02**: Controlled comparison and integration architecture for **six temporal models** (**Vanilla RNN, LSTM, GRU, BiLSTM, BiGRU, and TCN**) on normalized pose-sequence windows for correct/incorrect repetition classification, exported to ONNX for on-device inference via `onnxruntime-react-native`.
- **OBJ-03**: Separate rule-based repetition counter and predefined movement-error detector with continuous bilingual (Urdu/English) voice feedback during movement.
- **OBJ-04**: Therapist-controlled exercise assignment and locking, consent-based original video sharing or detailed report-only sharing, approved recommendation display, and citation-grounded RAG assistant.

---

## 3. Fixed 12-Exercise Shortlist (Section 7.1, Table 7.1)

| # | Exercise Name | Rehabilitation Domain | Candidate Dataset | Recommended Camera Setup |
|---|---|---|---|---|
| 1 | **Shoulder Abduction** | Shoulder and upper body | MobiPhysio [7] | Frontal; keep both shoulders, elbows and wrists visible. |
| 2 | **Shoulder External Rotation** | Shoulder and upper body | MobiPhysio [7] | Frontal or slight oblique; keep upper arms and forearms visible. |
| 3 | **Shoulder Circumduction** | Shoulder and upper body | MobiPhysio [7] | Frontal; frame head to waist with both arms unobstructed. |
| 4 | **Arm Raising** | Shoulder and upper body | KIMORE [20] | Frontal; include head, shoulders, elbows and hands. |
| 5 | **Hip Flexion** | Hip and lower limb | MobiPhysio [7] | Side view; include trunk, hip, knee and foot. |
| 6 | **Leg Abduction** | Hip and lower limb | REHAB24-6 [6] | Frontal; include pelvis and both legs/feet. |
| 7 | **Squat** | Hip and lower limb | REHAB24-6 [6] | Side or front-oblique; keep head, hips, knees and feet in frame. |
| 8 | **Seated Knee Flexion/Extension** | Hip and lower limb | 3D-HPE | Side view for project recordings; keep hip, knee and ankle visible. |
| 9 | **Forward Lunge** | Hip and lower limb | ExeCheck [21] | Side or front-oblique; full body and both feet visible. |
| 10 | **Lumbar Flexion** | Back and trunk | MobiPhysio [7] | Side view; include shoulders, hips and pelvis. |
| 11 | **Trunk Lateral Bending** | Back and trunk | KIMORE [20] | Frontal; keep shoulders, pelvis and both sides of trunk visible. |
| 12 | **Trunk Rotation** | Back and trunk | KIMORE [20] | Frontal or slight oblique; include shoulders and pelvis. |
