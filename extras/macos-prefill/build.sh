#!/bin/sh
set -eu
cd "$(dirname "$0")"
app=精读预填.app
mkdir -p "$app/Contents/MacOS"
cp Info.plist "$app/Contents/Info.plist"
/usr/bin/xcrun swiftc -target "$(uname -m)-apple-macosx14.0" -O main.swift -o "$app/Contents/MacOS/ReaderPrefill"
/usr/bin/codesign --force --sign - --identifier org.paperstudyweb.prefill "$app"
