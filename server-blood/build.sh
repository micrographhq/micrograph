#!/bin/sh
# Builds out/micrograph-server-blood on Linux. Run from the repository root, with Blood 0.0.27 installed.
# The engine is built from copies, because the repository's own workspace.blood stays on the older Blood that builds the
# published files, and Blood wants every package inside one workspace.
set -eu
copy=out/server-blood
rm -rf "$copy"
mkdir -p "$copy"
cp -R engine server-blood "$copy/"
mv "$copy/server-blood/workspace.blood" "$copy/server-blood/package.lock" "$copy/"
cd "$copy"
blood check
blood build server.main -o ../micrograph-server-blood
