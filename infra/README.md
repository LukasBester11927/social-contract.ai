# Social Contract infrastructure

Terraform and deploy scripts for **this application only**: its ECS service, its
web distribution, its media bucket, its certificates and mail identity, its DNS
records and its secrets.

The shared tier it runs on lives in **`MnR-Server-Infrastructure/terraform/`**:
the VPC, the NAT, the one shared ALB, the Graviton ECS hosts, both shared Postgres
instances, the backups, and the registry that allocates hostnames, listener
priorities, database names and host memory across apps. This repo's CI can push
an image, roll a service and publish a bundle, and nothing else.

Two environments. **Sandbox** is for the team's QA and the client's handover
review; **production** is the live site, on the client's own domain.

|         | Sandbox                                                         | Production                                                 |
| ------- | --------------------------------------------------------------- | ---------------------------------------------------------- |
| Web     | https://social-contract.sbx.aws.mnrtesting.co.za                | https://www.social-contract.ai (the apex forwards to it)   |
| API     | https://social-contract-api.sbx.aws.mnrtesting.co.za/api/health | https://api.social-contract.ai/api/health                  |
| DNS     | the shared `aws.mnrtesting.co.za` zone, by the modules          | Squarespace, edited by the client (see "The client's DNS") |
| Mail    | SendGrid SMTP, `sandbox-noreply@monkeyandriver.com`             | Amazon SES API, `no-reply@social-contract.ai`              |
| Deploys | every push to `development`                                     | a manual dispatch of `deploy-production.yml` from `master` |
| Hours   | weekdays 06:00 to 22:00 SAST (see "Out of hours")               | always on                                                  |

**The first production deploy is [`PRODUCTION-RUNBOOK.md`](PRODUCTION-RUNBOOK.md),**
step by step across both repositories and the client's DNS.

---

## What is here vs there

|                                                                | Here | `MnR-Server-Infrastructure/terraform/` |
| -------------------------------------------------------------- | ---- | -------------------------------------- |
| Hostnames, listener priority, database name, memory, ECR repo  |      | yes (`apps.tfvars`)                    |
| The database, its role and its credentials secret              |      | yes (`databases/`)                     |
| Deploy roles and which repos may assume them                   |      | yes (`platform/`)                      |
| Task definition, service, target group, listener rule, API DNS | yes  |                                        |
| Web bucket, CloudFront, certificate, DNS                       | yes  |                                        |
| Client-domain certificates, SES identity (`domain.tf`)         | yes  |                                        |
| Which client-domain names may exist at all                     |      | yes (`externally_validated_hostnames`) |
| Media bucket and the task role's access to it                  | yes  |                                        |
| App secrets (JWT keys, admin password, SendGrid, reCAPTCHA)    | yes  |                                        |
| Image build, API deploy, web publish                           | yes  |                                        |

```
infra/
  app/                  this app's stack, one state file per environment
    main.tf               two module calls and the media bucket
    domain.tf             the client's domain: certificates, SES, its DNS records
    variables.tf          how this app is configured
    env/sandbox.tfvars
    env/production.tfvars
    backend.sandbox.hcl
    backend.production.hcl
  scripts/deploy.sh     roll an API image onto the service
  scripts/deploy-web.sh publish a built web app to S3 and CloudFront
  Makefile              `make help`
```

---

## How it fits together

- **API:** one Node 22 container (512 MiB, arm64) on each environment's shared
  host, behind the shared ALB. The entrypoint
  assembles `DATABASE_URL` from the parts the module injects, applies pending
  Drizzle migrations, then starts the server. The ALB and ECS poll
  `/api/health/live`, which never touches the database; `/api/health` still
  reports the database for a person reading it.
- **Web:** the Angular build configuration named after the environment, which
  swaps in `environment.sandbox.ts` or `environment.production.ts` with the
  API's absolute URL. Calls are cross-origin but same-site (sandbox's names are
  both under `mnrtesting.co.za`, production's both under `social-contract.ai`),
  which is what lets the `sameSite: 'lax'` refresh cookie travel. `CORS_ORIGINS`
  and `WEB_APP_URL` are derived from the registry's UI hostname, so they cannot
  drift. The Docker image builds a third configuration, `docker`, with a
  relative `/api` for the nginx in front of it.
- **Database:** `social_contract_sbx` / `social_contract_prod` on the shared
  Postgres 17 for each environment, TLS verified against the RDS CA bundle
  baked into the image. Production's role has 15 connections, the last of the
  production instance's budget, which is why `db_pool_max` is 6 there.
- **Files:** `mnr-shared-media-social-contract-<env>`, fully private. With no
  `S3_PUBLIC_BASE_URL`, the API signs a URL for every read, `public/` included.
  That saves a second CloudFront distribution. Add one in front of `public/`
  when the report library goes live, since a crawler needs a durable og:image.
