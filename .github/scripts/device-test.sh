#!/usr/bin/env bash
# Boots an Android emulator, makes DeviceGuard Device Owner without a factory reset, and runs the tests.
set -euo pipefail
IMG="system-images;android-36;google_apis;x86_64"
export ANDROID_AVD_HOME="$HOME/.android/avd"; mkdir -p "$ANDROID_AVD_HOME"
SDK="$ANDROID_HOME/cmdline-tools/latest/bin"
(yes || true) | "$SDK/sdkmanager" --install "$IMG" emulator platform-tools >/dev/null
echo no | "$SDK/avdmanager" create avd -n dg -k "$IMG" --device pixel_tablet --force
"$ANDROID_HOME/emulator/emulator" -avd dg -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 > emulator.log 2>&1 &
export PATH="$ANDROID_HOME/platform-tools:$PATH"
timeout 300 adb wait-for-device
timeout 600 bash -c 'until [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 3; done'
sleep 20
adb install -t app/build/outputs/apk/debug/app-debug.apk
adb install -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell dumpsys account | sed -n '1,40p'
adb shell pm list users
adb shell dpm set-device-owner com.deviceguard.app/.AdminReceiver
adb logcat -c
adb shell am start -W -n com.deviceguard.app/.MainActivity
sleep 12
adb exec-out screencap -p > screen.png
adb shell pidof com.deviceguard.app || { echo "App is not running"; adb logcat -d -s AndroidRuntime:E; exit 1; }
adb shell am instrument -w com.deviceguard.app.test/androidx.test.runner.AndroidJUnitRunner | tee result.txt
adb logcat -d > logcat.txt
grep -q "^OK (" result.txt || { grep -A30 "FATAL EXCEPTION" logcat.txt || true; exit 1; }
