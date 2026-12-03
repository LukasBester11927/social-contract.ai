# =============================================================================
# Social Contract - application infrastructure
#
# This covers only THIS app: its ECS service, its web distribution, its media
# bucket, its certificates and mail identity, its DNS records and its secrets. The shared tier it runs on (VPC, NAT,
# shared ALB, ECS hosts, shared RDS instances) and the per-tenant databases live
# in MnR-Server-Infrastructure under terraform/.
#
# Hostnames, the listener priority, the database name and the container's size
# are claimed in that repo's terraform/accounts/shared-services/apps.tfvars.
#
#   make help
# =============================================================================

.DEFAULT_GOAL := help
SHELL := /usr/bin/env bash

# `:=`, not `?=`, for the fixed names: with `?=` a shell that exports APP (a
# checkout path, say) wins, and `make secrets` asks Secrets Manager for a secret
# named after a folder. `make APP=...` on the command line still overrides
# these. ENV keeps `?=` and its sandbox default.
REGION     := af-south-1
ENV        ?= sandbox
APP        := social-contract
APP_REPO   := social-contract-api
SSM_PREFIX := /mnr/platform/shared

# AWS CLI v2 pipes text output through `less` when it sees a terminal, and
# less's line handling overwrote the start of the status lines `dns-records`
# prints ("ISSUEDast-1"). Nothing here wants a pager.
export AWS_PAGER :=

# Repository root, so image builds get the right Docker context.
#
# ALWAYS QUOTE "$(ROOT)" IN A RECIPE. The checkout path contains a space and an
# ampersand ("Monkey & River"): unquoted, the space splits the argument and the
# `&` backgrounds everything to its left, and docker reports a missing file
# that names neither.
ROOT := $(shell cd .. && pwd)