- **Mail:** two transports, chosen by `mail_transport`. Sandbox sends SendGrid
  SMTP (`smtp.sendgrid.net:587`, username `apikey`) from the estate's shared
  sender `sandbox-noreply@monkeyandriver.com` as "Social Contract (Sandbox)",
  with the shared key in `SMTP_PASSWORD`. Production sends through **Amazon SES
  in af-south-1 over its API**, as `no-reply@social-contract.ai`, with the task
  role's credentials and no secret at all: Cape Town has no SES SMTP endpoint,
  and another region would carry recipients' addresses out of this one. The
  task role may send only as that one address. Contact enquiries go to
  `contact_enquiry_email` and citizen feedback to `citizen_feedback_email`;
  sandbox mails enquiries only, production both.
- **Captcha:** reCAPTCHA v2 on the contact form and the citizen feedback tab,
  one key per environment, registered against that environment's UI hostname.
  The site key is `recaptcha_site_key` in the tfvars; the secret is
  `RECAPTCHA_SECRET_KEY` in the app secret. Both or neither, or the API will
  not boot.

---

## Sandbox, first time

### 1. Shared tier (MnR-Server-Infrastructure)

The registry entry, the sandbox fleet step-up and the deploy-role trust are on
the infra repo's `feat/social-contract-sandbox` branch. Once merged:

```bash
cd MnR-Server-Infrastructure/terraform
make platform-plan && make platform-apply   # ECR repo, SSM allocation, role trust, t4g.medium
make tunnel ENV=sandbox                      # second terminal, leave running
make db-apply ENV=sandbox                    # database, role, credentials secret
make grafana-plan && make grafana-apply      # the "Social Contract" organization
```

### 2. This stack

```bash
cd infra
make image                        # push an arm64 image tagged with the SHA and `latest`
make app-init  ENV=sandbox
make app-apply ENV=sandbox        # ~10 minutes: CloudFront and its certificate
```

`make image` comes first because Terraform's own task definition points at
`latest`: without an image, the service's first task has nothing to pull and the
circuit breaker gives up on it.

### 3. Secrets

```bash
make secrets ENV=sandbox                                   # what still says REPLACE_ME
make set-secret ENV=sandbox KEY=SMTP_PASSWORD VALUE=<shared sandbox SendGrid key>
make set-secret ENV=sandbox KEY=RECAPTCHA_SECRET_KEY VALUE=<secret half of the sandbox key>
make restart ENV=sandbox                                   # ECS reads secrets at task start
make admin-password ENV=sandbox                            # sign in as admin_email with this
```

