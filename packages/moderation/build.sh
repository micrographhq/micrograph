#!/bin/sh
# Builds moderation.wasm. Needs Blood 0.0.24, Clang 16 or later, and `npm install` at the top of the repository.
set -eu
cd "$(dirname "$0")/engine"
blood build moderation --emit cdylib --target wasm32-unknown-unknown --opt s --lto full -o ../moderation.wasm
cd ..
PATH="$PWD/../../node_modules/.bin:$PATH" wasm-opt -O3 --one-caller-inline-max-function-size=0 --enable-simd --enable-bulk-memory \
  --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals moderation.wasm -o moderation.wasm
chmod 644 moderation.wasm
