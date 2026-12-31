#!/bin/sh
# Builds out/micrograph-server-blood on Linux. Run from the repository root, with the pinned Blood compiler installed.
# Isolate server dependencies and capabilities from the pure engine workspace.
set -eu
node native/check-blood.mjs --compiler
copy=out/server-blood
rm -rf "$copy"
mkdir -p "$copy"
cp -R engine server-blood "$copy/"
mv "$copy/server-blood/workspace.blood" "$copy/server-blood/package.lock" "$copy/"
cd "$copy"
blood pkg fetch
blood check --frozen
blood build --frozen server.main -o ../micrograph-server-blood
