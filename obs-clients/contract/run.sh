#!/usr/bin/env bash
# Runs the agent contract tests against one runtime image:
#   obs-clients/contract/run.sh <image>
# Starts node-a, node-b and node-c from <image> on a private container network (they reach each
# other by name on port 8080), runs the suite from the host, and removes everything afterwards.
# Uses docker, or podman when docker is missing (CONTAINER_ENGINE overrides). Needs Python 3.12+
# with requirements.txt installed (PYTHON overrides the interpreter).
set -euo pipefail

image=${1:?usage: run.sh <image>}
engine=${CONTAINER_ENGINE:-$(command -v docker >/dev/null && echo docker || echo podman)}
python=${PYTHON:-python3}
here=$(cd "$(dirname "$0")" && pwd)
network=obs-contract-$$
names=(node-a node-b node-c)

cleanup() {
  for name in "${names[@]}"; do "$engine" rm -f "$network-$name" >/dev/null 2>&1 || true; done
  "$engine" network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT

"$engine" network create "$network" >/dev/null
port=18080
for name in "${names[@]}"; do
  extra=()
  [[ $name == node-a ]] && extra=(-p 127.0.0.1:19080:8081)
  "$engine" run -d --name "$network-$name" --network "$network" --network-alias "$name" \
    -e AGENT_NAME="$name" -p "127.0.0.1:$port:8080" ${extra[@]+"${extra[@]}"} "$image" >/dev/null
  port=$((port + 1))
done

export CONTRACT_AGENTS="node-a=http://127.0.0.1:18080,node-b=http://127.0.0.1:18081,node-c=http://127.0.0.1:18082"
export CONTRACT_METRICS="http://127.0.0.1:19080/metrics"
status=0
"$python" -m pytest "$here/tests" -v "${@:2}" || status=$?
if [[ $status -ne 0 ]]; then
  for name in "${names[@]}"; do
    echo "--- logs of $name (last 40 lines)"; "$engine" logs --tail 40 "$network-$name" 2>&1 || true
  done
fi
exit $status
