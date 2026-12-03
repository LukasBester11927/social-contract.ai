# =============================================================================
# Social Contract - Makefile
#
# One place for everything you run against this repo: local development, the
# quality gates CI runs, builds, local Docker, and deploying to AWS.
#
#   make help
#
# Two Makefiles, on purpose. This one is the everyday surface and stays usable
# with no AWS credentials at all. infra/Makefile owns everything that talks to
# AWS (Terraform, ECR, ECS, Secrets Manager, S3), and the AWS targets below are
# thin wrappers that hand over to it, so there is one implementation of each
# deploy step and `cd infra && make help` still shows the full set.
#
# The npm scripts in package.json remain the source of truth for the dev and
# database commands; these targets call them rather than restating them.
# =============================================================================

.DEFAULT_GOAL := help
SHELL := /usr/bin/env bash

# Which deployed environment the AWS targets act on, and which Angular build
# configuration build-web produces. Sandbox and production both exist on AWS;
# the default stays sandbox so that a bare `make deploy` can never reach
# production.
ENV ?= sandbox

# `:=`, not `?=`: with `?=` a variable of the same name exported in the shell
# wins, and APP is an easy name to have lying around (a checkout path, say),
# which turns every secret and service name built from it into nonsense.
# `make APP=...` on the command line still overrides these.
APP        := social-contract
REGION     := af-south-1
SSM_APPS   := /mnr/platform/apps

# The Nx daemon outlives the command that started it, which only gets in the
# way of one-shot targets like these.
export NX_DAEMON ?= false

