#import <VisionCamera/FrameProcessorPlugin.h>
#import <VisionCamera/FrameProcessorPluginRegistry.h>
#import <VisionCamera/Frame.h>
#import <Vision/Vision.h>

@interface HumanPoseDetectorPlugin : FrameProcessorPlugin
@end

/**
 * Returns the exact CGImagePropertyOrientation for Apple Vision based on UIImageOrientation and isMirrored flag.
 * CRITICAL: When isMirrored is YES (Front Camera in portrait), we MUST use kCGImagePropertyOrientationLeftMirrored.
 * Using unmirrored orientation on a mirrored buffer causes vertical/horizontal coordinate inversion
 * (e.g., hands raising upwards inverted into feet coordinates).
 */
static CGImagePropertyOrientation GetOptimalVisionOrientation(UIImageOrientation orientation, BOOL isMirrored) {
  if (isMirrored) {
    switch (orientation) {
      case UIImageOrientationUp:
      case UIImageOrientationUpMirrored:
        return kCGImagePropertyOrientationUpMirrored; // 2
      case UIImageOrientationDown:
      case UIImageOrientationDownMirrored:
        return kCGImagePropertyOrientationDownMirrored; // 4
      case UIImageOrientationLeft:
      case UIImageOrientationLeftMirrored:
        return kCGImagePropertyOrientationLeftMirrored; // 5 (Front camera portrait on iOS)
      case UIImageOrientationRight:
      case UIImageOrientationRightMirrored:
        return kCGImagePropertyOrientationRightMirrored; // 7
      default:
        return kCGImagePropertyOrientationLeftMirrored; // 5
    }
  } else {
    switch (orientation) {
      case UIImageOrientationUp:
        return kCGImagePropertyOrientationUp; // 1
      case UIImageOrientationDown:
        return kCGImagePropertyOrientationDown; // 3
      case UIImageOrientationLeft:
        return kCGImagePropertyOrientationLeft; // 8
      case UIImageOrientationRight:
        return kCGImagePropertyOrientationRight; // 6 (Back camera portrait on iOS)
      case UIImageOrientationUpMirrored:
        return kCGImagePropertyOrientationUpMirrored; // 2
      case UIImageOrientationDownMirrored:
        return kCGImagePropertyOrientationDownMirrored; // 4
      case UIImageOrientationLeftMirrored:
        return kCGImagePropertyOrientationLeftMirrored; // 5
      case UIImageOrientationRightMirrored:
        return kCGImagePropertyOrientationRightMirrored; // 7
      default:
        return kCGImagePropertyOrientationRight; // 6
    }
  }
}

@implementation HumanPoseDetectorPlugin {
  NSInteger _frameCounter;
}

- (instancetype)initWithProxy:(VisionCameraProxyHolder*)proxy withOptions:(NSDictionary*)options {
  self = [super initWithProxy:proxy withOptions:options];
  if (self) {
    _frameCounter = 0;
    NSLog(@"[HumanPoseDetectorPlugin] Native Vision Pose Plugin initialized successfully.");
  }
  return self;
}

