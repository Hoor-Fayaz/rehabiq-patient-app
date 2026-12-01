# RehabIQ — Physical iPhone 15 Pro Max Verification Checklist (macOS + Xcode)

Because iOS compilation, CocoaPods linking, and physical iPhone deployment require macOS and Xcode, execute the following checklist on macOS with your iPhone 15 Pro Max connected via USB.

---

## 1. Build & Install on Physical iPhone 15 Pro Max (macOS)

```bash
# 1. Pull latest verified workspace and install JS packages
npm ci --legacy-peer-deps

# 2. Install iOS CocoaPods (links onnxruntime-react-native & VisionCamera)
cd ios && pod install && cd ..

# 3. Verify bundled model asset is present in Xcode resources
ls -lh ios/RehabIQ/Models/rehabiq_mobiphysio_quality_v1.onnx
shasum -a 256 ios/RehabIQ/Models/rehabiq_mobiphysio_quality_v1.onnx
# Expected size: 1,001,076 bytes
# Expected SHA-256: 68359d74bd4c9eca2c04f6ec96ac33944d460c2eb7ba02f53aa22f790b7d404f

# 4. Build and install on connected physical iPhone 15 Pro Max
npx react-native run-ios --device
```

---

## 2. On-Device ONNX Model Parity & Latency Check

1. Invoke `runMobiPhysioOnDeviceVerification()` from `src/services/ai/mobiphysioOnnxVerifier.ts` on the iPhone 15 Pro Max.
2. Confirm `modelPath` resolves inside `RehabIQ.app/` (local bundle, zero network download).
3. Record actual hardware measurements:
   - Cold session initialization latency (ms): `_____ ms`
   - Warm session reuse latency (ms): `_____ ms`
   - Per-exercise inference latency & parity (`absDiff <= 1e-3` vs host ONNX Runtime 1.24.3):
     - [ ] `Hip_Flexion (id=0)` expected `86.8783` — measured: `_____` (`_____ ms`)
     - [ ] `Lumbar_Flexion (id=1)` expected `95.4970` — measured: `_____` (`_____ ms`)
     - [ ] `Shoulder_Abduction (id=2)` expected `84.5075` — measured: `_____` (`_____ ms`)
     - [ ] `Shoulder_Circumduction (id=3)` expected `85.4932` — measured: `_____` (`_____ ms`)
     - [ ] `Shoulder_External_Rotation (id=4)` expected `80.8770` — measured: `_____` (`_____ ms`)

---

## 3. Live Camera, Pose Pipeline & Safety Verification Checklist

- [ ] **Camera permissions & preview:** Front and rear cameras open smoothly at ~30 FPS; skeleton overlay (`LiveSkeletonOverlay`) aligns over patient body with zero crash.
- [ ] **Rolling 144-frame buffer:** Start a supported exercise (e.g. `Shoulder Abduction`), confirm HUD displays `Collecting sequence: N/144`, then shows a finite numeric `AI Quality` score (without invented labels like Excellent/Good/Poor) once 144 valid frames are buffered.
- [ ] **Stale-landmark & reacquisition check:** Walk out of frame -> confirm session state transitions to `Insufficient Tracking`, buffer resets to `0/144`, voice coaching stops immediately. Walk back into frame -> confirm patient is reacquired cleanly without stale frames.
- [ ] **Exercise switch reset:** Switch from `Shoulder Abduction` to `Hip Flexion` -> confirm sequence buffer resets to `0/144` and `exercise_id` switches cleanly from `2` to `0`.
- [ ] **Unsupported exercise safety:** Start `Leg Abduction` (`id=6`) or `Squat` (`id=7`) -> confirm HUD displays `Rule-based tracking (5-exercise AI model N/A)`, ONNX model is NOT called, and existing rule-based rep counting works normally.
- [ ] **Protocol governance check:** Before therapist approval, confirm `Protocol pending physiotherapist approval` badge displays and no unapproved clinical rule fires. After therapist approves a protocol via backend dashboard API, confirm `Therapist-approved protocol active` displays and approved EN/UR correction speaks once with cooldown suppression.
- [ ] **Discomfort safety pause:** Tap `!` (`Pain / Discomfort`) -> confirm session immediately pauses, displays non-diagnostic stop/pause banner instructing patient to follow physiotherapist guidance, and speaks pause cue in active language (EN or Urdu RTL).
- [ ] **Session completion & backend sync:** Complete session -> confirm `assessment_report` persists to FastAPI backend with separate `model_assessment` (`is_clinically_validated: false`), `rule_observations`, `tracking_quality`, and `patient_reported` sections visible to the assigned therapist.
- [ ] **Coordinate/Domain verification note:** Observe live predictions on Apple Vision 2D (`z = 0`) and side-view exercises (`Hip Flexion`, `Lumbar Flexion`) and document whether live camera predictions match expected clinical scoring behavior before wider deployment.
