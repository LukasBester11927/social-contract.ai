#!/usr/bin/env bash
# Roll a new image onto an ECS service.
#
# Used by GitHub Actions and runnable by hand, so a manual deploy and a pipeline
# deploy are the same operation rather than two things that drift apart.
#
# What it does:
#   1. Reads the service's CURRENT task definition.
#   2. Swaps only the image, keeping every other setting (which Terraform owns).
#   3. Registers that as a new revision and points the service at it.
#   4. Waits for the deployment to stabilise, and fails loudly if it does not.
#
# Step 2 is why this does not clobber Terraform-managed configuration: it is a
# read-modify-write of the live definition, not a re-render from a template.
#
# The same script every app on the shared tier carries (Allocation-Monkey-API is
# the original), changed only in the two defaults below. Keep it that way: a fix
# found in one copy should be easy to carry to the others.
#
# OUT OF HOURS IN SANDBOX. The service is scaled to zero at 22:00 on weekdays and
# over the weekend, and the host is gone. A deploy then registers the revision,
# finds a service that wants no tasks, reports it stable and exits 0. Nothing has
# been proven to start; that happens at 06:20 the next weekday morning.
#
# Usage:
#   infra/scripts/deploy.sh <production|sandbox> <image-tag>

set -euo pipefail

ENVIRONMENT="${1:-}"
IMAGE_TAG="${2:-}"

APPLICATION="${APPLICATION:-social-contract}"
SSM_PREFIX="${SSM_PREFIX:-/mnr/platform/shared}"
ECR_REPOSITORY="${ECR_REPOSITORY:-social-contract-api}"

if [ "${ENVIRONMENT}" != "production" ] && [ "${ENVIRONMENT}" != "sandbox" ]; then
    echo "Usage: $0 <production|sandbox> <image-tag>" >&2
    exit 1
fi

if [ -z "${IMAGE_TAG}" ]; then
    echo "ERROR: an image tag is required. Use the commit SHA, not 'latest'," >&2
    echo "so the running revision records exactly what is deployed." >&2
    exit 1
fi

for cmd in aws jq; do
    command -v "${cmd}" >/dev/null 2>&1 || { echo "ERROR: ${cmd} is required." >&2; exit 1; }
done

SERVICE="${APPLICATION}-api-${ENVIRONMENT}"
FAMILY="${SERVICE}"

# TWO CLUSTERS, ONE PER ENVIRONMENT (ADR-005: separate app hosts for production
# and sandbox). The platform publishes ecs-cluster-prod-name and
# ecs-cluster-sandbox-name; there is deliberately no single ecs-cluster-name.
#
# Derived from the environment argument the same way modules/shared-tier-service
# derives it from var.environment, so there is no way to point a sandbox deploy at
# the production cluster.
if [ "${ENVIRONMENT}" = "production" ]; then
    CLUSTER_PARAM="ecs-cluster-prod-name"
else
    CLUSTER_PARAM="ecs-cluster-sandbox-name"
fi

CLUSTER="$(aws ssm get-parameter --name "${SSM_PREFIX}/${CLUSTER_PARAM}" --query Parameter.Value --output text)"
REPOSITORY_URL="$(aws ssm get-parameter --name "${SSM_PREFIX}/ecr/${ECR_REPOSITORY}/repository-url" --query Parameter.Value --output text)"
IMAGE="${REPOSITORY_URL}:${IMAGE_TAG}"

echo "Cluster:  ${CLUSTER}"
echo "Service:  ${SERVICE}"
echo "Image:    ${IMAGE}"
echo

# Fail before touching the service if the image is not actually in ECR. Otherwise
# the deployment starts, fails to pull, and the circuit breaker rolls it back
# several minutes later with a less obvious error.
echo "Verifying the image exists..."
if ! aws ecr describe-images \
    --repository-name "${ECR_REPOSITORY}" \
    --image-ids "imageTag=${IMAGE_TAG}" \
    >/dev/null 2>&1; then
    echo "ERROR: ${ECR_REPOSITORY}:${IMAGE_TAG} is not in ECR. Push it first." >&2
    exit 1
fi

echo "Reading the current task definition..."
CURRENT="$(aws ecs describe-task-definition --task-definition "${FAMILY}" --query taskDefinition)"

# Swap the image and strip the server-populated fields, which register-task-definition
# rejects as unknown parameters.
NEW_DEFINITION="$(printf '%s' "${CURRENT}" | jq \
    --arg IMAGE "${IMAGE}" \
    '.containerDefinitions |= map(if .name == "api" then .image = $IMAGE else . end)
     | del(
         .taskDefinitionArn,
         .revision,
         .status,
         .requiresAttributes,
         .compatibilities,
         .registeredAt,
         .registeredBy,
         .deregisteredAt
       )')"

echo "Registering a new revision..."
NEW_ARN="$(aws ecs register-task-definition \
    --cli-input-json "${NEW_DEFINITION}" \
    --query 'taskDefinition.taskDefinitionArn' \
    --output text)"

echo "Registered: ${NEW_ARN}"

echo "Updating the service..."
aws ecs update-service \
    --cluster "${CLUSTER}" \
    --service "${SERVICE}" \
    --task-definition "${NEW_ARN}" \
    >/dev/null

echo "Waiting for the deployment to stabilise (the circuit breaker rolls back on failure)..."
if aws ecs wait services-stable --cluster "${CLUSTER}" --services "${SERVICE}"; then
    echo
    echo "Deployed ${IMAGE_TAG} to ${ENVIRONMENT}."
else
    echo
    echo "ERROR: the service did not stabilise. Recent events:" >&2
    aws ecs describe-services \
        --cluster "${CLUSTER}" \
        --services "${SERVICE}" \
        --query 'services[0].events[:10].[createdAt,message]' \
        --output table >&2
    echo >&2
    echo "Container logs: /mnr/app/${APPLICATION}/${ENVIRONMENT}/api" >&2
    exit 1
fi
