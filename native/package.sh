#!/bin/sh
# Run from the repository root on the target machine.
set -eu
case "$(uname -s)" in
  Linux) os=linux; ext=so ;;
  Darwin) os=macos; ext=dylib ;;
  *) echo "Expected Linux or macOS" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  arm64|aarch64) arch=arm64 ;;
  *) echo "Unsupported processor" >&2; exit 1 ;;
esac

sh native/build.sh
node native/parity.mjs

name=micrograph-$os-$arch
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/$name"
cp out/micrograph "out/libmicrograph.$ext" LICENSE LICENSE-blood THIRD-PARTY-NOTICES.md "$stage/$name/"
# Run away from the build tree to catch broken shared library paths.
cp test/fixtures/grey.jpg "$stage/input.jpg"
(
  cd "$stage"
  "./$name/micrograph" input.jpg result.webp --size 32
  test -s result.webp
  tar -czf "$name.tar.gz" "$name"
  if [ "$os" = macos ]; then
    shasum -a 256 "$name.tar.gz" > "$name.tar.gz.sha256"
  else
    sha256sum "$name.tar.gz" > "$name.tar.gz.sha256"
  fi
)
mv "$stage/$name.tar.gz" "$stage/$name.tar.gz.sha256" out/
echo "Ready to upload out/$name.tar.gz and out/$name.tar.gz.sha256"
