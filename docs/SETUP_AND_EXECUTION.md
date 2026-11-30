# Setup & Execution Guide — RehabIQ Patient Mobile App

## 1. Current Host Environment vs. Required Android Build Prerequisites

- **Node.js**: `v24.18.0` (Installed & verified)
- **Python**: `3.9` with `.venv` (Installed & verified)
- **Native Android Project (`android/`)**: Generated and configured for React Native `0.86.0` (`compileSdkVersion = 35`, `targetSdkVersion = 35`, `minSdkVersion = 24`, `ndkVersion = "27.1.12297006"`, `kotlinVersion = "2.1.20"`, Gradle `9.3.1`, AGP `8.12.0`).
- **Missing Host Prerequisites on this macOS Machine**:
  1. **JDK 17 (`openjdk@17`)**: `/usr/bin/java` currently reports `Unable to locate a Java Runtime`.
  2. **Android SDK (`ANDROID_HOME`) & Platform Tools (`adb`, `emulator`)**: `~/Library/Android/sdk` is not installed.

---

## 2. Exact macOS Installation Instructions for Missing Android & Java Components

Homebrew is already installed on this machine at `/opt/homebrew/bin/brew`. Run the following commands in a macOS terminal to install JDK 17 and the Android SDK / Emulator:

### Step 2.1 — Install OpenJDK 17
```bash
/opt/homebrew/bin/brew install openjdk@17
sudo ln -sfn /opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk /Library/Java/JavaVirtualMachines/openjdk-17.jdk

export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
export PATH="$JAVA_HOME/bin:$PATH"
java -version
```

### Step 2.2 — Install Android Studio or Android Command-Line Tools & SDK Packages
```bash
# Option A: Install full Android Studio (includes SDK Manager, AVD Manager, and Emulator GUI)
/opt/homebrew/bin/brew install --cask android-studio

# Option B: Install standalone Android Command-Line Tools via Homebrew
/opt/homebrew/bin/brew install --cask android-commandlinetools

export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
mkdir -p "$ANDROID_HOME"
export PATH="$OPT_CMDLINE/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"

# Install required SDK packages matching android/build.gradle (SDK 35, Build-Tools 35.0.0, NDK 27.1.12297006)
yes | /opt/homebrew/share/android-commandlinetools/cmdline-tools/latest/bin/sdkmanager --sdk_root="$ANDROID_HOME" --licenses
/opt/homebrew/share/android-commandlinetools/cmdline-tools/latest/bin/sdkmanager --sdk_root="$ANDROID_HOME" \
  "platform-tools" \
  "emulator" \
  "platforms;android-35" \
  "build-tools;35.0.0" \
  "ndk;27.1.12297006" \
  "system-images;android-35;google_apis;arm64-v8a"

# Create an ARM64 Android 15 (API 35) Virtual Device with emulated front/back camera support
echo "no" | /opt/homebrew/share/android-commandlinetools/cmdline-tools/latest/bin/avdmanager create avd \
  -n RehabIQ_API_35 \
  -k "system-images;android-35;google_apis;arm64-v8a" \
  --device "pixel_6"
```

---

## 3. Verifying Mobile Dependencies, Autolinking, TypeScript, and Jest Tests

From the repository root (`/Users/Junaid/Desktop/RehabIQ(App)`):

```bash
# 1. Verify React Native 0.86 CLI autolinking and Android project discovery
npx @react-native-community/cli config

# 2. Run TypeScript strict type-checking
npm run typecheck

# 3. Run automated Jest unit & integration test suites (19 tests across 2 suites)
npm test
```

---

## 4. Starting the FastAPI Backend (`backend/`)

```bash
# Run the automated 9-step backend E2E verification suite
.venv/bin/python3 -m backend.test_backend_api

# Launch FastAPI with Uvicorn on 0.0.0.0:8000 (accessible to Android emulator at 10.0.2.2:8000)
.venv/bin/uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000
```

### Android Emulator & Physical Device Networking Configuration
- **Android Emulator (`Platform.OS === 'android'`)**: `src/services/api/apiClient.ts` automatically defaults to `http://10.0.2.2:8000/api/v1`, which routes from the Android emulator directly to the host machine's `127.0.0.1:8000`.
- **Physical Android Device over USB**: Run `adb reverse tcp:8000 tcp:8000` and set the Backend Server URL on the Login Screen to `http://127.0.0.1:8000/api/v1` (or use your Mac's LAN IP `http://<MAC_LAN_IP>:8000/api/v1`).
- **Cleartext HTTP Support**: `android:usesCleartextTraffic="true"` is configured in `android/app/src/main/AndroidManifest.xml` and `android/app/src/debug/AndroidManifest.xml`.

### Seeded Patient Credentials
- **Patient Email**: `ayesha.malik@rehabiq.pk`
- **Password**: `RehabIQ2026!`
- **Assigned Physiotherapist**: Dr. Sana Khan (`COMSATS Tele-Rehab Clinic, Abbottabad`)
- **Unlocked Exercises**:
  - `#1 Shoulder Abduction` (Target: `90°`)
  - `#6 Leg Abduction` / `Standing hip abduction` (Target: `45°`)
  - `#8 Seated Knee Flexion/Extension` (Target: `170°`)
- All other 9 exercises in the 12-exercise library are seeded with `status: "locked"`.

---

## 5. Building and Launching the Native Android Application

Once JDK 17 and the Android SDK (`ANDROID_HOME`) are installed:

```bash
# 1. Verify Gradle debug APK compilation
cd android && ./gradlew assembleDebug && cd ..

# 2. Boot the Android emulator (with virtual scene/webcam camera enabled)
$ANDROID_HOME/emulator/emulator -avd RehabIQ_API_35 -camera-back virtualscene -camera-front webcam0 &

# 3. Start Metro bundler in Terminal 1
npm start

# 4. Build, install, and launch on the Android emulator or connected USB device in Terminal 2
npm run android
```
