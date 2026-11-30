import { Joint17Name, TemporalModelName } from '../types';

export const COMMON_17_JOINTS: Joint17Name[] = [
  'nose',
  'left_eye',
  'right_eye',
  'left_ear',
  'right_ear',
  'left_shoulder',
  'right_shoulder',
  'left_elbow',
  'right_elbow',
  'left_wrist',
  'right_wrist',
  'left_hip',
  'right_hip',
  'left_knee',
  'right_knee',
  'left_ankle',
  'right_ankle',
];

/**
 * Maps Common 17-Joint names to MediaPipe Pose Landmarker (33-keypoint BlazePose) indices.
 */
export const MEDIAPIPE_TO_17_JOINT_MAP: Record<Joint17Name, number> = {
  nose: 0,
  left_eye: 2,
  right_eye: 5,
  left_ear: 7,
  right_ear: 8,
  left_shoulder: 11,
  right_shoulder: 12,
  left_elbow: 13,
  right_elbow: 14,
  left_wrist: 15,
  right_wrist: 16,
  left_hip: 23,
  right_hip: 24,
  left_knee: 25,
  right_knee: 26,
  left_ankle: 27,
  right_ankle: 28,
};

/**
 * Maps Common 17-Joint names to Ultralytics YOLO26n-Pose (17 COCO keypoints) indices.
 */
export const YOLO26N_TO_17_JOINT_MAP: Record<Joint17Name, number> = {
  nose: 0,
  left_eye: 1,
  right_eye: 2,
  left_ear: 3,
  right_ear: 4,
  left_shoulder: 5,
  right_shoulder: 6,
  left_elbow: 7,
  right_elbow: 8,
  left_wrist: 9,
  right_wrist: 10,
  left_hip: 11,
  right_hip: 12,
  left_knee: 13,
  right_knee: 14,
  left_ankle: 15,
  right_ankle: 16,
};

/**
 * Skeleton bone connections for 17-joint rendering (Figure A1 ghost-pose & Figure A2 live tracking).
 */
export const SKELETON_17_BONES: Array<[Joint17Name, Joint17Name]> = [
  ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_elbow'],
  ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'],
  ['right_elbow', 'right_wrist'],
  ['left_shoulder', 'left_hip'],
  ['right_shoulder', 'right_hip'],
  ['left_hip', 'right_hip'],
  ['left_hip', 'left_knee'],
  ['left_knee', 'left_ankle'],
  ['right_hip', 'right_knee'],
  ['right_knee', 'right_ankle'],
];

/**
 * Six temporal sequence models evaluated in RehabIQ (Section 3 OBJ-02, Section 8 FR-02).
 */
export const SIX_TEMPORAL_MODELS: TemporalModelName[] = [
  'Vanilla RNN',
  'LSTM',
  'GRU',
  'BiLSTM',
  'BiGRU',
  'TCN',
];

/**
 * Validation-bounded capture quality and short-gap interpolation limits (Section 10.2 & 11).
 */
export const CAPTURE_QUALITY_CONSTANTS = {
  MIN_JOINT_CONFIDENCE: 0.35, // Validated for real-world camera lighting & Apple Vision confidence bounds
  MAX_SHORT_GAP_FRAMES: 4, // Brief missing intervals <= 4 frames may be linearly interpolated; longer gaps pause scoring
  MIN_BRIGHTNESS: 0.25,
  MAX_BRIGHTNESS: 0.92,
  MIN_SHARPNESS: 0.30,
  MIN_BBOX_HEIGHT_RATIO: 0.42,
  MAX_BBOX_HEIGHT_RATIO: 0.94,
  SEQUENCE_WINDOW_LENGTH: 30, // frames per movement sequence window
};
