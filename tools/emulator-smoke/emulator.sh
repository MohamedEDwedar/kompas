#!/usr/bin/env bash
# Installs a pinned Android Emulator and API 35 image (both from dl.google.com, checked by SHA-1 as in Google's own
# repository manifest), makes a phone of 1080 x 2400 at 420 dpi and waits until it is up. For a Linux machine with KVM.
#   bash tools/emulator-smoke/emulator.sh <folder for emulator.log>
set -euo pipefail
out="$(mkdir -p "$1" && cd "$1" && pwd)"
sdk="${ANDROID_HOME:?}"
[ "${CI:-}" = true ] || { echo 'For a CI machine: it replaces the emulator in $ANDROID_HOME. By hand, start your own (README.md).'; exit 1; }
base=https://dl.google.com/android/repository
fetch() { # url sha1 folder
  local zip; zip="$(mktemp)"
  curl -fsSL --retry 3 -o "$zip" "$1"
  echo "$2  $zip" | sha1sum -c -
  mkdir -p "$3" && unzip -q -o "$zip" -d "$3" && rm "$zip"
}

# The runner's user may not open /dev/kvm until this rule.
if [ -e /dev/kvm ] && [ ! -w /dev/kvm ]; then
  echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules
  sudo udevadm control --reload-rules && sudo udevadm trigger --name-match=kvm
  sleep 1
fi
[ -w /dev/kvm ] || { echo 'No KVM: the emulator would be far too slow.'; exit 1; }

rm -rf "$sdk/emulator"
fetch "$base/emulator-linux_x64-16970787.zip" 5f7314368fc6c05c937f6991bb4106214dc389e7 "$sdk" & # 37.3.10
one=$!
fetch "$base/sys-img/google_apis/x86_64-35_r09.zip" 0103e6dab21290c4b9d16550a3ce99476f884eef "$sdk/system-images/android-35/google_apis" &
two=$!
wait "$one"; wait "$two"

# The libraries the emulator loads and the runner's image lacks; what is still missing is named here, not in a crash.
sudo apt-get update -qq && sudo apt-get install -y -qq --no-install-recommends libpulse0 libgl1 libnss3 libxcomposite1 libxcursor1 libxdamage1 libxi6 libxtst6 libxkbfile1 libasound2t64 >/dev/null
missing="$(LD_LIBRARY_PATH="$sdk/emulator/lib64:$sdk/emulator/lib64/qt/lib" ldd "$sdk/emulator/qemu/linux-x86_64/qemu-system-x86_64" | grep 'not found' || true)"
[ -z "$missing" ] || { echo "Missing libraries: $missing"; exit 1; }

avd="$HOME/.android/avd"
mkdir -p "$avd/smoke.avd"
printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$avd/smoke.avd" > "$avd/smoke.ini"
cat > "$avd/smoke.avd/config.ini" <<INI
avd.ini.encoding=UTF-8
AvdId=smoke
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=4
hw.ramSize=4096
hw.keyboard=yes
hw.lcd.width=1080
hw.lcd.height=2400
hw.lcd.density=420
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
disk.dataPartition.size=6G
image.sysdir.1=system-images/android-35/google_apis/x86_64/
tag.id=google_apis
target=android-35
INI

export ANDROID_SDK_ROOT="$sdk" ANDROID_AVD_HOME="$avd"
adb="$sdk/platform-tools/adb"
"$sdk/emulator/emulator" -version | head -1
nohup "$sdk/emulator/emulator" -avd smoke -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -camera-back none -camera-front none \
  -gpu swiftshader_indirect -timezone Europe/Amsterdam > "$out/emulator.log" 2>&1 &
pid=$!
for _ in $(seq 1 150); do
  kill -0 "$pid" 2>/dev/null || { echo 'The emulator stopped.'; tail -40 "$out/emulator.log"; exit 1; }
  if [ "$("$adb" -e shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && "$adb" -e shell pm path android >/dev/null 2>&1; then
    "$adb" -e shell getprop ro.build.fingerprint
    exit 0
  fi
  sleep 2
done
echo 'The emulator did not come up in time.'; tail -40 "$out/emulator.log"; exit 1
