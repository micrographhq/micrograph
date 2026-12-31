#!/bin/sh
# Builds the native engine of @micrograph/server-node for x64 and ARM64. Run from the repository root on Linux, with
# Blood, gcc and Node, and gcc for the other processor, such as gcc-aarch64-linux-gnu on an x64 machine.
set -eu
node native/check-blood.mjs --compiler
mkdir -p out packages/server-node/native
headers=$(node -p 'require("node:path").resolve(process.execPath, "../../include/node")')
for arch in x64 arm64; do
  case $arch in x64) cpu=x86_64 ;; *) cpu=aarch64 ;; esac
  addon=packages/server-node/native/linux-$arch.node
  blood build thumb --emit staticlib --opt 3 --target $cpu-unknown-linux-gnu -o out/libmicrograph-$arch.a
  # nodelete, because a thread can outlive the part of Node that loaded it.
  $cpu-linux-gnu-gcc -std=gnu11 -O2 -Wall -Wextra -shared -fPIC -fvisibility=hidden -I"$headers" native/node.c out/libmicrograph-$arch.a \
    -Wl,--gc-sections,--exclude-libs,ALL,-z,nodelete -s -o "$addon"
  chmod 644 "$addon"
  # An older system than this needs WebAssembly, so building on a newer one must not raise it unseen.
  newest=$($cpu-linux-gnu-objdump -T "$addon" | grep -o 'GLIBC_[0-9.]*' | sort -uV | tail -1)
  [ "$newest" = GLIBC_2.34 ] || { echo "$addon needs $newest, not GLIBC_2.34" >&2; exit 1; }
done