BLUE   := \033[0;34m
GREEN  := \033[0;32m
YELLOW := \033[0;33m
RED    := \033[0;31m
NC     := \033[0m

NX := npx nx

# Every recipe that hands over to infra/ goes through this, so ENV always
# travels with it. Relative on purpose: the checkout path contains a space and
# an ampersand ("Monkey & River"), and an absolute path expanded unquoted into a
# recipe is torn apart by the shell.
INFRA := $(MAKE) --no-print-directory -C infra ENV=$(ENV)

define check_web_config
	@if [ "$(ENV)" != "development" ] && [ "$(ENV)" != "sandbox" ] && [ "$(ENV)" != "production" ] && [ "$(ENV)" != "docker" ]; then \
		printf "$(RED)ENV must be development, sandbox, production or docker for a web build (got '$(ENV)')$(NC)\n"; \
		exit 1; \
	fi
endef

.PHONY: help
help: ## Show this help
	@printf "$(BLUE)Social Contract$(NC)\n"
	@printf "$(YELLOW)AWS and web build targets take ENV=<env> (default: $(ENV))$(NC)\n"
	@awk 'BEGIN {FS = ":.*?## "} \
		/^##@/ { printf "\n$(YELLOW)%s$(NC)\n", substr($$0, 5) } \
		/^[a-zA-Z0-9_-]+:.*?## / { printf "  $(GREEN)%-18s$(NC) %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
	@printf "\n$(YELLOW)CI:$(NC) a push to \`development\` runs check, then deploys the API and the web\n"
	@printf "app to sandbox (.github/workflows/deploy-sandbox.yml). Production is a manual\n"
	@printf "dispatch of deploy-production.yml from master. The deploy targets here are for\n"
	@printf "doing the same thing by hand.\n\n"

##@ Setup

.PHONY: install
install: ## Install dependencies exactly as the lock file pins them (npm ci)
	npm ci

.PHONY: env
env: ## Create .env from .env.example, if there is none yet
	@if [ -f .env ]; then \
		printf "$(YELLOW).env already exists; left alone$(NC)\n"; \
	else \
		cp .env.example .env && printf "$(GREEN)created .env from .env.example$(NC)\n"; \
	fi

.PHONY: setup
setup: install env db-up db-migrate db-test-setup ## First run: install, .env, containers, migrate both databases
	@printf "$(GREEN)ready: make dev$(NC)\n"

##@ Development

.PHONY: dev
dev: ## Start the API (:3000) and the web app (:4200)
	npm start

.PHONY: dev-api
dev-api: ## Start the API only
	npm run start:api

.PHONY: dev-web
dev-web: ## Start the web app only
	npm run start:web

##@ Local database (docker-compose.dev.yml: Postgres, Mailpit, MinIO)

.PHONY: db-up
db-up: ## Start Postgres, Mailpit (:8025) and MinIO (:9001)
	npm run db:up

.PHONY: db-down
db-down: ## Stop the development containers
	npm run db:down

.PHONY: db-reset
db-reset: ## Recreate the development containers with EMPTY volumes
	npm run db:reset

.PHONY: db-migrate
db-migrate: ## Apply pending migrations to the development database
	npm run db:migrate

.PHONY: db-generate
db-generate: ## Emit a migration after a schema change (review the SQL, then commit it)
	npm run db:generate

.PHONY: db-seed
db-seed: ## Seed the LOCAL database with fixtures (refuses anything but localhost)
	npm run db:seed

.PHONY: db-test-setup
db-test-setup: ## Create and migrate social_contracts_test; rerun after a schema change
	npm run db:test:setup

.PHONY: db-studio
db-studio: ## Open Drizzle Studio
	npm run db:studio

.PHONY: db-shell
db-shell: ## psql into the development database
	docker compose -f docker-compose.dev.yml exec postgres \
		psql -U $${POSTGRES_USER:-social_contracts} -d $${POSTGRES_DB:-social_contracts}

##@ Quality

.PHONY: lint
lint: ## ESLint, every project
	$(NX) run-many -t lint

.PHONY: typecheck
typecheck: ## TypeScript, every project
	$(NX) run-many -t typecheck

.PHONY: test
test: ## Unit and API tests (the API suites need db-up and db-test-setup, or they skip)
	$(NX) run-many -t test -p api web shared-api-types shared-ui

.PHONY: e2e
e2e: ## Playwright end-to-end tests
	npm run e2e

.PHONY: affected
affected: ## lint, typecheck, test and build for what changed only
	npm run affected

.PHONY: format
format: ## Prettier, write
	npm run format

.PHONY: format-check
format-check: ## Prettier, check only
	npm run format:check

.PHONY: punctuation
punctuation: ## The ASCII punctuation rule (no em-dashes and friends) over the whole repo
	npm run lint:punctuation

.PHONY: check
check: punctuation lint typecheck test ## Everything the CI check job runs, before you push

##@ Build

.PHONY: build
build: build-api build-web ## Production builds of the API and the web app (web: ENV=...)

.PHONY: build-api
build-api: ## Build the API into dist/apps/api
	$(NX) run api:build:production

.PHONY: build-web
build-web: ## Build the web app for ENV into dist/apps/web (sandbox and production bake in their AWS API URL)
	$(call check_web_config)
	$(NX) run web:build:$(ENV)
	@printf "$(GREEN)built dist/apps/web/browser for $(ENV)$(NC)\n"

.PHONY: sync-sandbox-index
sync-sandbox-index: ## Rebuild index.sandbox.html from index.html (run after editing index.html)
	node tools/sync-sandbox-index.mjs

.PHONY: clean
clean: ## Remove build output and the Nx cache
	rm -rf dist tmp .angular/cache
	$(NX) reset

##@ Local Docker (docker-compose.yml: the whole stack behind nginx on :8080)

.PHONY: docker-up
docker-up: ## Build and start Postgres, the API and the web app
	npm run docker:up

.PHONY: docker-down
docker-down: ## Stop the stack
	npm run docker:down

.PHONY: docker-logs
docker-logs: ## Tail the stack's logs
	npm run docker:logs

.PHONY: docker-build-api
docker-build-api: ## Build the API image for this machine (AWS needs arm64: make image)
	docker build -f apps/api/Dockerfile -t social-contract-api:local .

.PHONY: docker-build-web
docker-build-web: ## Build the nginx web image used by docker-compose.yml
	docker build -f apps/web/Dockerfile -t social-contract-web:local .

##@ Deploy to AWS (needs AWS credentials; hands over to infra/Makefile)

.PHONY: verify-url
verify-url: ## Check environment.ENV.ts against the API hostname the registry claims
	@if [ "$(ENV)" != "sandbox" ] && [ "$(ENV)" != "production" ]; then \
		printf "$(RED)ENV must be sandbox or production (got '$(ENV)')$(NC)\n"; exit 1; \
	fi
	@file="apps/web/src/environments/environment.$(ENV).ts"; \
	[ -f "$$file" ] || { printf "$(RED)$$file does not exist$(NC)\n"; exit 1; }; \
	host=$$(aws ssm get-parameter --region $(REGION) \
		--name "$(SSM_APPS)/$(APP)/$(ENV)/api-hostname" \
		--query Parameter.Value --output text) || { \
			printf "$(RED)could not read $(SSM_APPS)/$(APP)/$(ENV)/api-hostname$(NC)\n"; exit 1; }; \
	expected="https://$$host/api"; \
	if grep -Fq "apiBaseUrl: '$$expected'" "$$file"; then \
		printf "$(GREEN)$(ENV): apiBaseUrl matches the registry$(NC)  $$expected\n"; \
	else \
		printf "$(RED)$(ENV): $$file does not point at $$expected$(NC)\n"; \
		printf "$(YELLOW)The registry wins: fix the file, or move the hostname in\n"; \
		printf "MnR-Server-Infrastructure's apps.tfvars first.$(NC)\n"; \
		exit 1; \
	fi

.PHONY: image
image: ## Build the arm64 API image and push it to ECR (TAG=..., default: git sha)
	@$(INFRA) image TAG=$(TAG)

.PHONY: deploy-api
deploy-api: ## Roll an API image onto ENV (TAG=..., default: git sha)
	@$(INFRA) deploy TAG=$(TAG)

.PHONY: deploy-web
deploy-web: ## Build the web app for ENV and publish it to S3 and CloudFront
	@$(INFRA) web-deploy

.PHONY: deploy
deploy: ## The whole release by hand: push the image, roll the API, then publish the web app
	@TAG=$${TAG:-$$(git rev-parse --short HEAD)}; \
	if [ -n "$$(git status --porcelain)" ]; then \
		printf "$(YELLOW)Uncommitted changes: the image is tagged $$TAG but is built from\n"; \
		printf "your working tree, so the tag will not describe what is running.$(NC)\n"; \
	fi; \
	$(INFRA) image TAG=$$TAG && \
	$(INFRA) deploy TAG=$$TAG && \
	$(INFRA) web-deploy

.PHONY: restart
restart: ## Restart the API on ENV without a new image (picks up changed secrets)
	@$(INFRA) restart

.PHONY: status
status: ## Running task and deployment state on ENV
	@$(INFRA) status

.PHONY: logs
logs: ## Tail the API's CloudWatch logs on ENV
	@$(INFRA) logs

.PHONY: secrets
secrets: ## Which app secrets on ENV still say REPLACE_ME (values never printed)
	@$(INFRA) secrets

.PHONY: admin-password
admin-password: ## Print the generated bootstrap admin password for ENV
	@$(INFRA) admin-password

.PHONY: psql-command
psql-command: ## Print the psql command for ENV's database, for manual SQL (needs a tunnel)
	@$(INFRA) psql-command

.PHONY: infra-plan
infra-plan: ## terraform plan for ENV's app stack (run `make -C infra app-init` once first)
	@$(INFRA) app-plan

.PHONY: infra-apply
infra-apply: ## terraform apply for ENV's app stack
	@$(INFRA) app-apply
