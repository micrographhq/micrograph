# Run from the checkout in bash on Linux, Windows and macOS.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
npm pack --silent --ignore-scripts --workspaces=false --pack-destination "$tmp"
for dir in packages/*/; do
  if node -e 'process.exit(require("./" + process.argv[1] + "package.json").private ? 1 : 0)' "$dir"; then
    (cd "$dir" && npm pack --silent --ignore-scripts --workspaces=false --pack-destination "$tmp")
  fi
done
cp .github/ci/installed.mjs test/fixtures/coded.jpg "$tmp"
cd "$tmp"
echo '{"private":true}' > package.json
npm install --ignore-scripts --no-fund --no-audit ./*.tgz
npm ls --depth=0
node installed.mjs