`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and `ADMIN_PASSWORD` are generated.
Leave them alone. Rotating either JWT key signs everybody out.

**Adding a key to `secret_keys` later is two steps, in this order.** The module
seeds the secret only when it creates it, so a key named in `main.tf` but never
set leaves the task definition pointing at nothing, and the next deploy fails at
task start. Set the value first with `make set-secret`, then add the key and
`make app-apply`.

### 4. Data

Migrations build the schema on boot and the API creates the bootstrap admin
(`admin_email`) on its first start. The reference rows (geography, score bands,
pillars, the legal pages' content) are loaded once, by hand, with the seeding
script, over the tunnel; municipalities and scores then arrive through the
admin screens and the workbook imports. Where a row has to go in by hand:

```bash
make tunnel ENV=sandbox           # in the infra repo, second terminal
make psql-command ENV=sandbox     # prints the psql command for the app's role
```

The development seed is deliberately not wired up here: it writes demo accounts
with a password published in this repository.

### 5. CI setup, once

1. Set the repository variable `AWS_DEPLOY_ROLE_ARN_SANDBOX` from
   `terraform output -raw github_deploy_sandbox_role_arn` in the infra repo's
   `platform/` stack. The role trusts this repo as
   `Monkey-River@107416919/Social-Contracts-Mono@1324915944`, by ID, because
   GitHub sends immutable OIDC subjects for repos created after 15 July 2026. A
   rename or transfer keeps the IDs but changes the name in the subject, so it
   needs that entry updating too, or every deploy fails at
   `sts:AssumeRoleWithWebIdentity`.
2. The `sandbox-deploy` GitHub Environment is created on the first run. It needs
   no reviewers.
3. If `ubuntu-24.04-arm` runners are not available on the plan, set `ARM_RUNNER`
   to an arm64 runner label.

From then on, a push to `development` runs `.github/workflows/deploy-sandbox.yml`:
lint, typecheck and every test suite against a real Postgres, then the API, then
the web app. The steps themselves are `deploy.reusable.yml`, which production
shares.

---

## Production, first time

Follow [`PRODUCTION-RUNBOOK.md`](PRODUCTION-RUNBOOK.md). It is in this
directory because it covers this stack, the shared tier and the client's DNS
in the one order that works, and it has a rollback for each step.

---

## The client's DNS

`social-contract.ai` is registered at Squarespace and its DNS stays there,
edited by the client in Squarespace's own screens. It also carries their Google
Workspace mail, and nobody on their side has AWS access. That is "Route 2" in
the infra repo (`externally_validated_hostnames`), the way Azi's production
went, and it is why nothing in this stack writes a record for that domain:
`domain.tf` requests what needs a record, and `make dns-records ENV=production`
prints every record the client has to hold for us.

- **The web app is `www.`, not the bare domain.** Squarespace cannot point an
  apex at CloudFront, so the apex stays at Squarespace and forwards to `www`
  there. Nothing in AWS serves `social-contract.ai` itself.
- **Wildcard certificates.** One per region, each for `social-contract.ai` and
  `*.social-contract.ai`, validated by one CNAME. Another name for this client
  is then one CNAME at Squarespace and no certificate work.
- **Records that must stay.** The validation CNAME (renewal depends on it; the
  `certificate-expiry` alarm fires at 45 days if renewal stalls), the three
  DKIM CNAMEs and the `bounce.` MX and TXT (mail lands in spam without them),
  and the `www` and `api` CNAMEs. The runbook hands the client this list.
- **Rules for the client.** Do not edit or delete those records. A CAA record,
  if they ever add one, must allow `amazon.com` or the certificates stop
  renewing. Tell us before moving DMARC beyond `p=none`.
- **Another name later** (`status.`, `data.`): a registry entry or alias in the
  infra repo, the name in `externally_validated_hostnames`, and one CNAME at
  Squarespace. The wildcard already covers it.
- **Leaving.** The client owns the zone, so moving hosting is repointing the
  CNAMEs; this side deletes the certificates and the SES identity.

---

## Day to day

|                      |                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| Client DNS records   | `make dns-records ENV=production`                                                                |
| Logs                 | `make logs ENV=<env>`, or the client's Grafana organization                                      |
| State of the service | `make status ENV=<env>`                                                                          |
| Roll back            | dispatch the workflow with `git_ref` set to an older commit; its image is reused if still in ECR |
| Deploy by hand       | `make image && make deploy ENV=<env>`, `make web-deploy ENV=<env>`                               |
| Change an env var    | edit `app/`, `make app-apply`, then the next CI deploy or `make deploy` (see below)              |

**Terraform does not own the running revision.** The service ignores
`task_definition` so CI-created revisions stick, and `deploy.sh` copies the live
definition with a new image. So a changed environment variable reaches the
container on the next CI deploy or `make deploy`, not at `make app-apply`.

**Sizing is not an input here.** `task_cpu` and `task_memory` are cross-checks
against the registry; to resize, change `apps.tfvars` in the infra repo first,
where the capacity guard can refuse it.

### Out of hours

The sandbox host is terminated at 22:05 on weekdays and over the weekend, and the
service scales to zero at 22:00; the database stops at 22:15. Everything comes
back from 06:00, and the API is serving a few minutes after 06:20. A deploy out
of hours succeeds without starting anything. Scaling the host by hand outside
those hours is in the infra repo's `platform/app-host.tf`.

---

## Cost

Marginal cost of production, af-south-1, roughly USD per month, at the traffic
of a new public site:

|                                                        |              |
| ------------------------------------------------------ | ------------ |
| Host and database                                      | 0            |
| CloudWatch logs (30-day retention)                     | ~1           |
| Secrets Manager (one app secret)                       | 0.40         |
| S3 (web bundle, uploads, versions kept) and CloudFront | ~1-3         |
| SES (USD 0.10 per 1,000 messages) and one alarm        | ~0.20        |
| ACM certificates                                       | 0            |
| **Total**                                              | **~USD 2-5** |

Nothing new on the shared tier: the production fleet goes from 4992 to 5504 of
7600 MiB without a step, and the database is the last 15 connections of the
existing instance's budget, made by lowering Allocation Monkey's and Howler's
limits from 30 to 24. The CloudWatch dashboard is off; it would be the
account's fourth, at USD 3.00.

Marginal cost of the sandbox, af-south-1, roughly USD per month:

|                                                                                |               |
| ------------------------------------------------------------------------------ | ------------- |
| Sandbox host step from t4g.small to t4g.medium, after the schedule             | ~7            |
| CloudWatch logs (7-day retention, health probes not logged)                    | <1            |
| Secrets Manager (one app secret; the DB secret belongs to the databases stack) | 0.40          |
| S3 (web bundle, uploads) and CloudFront at QA traffic                          | <1            |
| ECR images (the platform's lifecycle policy caps how many are kept)            | <1            |
| **Total**                                                                      | **~USD 9-10** |

No new load balancer, NAT, RDS instance or public IPv4 address. The host step is
most of it, and it is shared: either parked sandbox app (Allocation Monkey,
Howler) can now come back without another fleet change.

---

## Module versions

Both module sources in `app/main.tf` are pinned to `terraform-v1.2.0` of
MnR-Server-Infrastructure, the release that added `certificate_arn` and
`manage_dns` for a client-owned domain. Its new inputs default to the old
behaviour, so sandbox plans no resource changes on the bump;
`make sandbox-noop-check` proves it. Bump both together, read
`modules/RELEASES.md` there first, and run `terraform init -upgrade` after
editing, or the cached old module is silently reused.

`make validate` fetches the modules over HTTPS, which needs a GitHub credential
for the private infra repo (a credential helper or `gh auth setup-git`).
