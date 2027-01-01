#!/bin/bash
# 배포 파일 수를 유지하려고 기존 sql.js 뒤에 3D Force Graph의 공식 UMD를 묶는다.
set -euo pipefail
cd "$(dirname "$0")/.."
package=$(realpath "$1")
grep -q '^// Version 1.82.0 3d-force-graph' "$package/dist/3d-force-graph.min.js"
grep -q 'Copyright (c) 2017 Vasco Asturiano' "$package/LICENSE"
sed -i '/^\/\/ Version .* 3d-force-graph -/,$d' web/vendor/sql-asm.js
sed -E 's/^ +\t/\t/' "$package/dist/3d-force-graph.min.js" >> web/vendor/sql-asm.js
