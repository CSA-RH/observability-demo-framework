#!/usr/bin/env bash
# Keyless login to quay.io for GitHub Actions: exchanges the job's OIDC token (needs
# `permissions: id-token: write`) for a one-hour token of the Quay robot $QUAY_ROBOT, whose
# federation trusts this repository's `quay-publish` environment. No stored secret.
set -euo pipefail

: "${QUAY_ROBOT:?QUAY_ROBOT is required, e.g. observability-lab+github-builder}"
: "${ACTIONS_ID_TOKEN_REQUEST_URL:?no OIDC token available: the job needs permissions id-token: write}"

oidc_token=$(curl -sSf -H "Authorization: bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}" \
  "${ACTIONS_ID_TOKEN_REQUEST_URL}" | jq -r .value)
echo "::add-mask::${oidc_token}"

quay_token=$(curl -sSf "https://quay.io/oauth2/federation/robot/token" \
  -u "${QUAY_ROBOT}:${oidc_token}" | jq -r .token)
if [ -z "${quay_token}" ] || [ "${quay_token}" = "null" ]; then
  echo "Quay did not issue a robot token: check the robot's federation (issuer/subject)." >&2
  exit 1
fi
echo "::add-mask::${quay_token}"

echo "${quay_token}" | docker login quay.io -u "${QUAY_ROBOT}" --password-stdin