BLUE   := \033[0;34m
GREEN  := \033[0;32m
YELLOW := \033[0;33m
RED    := \033[0;31m
NC     := \033[0m

define check_env
	@if [ "$(ENV)" != "production" ] && [ "$(ENV)" != "sandbox" ]; then \
		printf "$(RED)ENV must be production or sandbox (got '$(ENV)')$(NC)\n"; exit 1; \
	fi; \
	if [ ! -f "app/env/$(ENV).tfvars" ]; then \
		printf "$(RED)app/env/$(ENV).tfvars does not exist.$(NC)\n"; exit 1; \
	fi
endef

# -----------------------------------------------------------------------------
# Does the initialized backend match ENV?
#
# Copied from Allocation-Monkey-API, where its absence destroyed production on
# 2026-08-27: `make app-apply ENV=sandbox` ran in a directory still initialized
# against the production backend, so Terraform read production's state, was
# handed sandbox's variables, and correctly concluded every resource had to be
# renamed. Nothing in the output said "wrong state"; it read as a large diff.
#
# `terraform init` records the backend it configured in
# app/.terraform/terraform.tfstate, and every backend.<env>.hcl here puts the
# environment in the key path, so comparing the two is the whole check.
# -----------------------------------------------------------------------------
define check_backend
	@if [ ! -f app/.terraform/terraform.tfstate ]; then \
		printf "$(RED)app/ is not initialized.$(NC)\n"; \
		printf "$(YELLOW)  Run: make app-init ENV=$(ENV)$(NC)\n"; \
		exit 1; \
	fi; \
	KEY=$$(python3 -c "import json;print(json.load(open('app/.terraform/terraform.tfstate'))['backend']['config']['key'])" 2>/dev/null); \
	if [ -z "$$KEY" ]; then \
		printf "$(RED)Could not read the initialized backend key from app/.terraform/terraform.tfstate.$(NC)\n"; \
		printf "$(YELLOW)  Run: make app-init ENV=$(ENV)$(NC)\n"; \
		exit 1; \
	fi; \
	case "$$KEY" in \
		*/$(ENV)/*) ;; \
		*) \
			printf "$(RED)BACKEND/ENV MISMATCH - refusing to run.$(NC)\n\n"; \
			printf "  ENV=$(ENV), but app/ is initialized against state:\n"; \
			printf "    $$KEY\n\n"; \
			printf "  Terraform would read THAT state and apply $(ENV) variables to it,\n"; \
			printf "  which renames, and so destroys and recreates, the whole app.\n\n"; \
			printf "$(YELLOW)  Fix: make app-init ENV=$(ENV)$(NC)\n"; \
			exit 1;; \
	esac
endef

.PHONY: help
help: ## Show this help
	@printf "$(BLUE)Social Contract application infrastructure$(NC)\n\n"
	@printf "$(YELLOW)Most targets take ENV=production|sandbox (default: $(ENV)).$(NC)\n\n"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  $(GREEN)%-18s$(NC) %s\n", $$1, $$2}'
	@printf "\n$(YELLOW)Prerequisites, in MnR-Server-Infrastructure/terraform:$(NC)\n"
	@printf "  1. social-contract registered in accounts/shared-services/apps.tfvars\n"
	@printf "  2. make platform-apply           (ECR repo, SSM allocation, deploy-role trust)\n"
	@printf "  3. make db-apply ENV=<env>       (database, role and credentials secret)\n"
	@printf "  4. make grafana-apply            (the client's Grafana organization)\n"
	@printf "\n$(YELLOW)Then here, the first time:$(NC)\n"
	@printf "  make image                       # so the first task has something to pull\n"
	@printf "  make app-init ENV=<env> && make app-apply ENV=<env>\n"
	@printf "  make set-secret ENV=sandbox KEY=SMTP_PASSWORD VALUE=<shared sandbox SendGrid key>\n"
	@printf "  make set-secret ENV=<env> KEY=RECAPTCHA_SECRET_KEY VALUE=<secret half of its key>\n"
	@printf "  make deploy ENV=<env> && make web-deploy ENV=<env>\n"
	@printf "  make admin-password ENV=<env>   # sign in as admin_email\n\n"
	@printf "After that, a push to \`development\` deploys sandbox through CI, and production is\n"
	@printf "a manual dispatch of .github/workflows/deploy-production.yml from master.\n"
	@printf "Production's first time has more to it (the client's DNS, SES): infra/PRODUCTION-RUNBOOK.md.\n"
	@printf "Day-to-day targets are also reachable from the repo root Makefile.\n\n"

# -----------------------------------------------------------------------------
# Terraform
# -----------------------------------------------------------------------------

.PHONY: fmt
fmt: ## terraform fmt
	@terraform -chdir=app fmt -recursive .

.PHONY: validate
validate: ## terraform validate, with no backend and no AWS credentials
	@GIT_TERMINAL_PROMPT=0 terraform -chdir=app init -backend=false -input=false >/dev/null
	@terraform -chdir=app validate

.PHONY: app-init
app-init: ## Init the app stack for ENV
	$(call check_env)
	@terraform -chdir=app init -reconfigure -backend-config=backend.$(ENV).hcl

.PHONY: app-plan
app-plan: ## Plan the app stack for ENV
	$(call check_env)
	$(call check_backend)
	@terraform -chdir=app plan -var-file=env/$(ENV).tfvars

.PHONY: app-apply
app-apply: ## Apply the app stack for ENV
	$(call check_env)
	$(call check_backend)
	@terraform -chdir=app apply -var-file=env/$(ENV).tfvars

.PHONY: app-output
app-output: ## Show app stack outputs for ENV
	$(call check_env)
	$(call check_backend)
	@terraform -chdir=app output

# The first pass on a custom domain (infra/app/domain.tf). CloudFront and the
# ALB listener refuse a certificate ACM has not issued, and it cannot be issued
# until the client has added the validation record, so the certificates and the
# SES identity go first, on their own, and print what the client has to add.
.PHONY: app-apply-domain
app-apply-domain: ## First pass on a custom domain: certificates and SES identity only, then print the records
	$(call check_env)
	$(call check_backend)
	@terraform -chdir=app apply -var-file=env/$(ENV).tfvars \
		-target=aws_acm_certificate.ui -target=aws_acm_certificate.api \
		-target=aws_sesv2_configuration_set.mail -target=aws_sesv2_email_identity.mail \
		-target=aws_sesv2_email_identity_mail_from_attributes.mail
	@$(MAKE) --no-print-directory dns-records ENV=$(ENV)

.PHONY: dns-records
dns-records: ## Print the DNS records the client adds at Squarespace for ENV (host, type, value)
	$(call check_env)
	$(call check_backend)
	@command -v jq >/dev/null || { printf "$(RED)jq is required$(NC)\n"; exit 1; }
	@set -o pipefail; for list in dns_records_before_launch dns_records_cutover; do \
		printf "\n$(YELLOW)%s$(NC)\n" "$$list"; \
		terraform -chdir=app output -json "$$list" 2>/dev/null \
			| jq -r 'if (. // []) == [] then "  (none yet: available after the apply that creates them)" else .[] | "  \(.type)\t\(.host)\t\(.value)\(if .priority then "\t(priority \(.priority))" else "" end)\n    \(.purpose)" end' \
			|| printf "  (none yet: available after the apply that creates them)\n"; \
	done
	@# Live, from ACM and SES. Terraform state cannot answer this: plan never
	@# writes state, so a status kept there would only move on the next apply.
	@DOMAIN=$$(terraform -chdir=app output -json custom_domain 2>/dev/null | jq -r '. // empty'); \
	if [ -z "$$DOMAIN" ]; then printf "\n(no custom_domain in $(ENV))\n"; exit 0; fi; \
	printf "\n$(YELLOW)Certificates for %s, live:$(NC)\n" "$$DOMAIN"; \
	for region in us-east-1 $(REGION); do \
		printf "  %-11s " "$$region"; \
		aws acm list-certificates --region "$$region" \
			--query "CertificateSummaryList[?DomainName=='$$DOMAIN'].Status" --output text; \
	done; \
	printf "$(YELLOW)SES identity, live:$(NC)\n"; \
	aws sesv2 get-email-identity --region $(REGION) --email-identity "$$DOMAIN" \
		--query '[DkimAttributes.Status,MailFromAttributes.MailFromDomainStatus,VerifiedForSendingStatus]' \
		--output text 2>/dev/null | awk '{ printf "  dkim %s, mailFrom %s, sending %s\n", $$1, $$2, $$3 }' \
		| grep . || printf "  not created yet\n"; \
	printf "$(YELLOW)SES production access, live:$(NC) "; \
	aws sesv2 get-account --region $(REGION) --query ProductionAccessEnabled --output text

# The sandbox has to stay exactly as it is through production's changes. This
# fails unless its plan changes no resource, which is the check to run after
# anything in infra/app moves, the module tag above all. Resources only: the
# new outputs (empty lists in sandbox) count as a change to -detailed-exitcode
# and change nothing that runs. A plan file can hold secret values, so it goes
# in a fresh temporary directory and only that one file and its directory are
# removed afterwards.
.PHONY: sandbox-noop-check
sandbox-noop-check: ## Fail unless the sandbox plan changes no resource (run after app-init ENV=sandbox)
	@$(MAKE) --no-print-directory check-backend-only ENV=sandbox
	@set -eo pipefail; \
	plan_dir=$$(mktemp -d); \
	trap 'rm -f -- "$$plan_dir/sandbox.tfplan"; rmdir -- "$$plan_dir"' EXIT; \
	terraform -chdir=app plan -var-file=env/sandbox.tfvars -input=false -out="$$plan_dir/sandbox.tfplan" >/dev/null; \
	changes=$$(terraform -chdir=app show -json "$$plan_dir/sandbox.tfplan" \
		| jq -r '.resource_changes[]? | select(.change.actions != ["no-op"] and .change.actions != ["read"]) | "  \(.change.actions | join("/"))  \(.address)"'); \
	if [ -z "$$changes" ]; then \
		printf "$(GREEN)sandbox: no resource changes$(NC)\n"; \
	else \
		printf "$(RED)sandbox plans resource changes:$(NC)\n%s\n" "$$changes"; \
		printf "$(YELLOW)Read them with make app-plan ENV=sandbox before applying anything to sandbox.$(NC)\n"; \
		exit 1; \
	fi

.PHONY: check-backend-only
check-backend-only:
	$(call check_env)
	$(call check_backend)

# -----------------------------------------------------------------------------
# Secrets
# -----------------------------------------------------------------------------

.PHONY: secrets
secrets: ## Show which keys in the ENV app secret still say REPLACE_ME (values are never printed)
	$(call check_env)
	@aws secretsmanager get-secret-value \
		--secret-id "/mnr/app/$(APP)/$(ENV)/api" \
		--query SecretString --output text | jq 'map_values(if . == "REPLACE_ME" then "** NOT SET **" else "(set)" end)'

.PHONY: set-secret
set-secret: ## Set one key: make set-secret ENV=sandbox KEY=SMTP_PASSWORD VALUE=xxx
	$(call check_env)
	@if [ -z "$(KEY)" ] || [ -z "$(VALUE)" ]; then \
		printf "$(RED)KEY and VALUE are required$(NC)\n"; exit 1; \
	fi
	@SECRET="/mnr/app/$(APP)/$(ENV)/api"; \
	CURRENT=$$(aws secretsmanager get-secret-value --secret-id "$$SECRET" --query SecretString --output text); \
	UPDATED=$$(printf '%s' "$$CURRENT" | jq --arg k "$(KEY)" --arg v "$(VALUE)" '.[$$k] = $$v'); \
	aws secretsmanager put-secret-value --secret-id "$$SECRET" --secret-string "$$UPDATED" >/dev/null; \
	printf "$(GREEN)set $(KEY) in $$SECRET$(NC)\n"; \
	printf "$(YELLOW)ECS reads secrets at task start. Restart to pick it up: make restart ENV=$(ENV)$(NC)\n"

.PHONY: admin-password
admin-password: ## Print the generated password of the bootstrap admin for ENV
	$(call check_env)
	@aws secretsmanager get-secret-value \
		--secret-id "/mnr/app/$(APP)/$(ENV)/api" \
		--query SecretString --output text | jq -r .ADMIN_PASSWORD

# -----------------------------------------------------------------------------
# Images and deploys
# -----------------------------------------------------------------------------

.PHONY: login
login: ## Log Docker in to ECR
	@REG=$$(aws ssm get-parameter --name "$(SSM_PREFIX)/ecr/$(APP_REPO)/repository-url" \
		--query Parameter.Value --output text | cut -d/ -f1); \
	aws ecr get-login-password --region $(REGION) | docker login --username AWS --password-stdin $$REG

.PHONY: image
image: login ## Build and push the API image for arm64 (TAG=<tag>, default: git sha)
	@TAG=$${TAG:-$$(git rev-parse --short HEAD)}; \
	URL=$$(aws ssm get-parameter --name "$(SSM_PREFIX)/ecr/$(APP_REPO)/repository-url" \
		--query Parameter.Value --output text); \
	printf "$(BLUE)building $$URL:$$TAG for linux/arm64$(NC)\n"; \
	docker buildx build --platform linux/arm64 \
		-t "$$URL:$$TAG" -t "$$URL:latest" -f "$(ROOT)/apps/api/Dockerfile" --push "$(ROOT)"

.PHONY: deploy
deploy: ## Roll an API image onto ENV (TAG=<tag>, default: git sha)
	$(call check_env)
	@TAG=$${TAG:-$$(git rev-parse --short HEAD)}; \
	./scripts/deploy.sh $(ENV) $$TAG

.PHONY: restart
restart: ## Restart the API on ENV without a new image, to pick up changed secrets
	$(call check_env)
	@CLUSTER=$$(aws ssm get-parameter --name "$(SSM_PREFIX)/$(CLUSTER_PARAM)" --query Parameter.Value --output text); \
	aws ecs update-service --cluster "$$CLUSTER" --service "$(APP)-api-$(ENV)" --force-new-deployment >/dev/null; \
	printf "$(GREEN)new deployment started; make status ENV=$(ENV) to follow it$(NC)\n"

.PHONY: web-deploy
web-deploy: ## Build the web app for ENV and publish it to S3 and CloudFront
	$(call check_env)
	@cd "$(ROOT)" && npx nx run web:build:$(ENV)
	@./scripts/deploy-web.sh $(ENV) "$(ROOT)/dist/apps/web/browser"

# -----------------------------------------------------------------------------
# Database access
#
# Nothing seeds a deployed environment. Migrations build the schema, the API
# creates the bootstrap admin on boot, and everything else arrives through the
# admin screens and the workbook imports. Where a row has to be put in by hand,
# this prints the psql command to do it with.
#
# The development seed (apps/api/src/db/seed) is deliberately NOT offered here:
# it writes demo accounts with a password published in this repository, and it
# refuses any host but a local one for exactly that reason.
# -----------------------------------------------------------------------------

.PHONY: psql-command
psql-command: ## Print the psql command for ENV's database (needs an open tunnel)
	$(call check_env)
	@DB=$$(aws ssm get-parameter --name "/mnr/platform/apps/$(APP)/$(ENV)/database-name" \
		--query Parameter.Value --output text); \
	ROLE=$$(aws ssm get-parameter --name "/mnr/platform/apps/$(APP)/$(ENV)/database-role" \
		--query Parameter.Value --output text); \
	SECRET=$$(aws ssm get-parameter --name "/mnr/platform/apps/$(APP)/$(ENV)/db-secret-name" \
		--query Parameter.Value --output text); \
	printf "$(YELLOW)With the tunnel from the infra repo open on 127.0.0.1:5432:$(NC)\n\n"; \
	printf "  PGPASSWORD=\$$(aws secretsmanager get-secret-value --secret-id %s \\\\\n" "$$SECRET"; \
	printf "    --query SecretString --output text | jq -r .password) \\\\\n"; \
	printf "  psql \"host=127.0.0.1 port=5432 dbname=%s user=%s sslmode=require\"\n\n" "$$DB" "$$ROLE"; \
	printf "$(YELLOW)Add -v ON_ERROR_STOP=1 -1 -f <file.sql> to run a file in one transaction.\n"; \
	printf "sslmode=require, not verify-full: through the tunnel the certificate names the\n"; \
	printf "RDS endpoint rather than 127.0.0.1. The tunnel is itself encrypted, and the\n"; \
	printf "container verifies fully.$(NC)\n"

# -----------------------------------------------------------------------------
# Operations
# -----------------------------------------------------------------------------

.PHONY: logs
logs: ## Tail the API logs for ENV
	$(call check_env)
	@aws logs tail /mnr/app/$(APP)/$(ENV)/api --follow

# TWO clusters, one per environment (ADR-005). There is deliberately no single
# ecs-cluster-name parameter; reading one fails with ParameterNotFound.
CLUSTER_PARAM = $(if $(filter production,$(ENV)),ecs-cluster-prod-name,ecs-cluster-sandbox-name)

.PHONY: status
status: ## Show the running task and deployment state for ENV
	$(call check_env)
	@CLUSTER=$$(aws ssm get-parameter --name "$(SSM_PREFIX)/$(CLUSTER_PARAM)" --query Parameter.Value --output text); \
	aws ecs describe-services --cluster "$$CLUSTER" --services "$(APP)-api-$(ENV)" \
		--query 'services[0].{desired:desiredCount,running:runningCount,pending:pendingCount,taskDef:taskDefinition,status:status}' \
		--output table

# -----------------------------------------------------------------------------
# Pointers to the shared tier
# -----------------------------------------------------------------------------

.PHONY: tunnel
tunnel: ## (lives in the infra repo) Open an SSM tunnel to the ENV database
	@printf "$(YELLOW)The database tunnel lives with the shared tier:$(NC)\n"
	@printf "  cd ../../MnR-Server-Infrastructure/terraform && make tunnel ENV=$(ENV)\n"

# -----------------------------------------------------------------------------
# The repo root Makefile's names for the same steps, so the same command works
# from either directory. `deploy` is the one name that cannot be shared: here it
# rolls the API image only, while at the root it is the whole release.
# -----------------------------------------------------------------------------

.PHONY: infra-plan infra-apply deploy-api deploy-web
infra-plan: app-plan ## Alias of app-plan (the root Makefile's name)
infra-apply: app-apply ## Alias of app-apply (the root Makefile's name)
deploy-api: deploy ## Alias of deploy, the API only (the root Makefile's name)
deploy-web: web-deploy ## Alias of web-deploy (the root Makefile's name)
