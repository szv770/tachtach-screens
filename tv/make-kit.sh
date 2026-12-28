#!/usr/bin/env bash
# Puts the zip for the owner together: kit/ + the built app + Google's adb + scrcpy, each download checked against a fixed fingerprint.
#   tv/build.sh first, then: tv/make-kit.sh /empty/output/folder [folder with already downloaded zips]
# Nothing of this goes into the repository. New versions: take the fingerprint from the maker's own page
# (Google: repository2-3.xml, SHA-1; scrcpy: doc/windows.md in github.com/Genymobile/scrcpy, SHA-256) and only then change it here.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; out="$(mkdir -p "$1" && cd "$1" && pwd)"; have="${2:-$out}"; name=TachTach-TV-stick-kit; k="$out/$name"
[ -e "$k" ] && { echo "$k is there already"; exit 1; }
get() { [ -f "$have/$1" ] && cp -n "$have/$1" "$out/$1" 2>/dev/null || [ -f "$out/$1" ] || curl -fsSL -o "$out/$1" "$2"; }
get platform-tools.zip https://dl.google.com/android/repository/platform-tools_r37.0.3-win.zip
get scrcpy.zip https://github.com/Genymobile/scrcpy/releases/download/v5.2/scrcpy-win64-v5.2.zip
echo "7fea85bc18d0480bc81d3603952d666f49496e5a  $out/platform-tools.zip" | sha1sum -c -
echo "f5f70ed1f7fa09577f1b6d79743623bfd52f325c5e4d3c37eec6771d8234e0fa  $out/scrcpy.zip" | sha256sum -c -
mkdir -p "$k"; cp "$here"/kit/* "$k/"; sed -i 's/\r*$/\r/' "$k"/*.txt "$k"/*.ps1 "$k"/*.cmd # Windows line ends
cp "$here/out/tachtach-tv-test.apk" "$k/"
python3 -I - "$out" "$k" <<'P'
import sys, zipfile, os, shutil
out, k = sys.argv[1:]
def take(src, folder, keep=None):
    with zipfile.ZipFile(f'{out}/{src}') as z:
        for i in z.infolist():
            base = os.path.basename(i.filename)
            if not base or (keep and base not in keep): continue
            os.makedirs(f'{k}/{folder}', exist_ok=True)
            with z.open(i) as a, open(f'{k}/{folder}/{base}', 'wb') as b: shutil.copyfileobj(a, b)
take('platform-tools.zip', 'platform-tools', {'adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll', 'NOTICE.txt'})
take('scrcpy.zip', 'scrcpy')
shutil.make_archive(k, 'zip', out, os.path.basename(k))
P
ls -l "$out/$name.zip"
