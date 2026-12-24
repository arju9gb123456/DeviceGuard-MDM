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
adb shell dumpsys account | sed -n '1,3p'
adb shell pm list users
# Right after boot Android can report "already some accounts" with zero accounts, so retry for a while
owner=no
for i in $(seq 12); do
  if adb shell dpm set-device-owner com.deviceguard.app/.AdminReceiver 2>&1 | tee owner.txt | grep -q Success; then owner=yes; echo "Device Owner set on try $i"; break; fi
  echo "Try $i: $(grep -m1 Exception: owner.txt)"; sleep 15
done
[ $owner = yes ]
adb logcat -c
adb shell am start -W -n com.deviceguard.app/.MainActivity
sleep 12
adb exec-out screencap -p > screen.png
adb shell pidof com.deviceguard.app || { echo "App is not running"; adb logcat -d -s AndroidRuntime:E; exit 1; }
adb shell am instrument -w -e class com.deviceguard.app.DeviceOwnerTest com.deviceguard.app.test/androidx.test.runner.AndroidJUnitRunner | tee result.txt
adb logcat -d > logcat.txt
grep DGTest logcat.txt || true
for n in home message lost; do echo "SHOT $n $(adb exec-out cat /sdcard/Android/data/com.deviceguard.app/files/$n.jpg | base64 -w0)"; done
grep -q "^OK (" result.txt || { grep -A30 "FATAL EXCEPTION" logcat.txt || true; exit 1; }

# The app updates itself: no taps, still Device Owner afterwards
adb shell dpm set-device-owner com.deviceguard.app/.AdminReceiver
# "Switching the tablet off" as a rule
adb shell cmd connectivity airplane-mode enable
adb logcat -c
adb shell am instrument -w -e class com.deviceguard.app.PowerTest com.deviceguard.app.test/androidx.test.runner.AndroidJUnitRunner | tee power.txt
adb logcat -d | grep DGTest || true
grep -q "^OK (" power.txt || { adb logcat -d | grep -iE "LockTask|FATAL" | tail -20 || true; echo "Power off lock failed"; exit 1; }
# A sleeping tablet still reports (network off: the real server is not touched)
adb shell dumpsys deviceidle whitelist +com.deviceguard.app
for p in ACCESS_COARSE_LOCATION ACCESS_FINE_LOCATION ACCESS_BACKGROUND_LOCATION; do adb shell pm grant com.deviceguard.app android.permission.$p; done
adb shell cmd connectivity airplane-mode enable
adb logcat -c
adb shell am instrument -w -e class com.deviceguard.app.WakeTest com.deviceguard.app.test/androidx.test.runner.AndroidJUnitRunner | tee wake.txt
adb logcat -d | grep DGTest || true
adb shell cmd connectivity airplane-mode disable
grep -q "^OK (" wake.txt || { adb logcat -d | grep -A25 "FATAL EXCEPTION" || true; echo "Sleeping tablet did not report"; exit 1; }
echo "SLEEP REPORT OK"
# Finds the published version and installs it without a command
sleep 15
adb shell am instrument -w -e class com.deviceguard.app.AutoUpdateTest com.deviceguard.app.test/androidx.test.runner.AndroidJUnitRunner || true
sleep 8
adb shell dumpsys package com.deviceguard.app | grep -m1 versionName | tee auto.txt
adb shell dpm list-owners | tee owners0.txt
! grep -q "versionName=1.0.100" auto.txt && grep -q "com.deviceguard.app" owners0.txt || { adb logcat -d | grep -iE "PackageInstaller|INSTALL_FAILED|DGTest" | tail -20; echo "Automatic update failed"; exit 1; }
echo "AUTO-UPDATE OK"
adb push next.apk /data/local/tmp/next.apk && adb shell chmod 644 /data/local/tmp/next.apk
adb logcat -c
adb shell am instrument -w -e class com.deviceguard.app.UpdateTest com.deviceguard.app.test/androidx.test.runner.AndroidJUnitRunner || true
sleep 10
adb shell dumpsys package com.deviceguard.app | grep versionName | tee version.txt
adb shell dpm list-owners | tee owners.txt
grep -q "1.0.9999" version.txt && grep -q "com.deviceguard.app" owners.txt || { adb logcat -d | grep -iE "PackageInstaller|INSTALL_FAILED|FATAL|deviceguard" | tail -40; echo "The app did not update itself"; exit 1; }
echo "SELF-UPDATE OK"
