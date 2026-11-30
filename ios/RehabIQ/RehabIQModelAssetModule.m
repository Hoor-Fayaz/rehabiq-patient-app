#import "RehabIQModelAssetModule.h"

@implementation RehabIQModelAssetModule

RCT_EXPORT_MODULE(RehabIQModelAsset);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

- (NSDictionary *)constantsToExport {
  NSString *path = [[NSBundle mainBundle] pathForResource:@"RehabIQ_Experiment3_Reconstruction" ofType:@"onnx"];
  NSString *resourceDir = [[NSBundle mainBundle] resourcePath];
  return @{
    @"defaultModelPath": path ?: @"",
    @"resourcePath": resourceDir ?: @""
  };
}

RCT_EXPORT_METHOD(getModelPath:(NSString *)modelName
                     extension:(NSString *)extension
                      resolver:(RCTPromiseResolveBlock)resolve
                      rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *ext = extension ? extension : @"onnx";
  NSString *path = [[NSBundle mainBundle] pathForResource:modelName ofType:ext];
  if (path) {
    resolve(path);
  } else {
    // Also check inside subdirectories if any
    NSString *subPath = [[NSBundle mainBundle] pathForResource:modelName ofType:ext inDirectory:@"Models"];
    if (subPath) {
      resolve(subPath);
    } else {
      reject(@"E_MODEL_NOT_FOUND", [NSString stringWithFormat:@"Model %@.%@ not found in main bundle", modelName, ext], nil);
    }
  }
}

@end