- (id)callback:(Frame*)frame withArguments:(NSDictionary*)arguments {
  if (!frame || !frame.isValid) {
    return @[];
  }

  CMSampleBufferRef sampleBuffer = frame.buffer;
  if (!sampleBuffer) {
    return @[];
  }

  CVImageBufferRef imageBuffer = CMSampleBufferGetImageBuffer(sampleBuffer);
  if (!imageBuffer) {
    return @[];
  }

  _frameCounter++;

  // Calculate the authoritative orientation taking mirroring into account
  CGImagePropertyOrientation primaryOrientation = GetOptimalVisionOrientation(frame.orientation, frame.isMirrored);

  VNDetectHumanBodyPoseRequest *request = [[VNDetectHumanBodyPoseRequest alloc] init];
  VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCVPixelBuffer:imageBuffer orientation:primaryOrientation options:@{}];

  NSError *error = nil;
  [handler performRequests:@[request] error:&error];

  if (error || request.results.count == 0) {
    if (_frameCounter % 60 == 0) {
      NSLog(@"[HumanPoseDetectorPlugin] Frame #%ld: 0 persons detected (orient=%u, mirr=%d, error=%@)",
            (long)_frameCounter, (unsigned int)primaryOrientation, frame.isMirrored,
            error ? error.localizedDescription : @"none");
    }
    return @[];
  }

  NSMutableArray *people = [NSMutableArray array];

  for (VNHumanBodyPoseObservation *observation in request.results) {
    NSDictionary<VNHumanBodyPoseObservationJointName, VNRecognizedPoint *> *recognizedPoints = [observation recognizedPointsForGroupKey:VNRecognizedPointGroupKeyAll error:&error];
    if (error || !recognizedPoints) {
      continue;
    }

    NSMutableDictionary *jointsDict = [NSMutableDictionary dictionary];
    NSMutableArray *jointsList = [NSMutableArray array];

    // Authoritative 17-Joint extraction
    // Coordinate space:
    // Vision pt.x: 0.0 (left) to 1.0 (right) of oriented image
    // Vision pt.y: 0.0 (bottom / feet) to 1.0 (top / head)
    // Invert Y once: y_screen = 1.0 - pt.y -> 0.0 is top (head), 1.0 is bottom (feet)
    void (^extractJoint)(NSString *, VNHumanBodyPoseObservationJointName) = ^(NSString *key, VNHumanBodyPoseObservationJointName jointName) {
      VNRecognizedPoint *pt = recognizedPoints[jointName];
      if (pt && pt.confidence > 0.05) {
        NSDictionary *jointData = @{
          @"name": key,
          @"x": @(pt.x),
          @"y": @(1.0 - pt.y),
          @"confidence": @(pt.confidence)
        };
        jointsDict[key] = jointData;
        [jointsList addObject:jointData];
      }
    };

    extractJoint(@"nose", VNHumanBodyPoseObservationJointNameNose);
    extractJoint(@"left_eye", VNHumanBodyPoseObservationJointNameLeftEye);
    extractJoint(@"right_eye", VNHumanBodyPoseObservationJointNameRightEye);
    extractJoint(@"left_ear", VNHumanBodyPoseObservationJointNameLeftEar);
    extractJoint(@"right_ear", VNHumanBodyPoseObservationJointNameRightEar);
    extractJoint(@"left_shoulder", VNHumanBodyPoseObservationJointNameLeftShoulder);
    extractJoint(@"right_shoulder", VNHumanBodyPoseObservationJointNameRightShoulder);
    extractJoint(@"left_elbow", VNHumanBodyPoseObservationJointNameLeftElbow);
    extractJoint(@"right_elbow", VNHumanBodyPoseObservationJointNameRightElbow);
    extractJoint(@"left_wrist", VNHumanBodyPoseObservationJointNameLeftWrist);
    extractJoint(@"right_wrist", VNHumanBodyPoseObservationJointNameRightWrist);
    extractJoint(@"left_hip", VNHumanBodyPoseObservationJointNameLeftHip);
    extractJoint(@"right_hip", VNHumanBodyPoseObservationJointNameRightHip);
    extractJoint(@"left_knee", VNHumanBodyPoseObservationJointNameLeftKnee);
    extractJoint(@"right_knee", VNHumanBodyPoseObservationJointNameRightKnee);
    extractJoint(@"left_ankle", VNHumanBodyPoseObservationJointNameLeftAnkle);
    extractJoint(@"right_ankle", VNHumanBodyPoseObservationJointNameRightAnkle);

    if (jointsDict.count > 0) {
      [people addObject:@{
        @"frameIndex": @(_frameCounter),
        @"orientation": @(primaryOrientation),
        @"isMirrored": @(frame.isMirrored),
        @"joints": jointsDict,
        @"jointsList": jointsList
      }];
    }
  }

  // Phase 2: Stage 1 Diagnostic Trace Logging
  if (_frameCounter == 1 || (_frameCounter % 15 == 0 && people.count > 0)) {
    NSDictionary *p0 = (NSDictionary*)people[0];
    NSDictionary *jd = p0[@"joints"];
    NSDictionary *lw = jd[@"left_wrist"];
    NSDictionary *rw = jd[@"right_wrist"];
    NSDictionary *la = jd[@"left_ankle"];
    NSDictionary *ra = jd[@"right_ankle"];
    NSLog(@"[Stage 1-Native] Frame #%ld: L-Wrist=(%@, %@, c=%@), R-Wrist=(%@, %@, c=%@), L-Ankle=(%@, %@, c=%@), R-Ankle=(%@, %@, c=%@), orient=%u, mirr=%d",
          (long)_frameCounter,
          lw ? [NSString stringWithFormat:@"%.3f", [lw[@"x"] floatValue]] : @"--",
          lw ? [NSString stringWithFormat:@"%.3f", [lw[@"y"] floatValue]] : @"--",
          lw ? [NSString stringWithFormat:@"%.2f", [lw[@"confidence"] floatValue]] : @"--",
          rw ? [NSString stringWithFormat:@"%.3f", [rw[@"x"] floatValue]] : @"--",
          rw ? [NSString stringWithFormat:@"%.3f", [rw[@"y"] floatValue]] : @"--",
          rw ? [NSString stringWithFormat:@"%.2f", [rw[@"confidence"] floatValue]] : @"--",
          la ? [NSString stringWithFormat:@"%.3f", [la[@"x"] floatValue]] : @"--",
          la ? [NSString stringWithFormat:@"%.3f", [la[@"y"] floatValue]] : @"--",
          la ? [NSString stringWithFormat:@"%.2f", [la[@"confidence"] floatValue]] : @"--",
          ra ? [NSString stringWithFormat:@"%.3f", [ra[@"x"] floatValue]] : @"--",
          ra ? [NSString stringWithFormat:@"%.3f", [ra[@"y"] floatValue]] : @"--",
          ra ? [NSString stringWithFormat:@"%.2f", [ra[@"confidence"] floatValue]] : @"--",
          (unsigned int)primaryOrientation, frame.isMirrored);
  }

  return people;
}

VISION_EXPORT_FRAME_PROCESSOR(HumanPoseDetectorPlugin, detectHumanPose)

@end
