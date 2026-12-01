
# RehabIQ MobiPhysio Quality Regressor

## Model

- Version: 1.0.0
- Architecture: LSTM regression
- Format: ONNX
- ONNX opset: 17
- Runtime: ONNX Runtime
- Parameters in original PyTorch model: 525549

## Supported exercises

- Hip_Flexion (ID 0)
- Lumbar_Flexion (ID 1)
- Shoulder_Abduction (ID 2)
- Shoulder_Circumduction (ID 3)
- Shoulder_External_Rotation (ID 4)

This artifact supports the five exercises in the current MobiPhysio model.
It does not support the other exercises in the wider RehabIQ exercise library.

## Input

- `pose_sequence`: float32 `[B, 144, 17, 4]`
- `exercise_id`: int64 `[B]`

Channels per joint: x, y, z, confidence.

The pose input must use the same preprocessing pipeline as the training NPZ
files. Do not add feature-wise z-score normalization.

## Output

- `predicted_quality_score`: float32 `[B]`
- Original score scale, using the checkpoint score mean and standard deviation.
- The exported model does not clamp predictions.

## Verification

- Strict original checkpoint loading: passed.
- PyTorch wrapper parity: maximum difference 0.0000000000.
- ONNX parity on 108 labelled validation recordings: passed.
- Maximum ONNX/PyTorch difference: 0.0000076294.
- Dynamic batch tests: passed.

## Limitations

This is a research prototype, not a certified medical device.
Validation and previous held-out test results do not establish clinical
validity or safety. Predictions must not replace physiotherapist judgement.

The model is limited to the five listed MobiPhysio exercises.
