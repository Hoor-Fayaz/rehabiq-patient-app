export type CameraPermissionState =
  | 'granted'
  | 'denied'
  | 'not-determined'
  | 'restricted'
  | 'unavailable-in-runtime';

export interface CameraHardwareStatus {
  permission: CameraPermissionState;
  hasHardwareDevice: boolean;
  deviceName: string | null;
  nativeModuleAvailable: boolean;
  statusMessage: string;
}

/**
 * Checks and requests OS camera permissions and inspects available camera hardware
 * via react-native-vision-camera. Transparently reports when running in a headless/non-native runtime.
 */
export async function requestAndVerifyCameraAccess(): Promise<CameraHardwareStatus> {
  try {
    const visionCamera = require('react-native-vision-camera');
    const CameraModule = visionCamera?.Camera;

    if (
      !CameraModule ||
      typeof CameraModule.getCameraPermissionStatus !== 'function'
    ) {
      return {
        permission: 'unavailable-in-runtime',
        hasHardwareDevice: false,
        deviceName: null,
        nativeModuleAvailable: false,
        statusMessage:
          'Native VisionCamera module is not linked in this runtime; using kinematic diagnostic pose stream.',
      };
    }

    let status = CameraModule.getCameraPermissionStatus();
    if (status === 'not-determined' && typeof CameraModule.requestCameraPermission === 'function') {
      status = await CameraModule.requestCameraPermission();
    }

    const devices =
      typeof CameraModule.getAvailableCameraDevices === 'function'
        ? CameraModule.getAvailableCameraDevices()
        : [];
    const hasDevice = Array.isArray(devices) && devices.length > 0;

    return {
      permission: status as CameraPermissionState,
      hasHardwareDevice: hasDevice,
      deviceName: hasDevice ? (devices[0].name ?? 'Phone Camera') : null,
      nativeModuleAvailable: true,
      statusMessage:
        status === 'granted'
          ? hasDevice
            ? 'Camera permission granted and hardware sensor active.'
            : 'Camera permission granted, but no physical camera sensor detected on this device/emulator.'
          : `Camera permission status: ${status}`,
    };
  } catch {
    return {
      permission: 'unavailable-in-runtime',
      hasHardwareDevice: false,
      deviceName: null,
      nativeModuleAvailable: false,
      statusMessage:
        'Native VisionCamera JSI bindings unavailable in current environment; kinematic diagnostic mode active.',
    };
  }
}
