#!/usr/bin/env bash
# Publish a built web app to its S3 bucket and invalidate CloudFront.
#
# The web counterpart of deploy.sh, and used the same two ways: by the pipeline
# and by `make web-deploy`, so a manual publish and a CI publish are one
# operation. It does not build. The caller builds with
# `nx run web:build:<env>` first, which is what bakes the API URL in.
#
# What it does:
#   1. Resolves the bucket, the distribution and both hostnames from the platform
#      registry in SSM. Nothing about the target is hardcoded here.
#   2. Refuses to publish a build whose API URL disagrees with the registry.
#   3. Uploads in an order that never leaves index.html pointing at a missing
#      chunk, then removes what the new build no longer has.
#   4. Invalidates and waits, so success means the new bundle is being served.
#
# Usage:
#   infra/scripts/deploy-web.sh <production|sandbox> <path to dist/apps/web/browser>

set -euo pipefail

ENVIRONMENT="${1:-}"
DIST="${2:-}"

APPLICATION="${APPLICATION:-social-contract}"
SSM_APPS="${SSM_APPS:-/mnr/platform/apps}"

if [ "${ENVIRONMENT}" != "production" ] && [ "${ENVIRONMENT}" != "sandbox" ]; then
    echo "Usage: $0 <production|sandbox> <built web directory>" >&2
    exit 1
fi

if [ -z "${DIST}" ] || [ ! -f "${DIST}/index.html" ]; then
    echo "ERROR: '${DIST}' has no index.html. Build first: npx nx run web:build:${ENVIRONMENT}" >&2
    exit 1
fi

for cmd in aws; do
    command -v "${cmd}" >/dev/null 2>&1 || { echo "ERROR: ${cmd} is required." >&2; exit 1; }
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PREFIX="${SSM_APPS}/${APPLICATION}/${ENVIRONMENT}"

# ALL FOUR ARE CHECKED IN ONE CALL BEFORE ANY IS READ. GetParameters (plural)
# lists every missing name at once instead of failing on the first, which is the
# difference between one diagnosis and three rounds of them. The deploy roles
# hold the plural form for exactly this (platform iam.tf, ReadPlatformParameters).
MISSING="$(aws ssm get-parameters \
    --names "${PREFIX}/ui-bucket" "${PREFIX}/ui-distribution-id" \
            "${PREFIX}/ui-hostname" "${PREFIX}/api-hostname" \
    --query 'InvalidParameters' --output text)"

if [ -n "${MISSING}" ] && [ "${MISSING}" != "None" ]; then
    echo "ERROR: the platform registry is missing: ${MISSING}" >&2
    echo >&2
    echo "ui-hostname and api-hostname come from the platform stack (apps.tfvars)." >&2
    echo "ui-bucket and ui-distribution-id come from this repo's infra/app stack, and" >&2
    echo "only exist once it has applied:" >&2
    echo "  cd infra && make app-plan ENV=${ENVIRONMENT} && make app-apply ENV=${ENVIRONMENT}" >&2
    exit 1
fi

get() {
    aws ssm get-parameter --name "$1" --query Parameter.Value --output text
}

BUCKET="$(get "${PREFIX}/ui-bucket")"
DISTRIBUTION="$(get "${PREFIX}/ui-distribution-id")"
UI_HOST="$(get "${PREFIX}/ui-hostname")"
API_HOST="$(get "${PREFIX}/api-hostname")"

echo "Bucket:        ${BUCKET}"
echo "Distribution:  ${DISTRIBUTION}"
echo "Web:           https://${UI_HOST}"
echo "API:           https://${API_HOST}/api"
echo

# The API URL is compiled into the bundle and cannot change afterwards, so a
# stale value in the environment file gives a publish that goes green and a site
# that calls a hostname nothing answers on. Checking the source file the build
# was configured with keeps the rule in one readable place.
ENV_FILE="${REPO_ROOT}/apps/web/src/environments/environment.${ENVIRONMENT}.ts"
EXPECTED="https://${API_HOST}/api"

if [ ! -f "${ENV_FILE}" ]; then
    echo "ERROR: ${ENV_FILE} does not exist, so there is no ${ENVIRONMENT} build to check." >&2
    exit 1
