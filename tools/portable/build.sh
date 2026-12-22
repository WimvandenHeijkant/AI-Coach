#!/usr/bin/env bash
# Makes the portable version in dist/: one folder with everything in it, also Node.js and Python.
#   tools/portable/build.sh windows|mac|linux
# Needs Node.js 24, npm, Python 3.12 with pip, curl, tar, zip and unzip. Every system can be built on Linux.
set -euo pipefail
cd "$(dirname "$0")/../.."
NODE=v24.24.0 PYTHON=3.12.16 PYTHON_RELEASE=20261215
case "${1:-}" in
  windows) node=win-x64.zip node_sum=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc
           py=x86_64-pc-windows-msvc py_sum=51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da; platforms=(win_amd64); lib=Lib;;
  mac)     node=darwin-arm64.tar.gz node_sum=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14
           py=aarch64-apple-darwin py_sum=608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255; platforms=(macosx_11_0_arm64 macosx_12_0_arm64 macosx_13_0_arm64 macosx_14_0_arm64); lib=lib/python3.12;;
  linux)   node=linux-x64.tar.gz node_sum=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937
           py=x86_64-unknown-linux-gnu py_sum=482ab7e324d42b0701f9ae88a8a86e9591b84a9a89d69e91d760796474609aad; platforms=(manylinux2014_x86_64 manylinux_2_17_x86_64 manylinux_2_28_x86_64); lib=lib/python3.12;;
  *) echo "Usage: tools/portable/build.sh windows|mac|linux"; exit 1;;
esac
name=ai-coach-$1; out=dist/$name; mkdir -p dist/downloads; rm -rf "$out"; mkdir -p "$out"/{app/api,runtime,tools/crawlers}
fetch() {   # url, sha256 -> prints the file
  local file; file=dist/downloads/$(basename "$1")
  [ -f "$file" ] || { curl -fsSL -o "$file.part" "$1"; mv "$file.part" "$file"; }
  echo "$2  $file" | sha256sum -c --quiet >&2 || { rm -f "$file"; exit 1; }
  echo "$file"
}

echo "App"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir "$work/ui"; cp -r app/ui/{src,index.html,vite.config.js,package.json,package-lock.json} "$work/ui"
(cd "$work/ui" && npm ci --silent && npm run --silent build -- --logLevel warn)
cp -r "$work/ui/dist" "$out/app/api/public"
cp -r app/api/{src,package.json,package-lock.json} "$out/app/api"; cp -r app/portable "$out/app/portable"; rm -rf "$out"/app/*/node_modules
for part in api portable; do (cd "$out/app/$part" && npm ci --omit=dev --ignore-scripts --silent); done
find "$out/app" -path '*/node_modules/*' \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \) -delete
if find "$out/app" -name '*.node' | grep .; then echo "These only work on the system that built them"; exit 1; fi

echo "Crawlers"
for source in garmin withings trainingpeaks; do cp -r "tools/crawlers/$source" "$out/tools/crawlers/$source"; rm -rf "$out/tools/crawlers/$source"/{.venv,tests,Dockerfile,.dockerignore,.pytest_cache}; done
cp -r tools/demo "$out/tools/demo"; mkdir "$out/tools/portable"; cp tools/portable/crawler.py "$out/tools/portable"
find "$out/tools" -name __pycache__ -prune -exec rm -rf {} +

echo "Node.js and Python"
file=$(fetch "https://nodejs.org/dist/$NODE/node-$NODE-$node" "$node_sum")
case $file in *.zip) unzip -q "$file" -d "$work/node";; *) mkdir "$work/node"; tar xzf "$file" -C "$work/node";; esac
mkdir "$out/runtime/node"; cp "$work"/node/*/LICENSE "$out/runtime/node"
cp "$work"/node/*/node.exe "$out/runtime/node" 2>/dev/null || cp "$work"/node/*/bin/node "$out/runtime/node"
file=$(fetch "https://github.com/astral-sh/python-build-standalone/releases/download/$PYTHON_RELEASE/cpython-$PYTHON+$PYTHON_RELEASE-$py-install_only_stripped.tar.gz" "$py_sum")
tar xzf "$file" -C "$out/runtime"
rm -rf "$out/runtime/python"/{tcl,include,libs,share} "$out/runtime/python/$lib"/{test,idlelib,tkinter,ensurepip,turtledemo,lib2to3} "$out/runtime/python"/lib/{tcl,tk,itcl,thread}*
pip=(python3 -m pip install --quiet --disable-pip-version-check --root-user-action=ignore --no-compile --only-binary=:all: --python-version 3.12 --implementation cp)
for p in "${platforms[@]}"; do pip+=(--platform "$p"); done
"${pip[@]}" --target "$work/site" -r tools/crawlers/garmin/requirements.txt -r tools/crawlers/withings/requirements.txt -r tools/crawlers/trainingpeaks/requirements.txt
rm -rf "$out/runtime/python/$lib/site-packages"; cp -r "$work/site" "$out/runtime/python/$lib/site-packages"

echo "Package"
cp LICENSE "$out"; cp docs/portable.md "$out/README.md"
if [ "$1" = windows ]; then
  printf '@echo off\r\ntitle AI Coach\r\n"%%~dp0runtime\\node\\node.exe" "%%~dp0app\\portable\\main.js" %%*\r\nif errorlevel 1 pause\r\n' > "$out/Start AI Coach.cmd"
  printf '@echo off\r\ntitle AI Coach demo\r\n"%%~dp0runtime\\node\\node.exe" "%%~dp0app\\portable\\main.js" --demo %%*\r\nif errorlevel 1 pause\r\n' > "$out/Demo.cmd"
  (cd dist && rm -f "$name.zip" && zip -qr "$name.zip" "$name")
else
  printf '#!/bin/sh\nhere=$(cd "$(dirname "$0")" && pwd)\nexec "$here/runtime/node/node" "$here/app/portable/main.js" "$@"\n' > "$out/start.sh"; chmod +x "$out/start.sh"
  tar czf "dist/$name.tar.gz" -C dist "$name"
fi
ls -lh dist/$name.*z* | awk '{print $5, $9}'