fi

if ! grep -Fq "apiBaseUrl: '${EXPECTED}'" "${ENV_FILE}"; then
    echo "ERROR: ${ENV_FILE#"${REPO_ROOT}/"} does not set apiBaseUrl to '${EXPECTED}'," >&2
    echo "which is the API hostname the registry claims for ${ENVIRONMENT}. Fix the file;" >&2
    echo "to move the API, change the registry in MnR-Server-Infrastructure instead." >&2
    exit 1
fi

# The robots tag has to match the environment, in both directions. A sandbox page
# without noindex lets the QA copy into search results beside the real site; a
# production page WITH it takes the real site out of them, and nothing looks
# broken until the traffic is gone. The build configuration decides which
# index.html ships (apps/web/project.json), so this checks what was built.
if grep -q 'name="robots" content="noindex' "${DIST}/index.html"; then
    HAS_NOINDEX=yes
else
    HAS_NOINDEX=no
fi

if [ "${ENVIRONMENT}" = "production" ] && [ "${HAS_NOINDEX}" = "yes" ]; then
    echo "ERROR: this production build's index.html carries a noindex robots tag." >&2
    echo "Publishing it would remove the site from search engines. Build with" >&2
    echo "the production configuration (nx run web:build:production)." >&2
    exit 1
fi

if [ "${ENVIRONMENT}" != "production" ] && [ "${HAS_NOINDEX}" = "no" ]; then
    echo "ERROR: this ${ENVIRONMENT} build's index.html has no noindex robots tag." >&2
    echo "Build with its own configuration (nx run web:build:${ENVIRONMENT}), which" >&2
    echo "ships apps/web/src/index.${ENVIRONMENT}.html." >&2
    exit 1
fi

# Production's robots.txt points crawlers at the sitemap. The API serves it
# (GET /api/sitemap.xml, listing pages against WEB_APP_URL) on a hostname of its
# own, and the sitemap protocol only trusts a sitemap on another host when the
# listed host's robots.txt names it, so the line has to be written here, where
# both hostnames are known. Not for the sandbox, whose pages are all noindex.
if [ "${ENVIRONMENT}" = "production" ]; then
    if [ ! -f "${DIST}/robots.txt" ]; then
        echo "ERROR: ${DIST} has no robots.txt. It comes from apps/web/public." >&2
        exit 1
    fi

    if ! grep -q '^Sitemap:' "${DIST}/robots.txt"; then
        printf '\nSitemap: https://%s/api/sitemap.xml\n' "${API_HOST}" >> "${DIST}/robots.txt"
    fi
fi

# Angular content-hashes every script and stylesheet it emits (outputHashing:
# all), so those can be cached for a year: a new build is a new filename.
# Everything else (index.html above all, plus favicon and the email assets in
# public/) keeps its name across builds and must revalidate.
IMMUTABLE="public, max-age=31536000, immutable"
REVALIDATE="public, max-age=0, must-revalidate"

echo "Uploading hashed scripts and stylesheets..."
aws s3 sync "${DIST}" "s3://${BUCKET}" \
    --exclude "*" --include "*.js" --include "*.css" \
    --cache-control "${IMMUTABLE}"

# index.html goes up only once every chunk it names is already there.
echo "Uploading index.html and the remaining files..."
aws s3 sync "${DIST}" "s3://${BUCKET}" \
    --exclude "*.js" --exclude "*.css" \
    --cache-control "${REVALIDATE}" \
    --delete

# Last, so a visitor still on the previous index.html can finish loading the
# chunks it asks for until the invalidation lands.
echo "Removing scripts and stylesheets the new build no longer uses..."
aws s3 sync "${DIST}" "s3://${BUCKET}" \
    --exclude "*" --include "*.js" --include "*.css" \
    --delete

echo "Invalidating CloudFront..."
INVALIDATION="$(aws cloudfront create-invalidation \
    --distribution-id "${DISTRIBUTION}" \
    --paths '/*' \
    --query Invalidation.Id --output text)"
aws cloudfront wait invalidation-completed \
    --distribution-id "${DISTRIBUTION}" \
    --id "${INVALIDATION}"

echo
echo "Published to https://${UI_HOST}"
