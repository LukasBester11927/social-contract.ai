# Production runbook: first deploy on social-contract.ai

The first production release of Social Contract, end to end: the shared tier,
this stack, the client's DNS at Squarespace, and the cutover from the client's
Squarespace website to the app. Follow it in order. Each phase ends with a
check, and nothing in a phase depends on a later one.

|           |                                                                 |
| --------- | --------------------------------------------------------------- |
| Web       | https://www.social-contract.ai (the bare domain forwards to it) |
| API       | https://api.social-contract.ai/api/health                       |
| Mail      | `no-reply@social-contract.ai`, Amazon SES in af-south-1         |
| DNS       | Squarespace, the client's account; we add records with access   |
| Sandbox   | untouched: nothing here applies to it, and phase 3 proves it    |
| Lead time | about two working days, mostly waiting on SES and DNS           |
| Downtime  | none for other apps; the cutover moves only `www` and the apex  |

Two repositories are involved. Paths below are relative to each:

- **app**: `Social-Contracts-Mono`
- **infra**: `MnR-Server-Infrastructure`

Every AWS and Terraform command runs as the shared-services account:
`export AWS_PROFILE=shared-services` (and `aws sso login --profile
shared-services` when its session has expired) in each terminal, the tunnel's
included.

---

## The order at a glance

Only three steps can touch anything that is already running: the Howler
change (0.5, done), the shared-tier applies (phase 2) and the cutover (phase
8). Each is gated by a check before it and has a rollback after it.

| #   | Step                                                  | What it can affect                                                            | Undo                                 |
| --- | ----------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------ |
| 0   | Lead-time items: SES access, reCAPTCHA key, sign-offs | Nothing live                                                                  | n/a                                  |
| 0.5 | **Done.** Howler's pool capped at 10 (`e8101be`)      | Howler production, one deploy                                                 | Redeploy Howler's previous image     |
| 1a  | App PR into `development`                             | Social Contract **sandbox** only (CI deploys it; SMTP mail as before)         | Revert the merge on `development`    |
| 1b  | `ryn/security-fixes` into `development`               | Social Contract sandbox only                                                  | Revert the merge                     |
| 1c  | `development` into `master`                           | Nothing (production deploys only on dispatch)                                 | Revert the merge                     |
| 1d  | **Done.** Infra PR into `master` (#28)                | Nothing by itself; it becomes what the next `db-apply` applies                | Revert the merge                     |
| 2.1 | `make platform-apply`                                 | Every production app **if the plan holds anything else**; read it, `-target`  | Revert and re-apply                  |
| 2.2 | `make db-apply ENV=production`                        | Allocation Monkey and Howler (limit 30 to 24); creates `social_contract_prod` | `ALTER ROLE ... CONNECTION LIMIT 30` |
| 3   | App stack, first pass: certificates and SES identity  | Nothing (new resources only); sandbox proven unchanged first                  | `terraform destroy -target`          |
| 4   | "Before launch" records at Squarespace                | Nothing (no change to `www`, the apex or MX)                                  | Delete the records                   |
| 5   | App stack, full apply                                 | Shared ALB gains one rule (host `api.`) and one certificate; fleet to 72%     | `terraform destroy` of this stack    |
| 6   | First production deploy (dispatch)                    | Social Contract production only                                               | Dispatch an earlier `git_ref`        |
| 7   | Dress rehearsal through `/etc/hosts`                  | Nothing (your machine only)                                                   | Remove the two lines                 |
| 8   | Cutover at Squarespace                                | The client's Squarespace site (retired on purpose); their MX must not change  | Put the `www` CNAME back             |

---

## Phase 0. Lead-time items (start these first)

None of these touch anything live. Start them as soon as possible, because two
of them wait on somebody else.

- [ ] **0.1 Client sign-off, in writing.**
  - The Squarespace website on `social-contract.ai` and `www` is retired at
    cutover and replaced by the app. Anything on it worth keeping is already
    in the app, or moves to a subdomain such as `blog.` (Squarespace can keep
    hosting that).
  - `contact@social-contract.ai` is a real mailbox (or group) that receives
    mail. Contact enquiries and citizen feedback go there. A hard bounce from
    it puts it on SES's suppression list, after which enquiries are stored
    but never mailed.
  - The DNS records in phase 4 and phase 8 will be added to their domain, and
    must stay there (the list is in "Handover" at the end).

- [ ] **0.2 Request SES production access in af-south-1.** A new SES account
      can only send to verified addresses, 200 a day. In the AWS console
      (shared-services account, region **Africa (Cape Town)**): SES, Account
      dashboard, Request production access.
  - Mail type: **Transactional**.
  - Website URL: `https://www.social-contract.ai`.
  - Use case, in substance: account invitations, email verification and
    password resets for a governance data platform, plus forwarding of the
    site's contact form and citizen feedback to the client's own mailbox. Low
    volume (tens a day). Recipients are people who signed up or were invited
    by an administrator; no marketing and no purchased lists. Bounces and
    complaints are suppressed through the account and configuration-set
    suppression lists, and the API keeps a record of every message it fails to
    send.
  - AWS usually answers within a day. Check with:

    ```bash
    aws sesv2 get-account --region af-south-1 \
      --query '{production:ProductionAccessEnabled,quota:SendQuota}'
    ```

- [ ] **0.3 Register the production reCAPTCHA key.** At
      https://www.google.com/recaptcha/admin: type **Challenge (v2), "I'm not a
      robot" Checkbox**, domain `social-contract.ai` (this covers `www`). Add a
      second owner so the key is not tied to one person's Google account.
  - Put the **site key** in `infra/app/env/production.tfvars`
    (`recaptcha_site_key`) and commit it: it is public, the browser receives
    it. It has to reach `master` before phase 3, because plans refuse the
    placeholder on purpose and Terraform runs from `master` (1e). The
    easiest route is to add it to the app PR while that is still in review.
  - Keep the **secret key** for phase 5. It never goes in a file.

- [ ] **0.4 Merge the open security fixes.** `ryn/security-fixes` (origin
      check on the auth routes, keep-alive timeout above the ALB's, database
      timeouts, no-store on private responses) should be in `development` before
      this release goes to `master`. The keep-alive fix in particular prevents
      intermittent 502s behind the shared ALB.

- [x] **0.5 Make the two lowered database limits safe. Done 2026-11-09.**
      Allocation Monkey and Howler go from 30 to 24 connections each to make
      room. Allocation's pool was already 10. Howler's had no cap, so the
      role's limit was its pool size; Howler-Monkey-API `e8101be` caps it at
      10 open and 5 idle per task (`POSTGRES_MAX_OPEN_CONNS`,
      `POSTGRES_MAX_IDLE_CONNS`), and moved its sign-in and token-refresh writes
      onto their transaction, which under a capped pool could have deadlocked.
      It is in production; its startup log reads
      `Database connected successfully! Pool: 10 open, 5 idle at most`.

  This gated the infra merge (1d) rather than only phase 2.2, because once the
  registry change is on `master` it is the input to the next
  `make db-apply ENV=production` anybody runs, for any reason.

  If either app ever hits its limit after 2.2 ("too many connections for
  role" in its logs), the emergency lever is, as the master user,
  `ALTER ROLE internal_howler_prod_app CONNECTION LIMIT 30;` (or
  `internal_allocation_prod_app`). That is still inside the instance's real
  `max_connections` (225); it only breaks the registry's 80% rule, so find out
  why and put 24 back after.

---

## Phase 1. Code to master

What each change carries:

- **App**: `feat/production-client-domain` into `development`, commit
  `8434d84`. It is `feat/production-setup` with `development` merged in
  (a real merge, `development` is its second parent) plus the production
  changes: the SES mailer, the client-domain Terraform, the production build's
  API URL, the deploy workflow comments and this runbook.
- **Infra**: merged into `master` as #28 (`24af2ec`, a squash of
  `feat/social-contract-client-domain`). It moves production to
  `www.social-contract.ai` and `api.social-contract.ai`, lowers Allocation
  Monkey and Howler to 24, lists both names in
  `externally_validated_hostnames` and updates the vault notes.

- [ ] **1a. App PR into `development`**, as a merge commit. CI then deploys
      **sandbox**, running the shared deploy workflow for the first time and
      the database-backed test suites against these changes. That is safe:
      sandbox still sets `SMTP_HOST`, so the SES mailer is never chosen there,
      and CI applies no Terraform. Check sandbox afterwards: sign in, and send a
      contact enquiry, which proves the reworked mailer still sends through
      SendGrid.

- [ ] **1b. `ryn/security-fixes` into `development`.** It merges cleanly on top.
      Same sandbox check.

- [ ] **1c. `development` into `master`.** Nothing deploys: production is a
      manual dispatch (phase 6). The workflow refuses to run from anything but
      `master`, and fails at the role step until `AWS_DEPLOY_ROLE_ARN_PROD` is
      set in 6.1, so an early click does nothing.

- [x] **1d. Infra PR into `master`. Done (#28)**, after 0.5. Its registry
      guards pass: production connections exactly 180 of 180, the fleet 5504
      of 7600 MiB.

- [ ] **1e.** Run every Terraform step below from an up-to-date `master`
      checkout of each repository, so state always matches merged code.

---

## Phase 2. Shared tier (infra repo)

- [ ] **2.1 Platform.**

  ```bash
  cd terraform
  make platform-plan
  ```

  Read the whole plan before applying. Expected: new
  `/mnr/platform/apps/social-contract/production/*` parameters (hostnames
  `www.social-contract.ai` and `api.social-contract.ai`, priority 602, the
  database name and role, memory and CPU) and nothing for any other app. The
  lowered limits do not show here: the platform only checks the sum (180 of
  180 passes), and the databases stack in 2.2 applies them. If anything else
  is pending (an ECS AMI rotation rolls every production host), apply only
  this change with `-target` and leave the rest for a planned window.

  ```bash
  make platform-apply
  ```

  Note: `prod_db_apply_immediately` is still `true` in
  `platform/terraform.tfvars` (set for the August upgrade, marked temporary).
  Nothing in this release changes the instance, but any plan that does would
  restart the shared production database at apply time.

- [ ] **2.2 Databases.** Second terminal: `make tunnel ENV=production`, leave
      it running. Then:

  ```bash
  make db-plan ENV=production    # social_contract_prod, its role (15), its secret;
                                 # the two roles' limits 30 -> 24
  make db-apply ENV=production
  make db-clients ENV=production # confirm conn_limit: 24, 24, 15
  ```

- [ ] **2.3 Grafana.** The "Social Contract" organization exists from sandbox.
      `make grafana-plan`, and apply only if it plans something.

**Check:** `aws ssm get-parameter --name /mnr/platform/apps/social-contract/production/ui-hostname --query Parameter.Value --output text`
prints `www.social-contract.ai`.

---

## Phase 3. App stack, first pass: certificates and mail identity (app repo)

- [ ] **3.1 Sandbox is unchanged.** The module tag moved from v1.1.0 to v1.2.0.
      Prove sandbox plans no resource changes before touching production:

  ```bash
  cd infra
  make app-init ENV=sandbox
  terraform -chdir=app get -update      # fetch the v1.2.0 modules; leaves providers pinned
  make sandbox-noop-check               # must print "sandbox: no resource changes"
  ```

  If it lists changes, stop. Do not apply sandbox. Read `make app-plan
ENV=sandbox` and find out why first.

- [ ] **3.2 Production state is empty.**

  ```bash
  make app-init ENV=production
  terraform -chdir=app get -update
  terraform -chdir=app state list       # must print nothing
  ```

  Expected empty: production has never been applied (this repo's checkout has
  only been initialised against sandbox state, and the production registry
  entry was never merged). If it does list resources, production was applied
  on the interim `*.aws.mnrtesting.co.za` names. Stop, and do not run the
  phase 5 apply without reading its plan: it moves the CloudFront alias and
  the listener rule to the new names, so the interim ones stop answering at
  that apply, before the DNS cutover. That is acceptable only if nobody is
  using them.

- [ ] **3.3 Create the certificates and the SES identity, and print the
      records:**

  ```bash
  make app-apply-domain ENV=production
  ```

  This is a targeted apply of the two ACM certificates (us-east-1 for
  CloudFront, af-south-1 for the ALB), the SES identity, its MAIL FROM and its
  configuration set. Nothing else, and nothing that takes traffic. It ends by
  printing `dns_records_before_launch`.

---

## Phase 4. Records before launch (Squarespace)

These do not touch `www` or the apex, so they go in while the Squarespace site
is still live. `make dns-records ENV=production` prints them again at any time.

- [ ] **4.1 Add each record** in Squarespace's DNS settings for
      `social-contract.ai`, as a custom record. Use the `host` column (the name
      without the domain) for Squarespace's Host field. `make dns-records` prints
      the exact values; the MX record's priority goes in Squarespace's separate
      Priority field, not in the value.

  | Type  | Host                  | Value                                                 | Purpose                              |
  | ----- | --------------------- | ----------------------------------------------------- | ------------------------------------ |
  | CNAME | `_<token>`            | `_<token>.<id>.acm-validations.aws`                   | Certificate validation (usually one) |
  | CNAME | `<token1>._domainkey` | `<token1>.dkim.af-south-1.amazonses.com`              | SES DKIM (three of these)            |
  | MX    | `bounce`              | `feedback-smtp.af-south-1.amazonses.com`, priority 10 | SES bounce handling                  |
  | TXT   | `bounce`              | `v=spf1 include:amazonses.com ~all`                   | SPF for the bounce domain            |

  Do not touch the Google Workspace MX records or the
  `google-site-verification` TXT.

- [ ] **4.2 Recommended, the client's call: DMARC in reporting mode.**

  | Type | Host     | Value                                                     |
  | ---- | -------- | --------------------------------------------------------- |
  | TXT  | `_dmarc` | `v=DMARC1; p=none; rua=mailto:contact@social-contract.ai` |

  `p=none` changes no delivery. Also worth telling the client: the apex has no
  SPF record for Google Workspace today (`v=spf1 include:_spf.google.com ~all`
  is theirs to add).

- [ ] **4.3 Wait for issue and verification.** ACM usually issues within
      minutes of the record resolving; SES DKIM within an hour (up to 72).

  `make dns-records ENV=production` reports all of this live (certificates,
  DKIM, MAIL FROM and SES production access). By hand:

  ```bash
  dig +short CNAME <validation name> @8.8.8.8      # the record is public
  aws acm list-certificates --region us-east-1 \
    --query "CertificateSummaryList[?DomainName=='social-contract.ai'].Status"
  aws acm list-certificates --region af-south-1 \
    --query "CertificateSummaryList[?DomainName=='social-contract.ai'].Status"
  aws sesv2 get-email-identity --region af-south-1 --email-identity social-contract.ai \
    --query '{dkim:DkimAttributes.Status,mailFrom:MailFromAttributes.MailFromDomainStatus,sending:VerifiedForSendingStatus}'
  ```

**Check:** both certificates `ISSUED`; DKIM `SUCCESS`, MAIL FROM `SUCCESS`,
sending `true`; phase 0.2 answered with production access.

---

## Phase 5. App stack, full apply (app repo)

- [ ] **5.1 Make sure `latest` includes this release.** Terraform's own task
      definition starts from the `latest` image. Phase 1's merge to `development`
      pushed it through the sandbox pipeline. If that has not run, `make image`
      first.

- [ ] **5.2 Apply:**

  ```bash
  make app-plan  ENV=production
  make app-apply ENV=production
  ```

  Expect: the ECS service, task definition, target group, listener rule and
  listener certificate; the app secret; the log group and alarms; CloudFront,
  its bucket and OAC; the two `/mnr/platform/apps/...` UI parameters; the
  media bucket and its policies; the SES send policy on the task role; the
  certificate-expiry alarm. **Not expected:** any `aws_route53_record`, or a
  certificate inside either module. Both mean `custom_domain` did not take.

  The apply waits on the certificate validation resources, which return at
  once because phase 4 already issued both.

- [ ] **5.3 Secrets.**

  ```bash
  make set-secret ENV=production KEY=RECAPTCHA_SECRET_KEY VALUE=<secret key from 0.3>
  make secrets ENV=production          # nothing should still say REPLACE_ME
  make restart ENV=production          # ECS reads secrets at task start
  make admin-password ENV=production   # the bootstrap admin's password
  ```

  There is no `SMTP_PASSWORD` in production. SES signs with the task role.

- [ ] **5.4 Reference data.** With the tunnel from 2.2 open:

  ```bash
  make psql-command ENV=production     # prints the connection command
  # then append:  -v ON_ERROR_STOP=1 -1 -f apps/api/src/db/seed/live-reference.sql
  ```

  Safe to re-run. It loads geography, score bands, pillars, scopes, award
  categories and the three legal pages, and creates no accounts.

**Check:** `make status ENV=production` shows one running task, and
`make logs ENV=production` shows migrations applied, the bootstrap admin
created and the server listening, with no `Invalid environment configuration`.

---

## Phase 6. CI and the first production deploy

- [ ] **6.1 Repository variable** `AWS_DEPLOY_ROLE_ARN_PROD`: the
      `github_deploy_prod_role_arn` value from `make platform-output` in the infra
      repo's `terraform/`.
      The GitHub Environment `shared-services-production-deploy` is created by the
      first run if it does not exist.

- [ ] **6.2 Deploy.** Actions, **Deploy production**, Run workflow on `master`
      with `git_ref` blank. It runs the full check suite, deploys the API image and
      publishes the web build. `deploy-web.sh` refuses the build unless its API URL
      is `https://api.social-contract.ai/api` and it carries no `noindex`.

---

## Phase 7. Dress rehearsal (before any public DNS change)

The app is live on AWS but nothing points at it yet. Test it end to end by
pointing only your own machine at it.

- [ ] **7.1** Find the addresses and pin them locally:

  ```bash
  make dns-records ENV=production      # dns_records_cutover: the CloudFront and ALB names
  dig +short <dxxxx.cloudfront.net>    # pick one IPv4
  dig +short <alb dns name>            # pick one IPv4
  sudo sh -c 'printf "%s www.social-contract.ai\n%s api.social-contract.ai\n" <cf-ip> <alb-ip> >> /etc/hosts'
  ```

- [ ] **7.2** In a private browser window, against https://www.social-contract.ai:
  - The home page, explore and the legal pages load; certificates are valid.
  - `https://api.social-contract.ai/api/health` reports the database up.
  - Sign in as `admin_email` with the password from 5.3.
  - Invite yourself (an address outside `monkeyandriver.com` is a better test):
    the mail arrives from "Social Contract" `<no-reply@social-contract.ai>`,
    not in spam. In the message headers, `dkim=pass` and `spf=pass` for
    `social-contract.ai` / `bounce.social-contract.ai`.
  - Accept the invitation, sign out and back in, and reload a dashboard page
    (the refresh cookie travels between `www.` and `api.`).
  - The contact form shows the reCAPTCHA checkbox with no "testing purposes"
    banner, and the enquiry reaches `contact@social-contract.ai`.
  - Create a municipality with a workbook; its file appears under
    `private/imports/` in `mnr-shared-media-social-contract-production`.

- [ ] **7.3** Remove the two lines from `/etc/hosts`.

If the invitation fails, see "Troubleshooting".

---

## Phase 8. Cutover (Squarespace)

Do it at a quiet time, with the Squarespace website still paid for: it is the
rollback.

- [ ] **8.1 Record what is there now**, for the rollback:

  ```bash
  for n in social-contract.ai www.social-contract.ai; do dig +short A $n; dig +short CNAME $n; done > dns-before-cutover.txt
  dig +short MX social-contract.ai >> dns-before-cutover.txt
  ```

- [ ] **8.2 Point `www` and `api` at AWS.** In Squarespace's DNS settings:
  - `www`: replace Squarespace's CNAME (`ext-sq.squarespace.com`) with a CNAME
    to the CloudFront name from `dns_records_cutover`.
  - `api`: add a CNAME to the ALB name from `dns_records_cutover`.

  Squarespace usually groups the apex A records and the `www` CNAME as its
  website preset, and may require the domain to be disconnected from the
  Squarespace site before `www` can change. Disconnect the site from the
  domain if asked, but **do not** remove the Google Workspace (MX) records, and
  check them afterwards.

- [ ] **8.3 Forward the apex.** In Squarespace's domain settings, forward
      `social-contract.ai` to `https://www.social-contract.ai`, permanent (301).

- [ ] **8.4 Verify:**

  ```bash
  dig +short CNAME www.social-contract.ai @8.8.8.8   # the cloudfront.net name
  dig +short CNAME api.social-contract.ai @8.8.8.8   # the elb.amazonaws.com name
  dig +short MX social-contract.ai @8.8.8.8          # Google, unchanged
  curl -sI https://www.social-contract.ai | head -1  # 200
  curl -s  https://api.social-contract.ai/api/health # database up
  curl -sI https://social-contract.ai | grep -i '^location'      # https://www.social-contract.ai/
  curl -sI https://social-contract.ai/explore | grep -i '^location' # path kept, ideally
  ```

  **The apex must redirect over HTTPS with a valid certificate.** If
  `curl https://social-contract.ai` fails on the certificate, Squarespace's
  forwarding does not do HTTPS. The site still works on `www`; the fix is
  moving DNS hosting (not the registration) to Cloudflare's free plan, whose
  flattening points the apex wherever we need. Plan it as a follow-up rather
  than rolling back.

- [ ] **8.5** Repeat phase 7.2's sign-in, invitation and contact form checks on
      the real DNS, from a network that has not cached the old records (a phone on
      mobile data).

### Rolling the cutover back

Put the `www` CNAME back to `ext-sq.squarespace.com` (reconnect the Squarespace
site if it was disconnected), remove the apex forwarding, and leave `api`
where it is. Visitors return to the Squarespace site as their caches expire.
Nothing in AWS has to change.

---

## Phase 9. After launch

- [ ] **9.1** Invite the client's administrators from the user directory
      (role admin). `admin_email` stays as Monkey & River's break-glass account;
      changing it in tfvars would create a second admin, not rename the first.
- [ ] **9.2** Google Search Console (the client already has the domain
      verified): add the `https://www.social-contract.ai` property. `robots.txt`
      already names the sitemap at `https://api.social-contract.ai/api/sitemap.xml`.
- [ ] **9.3** Keep the Squarespace website subscription for two weeks, then
      the client cancels the **website plan only**. The domain registration stays,
      on auto-renew (it expires 2027-10-20). If it lapses, the site, the API and
      their mail all stop together.
- [ ] **9.4** Watch for a week: the API alarms in the shared alerts channel,
      `make logs ENV=production` for `Mail failed to send`, and SES's bounce and
      complaint rates (SES console, Reputation metrics).
- [ ] **9.5** Send the client the handover below.

---

## Handover: the records the client keeps for us

Print the exact values with `make dns-records ENV=production` and send them
with this table.

| Record                    | Why                                         | If it is removed                                                                      |
| ------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------- |
| `_<token>` CNAME          | Certificate validation                      | Certificates stop renewing; the site breaks within months (we are alerted at 45 days) |
| three `_domainkey` CNAMEs | SES DKIM signing                            | Mail from the site goes to spam or is rejected                                        |
| `bounce` MX and TXT       | Bounce handling and SPF for the site's mail | Mail lands in spam                                                                    |
| `www` CNAME               | The website                                 | The site is down                                                                      |
| `api` CNAME               | The API                                     | The site loads but nothing works                                                      |
| apex forwarding           | `social-contract.ai` to `www`               | The bare domain stops working                                                         |

Rules: do not edit or delete these records. If a CAA record is ever added, it
must allow `amazon.com`. Tell us before changing DMARC beyond `p=none`. Any
other record (a blog, a mailing tool, a help desk) is theirs to add freely.

Another name hosted by us later is one CNAME at Squarespace: the certificates
are wildcards. On our side it is a registry entry and an
`externally_validated_hostnames` line in the infra repo.

---

## Troubleshooting

| Symptom                                                                                                     | Likely cause and fix                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recaptcha_site_key` validation error on any plan                                                           | The placeholder is still in `production.tfvars`. Phase 0.3.                                                                                                                            |
| Phase 5 apply: "Invalid count argument" in a module                                                         | The full apply ran before phase 3.3. Run `make app-apply-domain ENV=production` first.                                                                                                 |
| Phase 5 apply waits on `aws_acm_certificate_validation`                                                     | The validation record is missing or wrong at Squarespace. `dig` it; the apply gives up after two hours.                                                                                |
| Mail: `MessageRejected: Email address is not verified`, or `AccessDenied` naming a **recipient's** identity | SES is still in its sandbox for af-south-1, where it also authorises every recipient. Phase 0.2; do not loosen the policy to work around it.                                           |
| Mail: `AccessDenied ... ses:SendEmail`                                                                      | The task role's `ses:FromAddress` condition did not match. Check `MAIL_FROM_ADDRESS` equals `mail_from_address` in tfvars; the policy is `aws_iam_role_policy.api_ses` in `domain.tf`. |
| Mail sent but in spam                                                                                       | DKIM or MAIL FROM not verified (phase 4.3), or the DKIM CNAMEs were entered with the domain twice (`..._domainkey.social-contract.ai.social-contract.ai`).                             |
| Enquiries stored but never arrive                                                                           | `contact@social-contract.ai` bounced and is suppressed. SES console, Suppression list; fix the mailbox, then remove it there.                                                          |
| Signed-in visitors are signed out on every reload                                                           | The web build is not talking to `api.social-contract.ai`, or CORS does not list `https://www.social-contract.ai`. Both come from the registry; check phase 2.1's parameters.           |
| API task restarting, `Invalid environment configuration`                                                    | `make logs ENV=production` names the variable. `SES_REGION and SMTP_HOST` means an SMTP setting crept into production.                                                                 |

Rolling back a deploy is the usual one: dispatch **Deploy production** with
`git_ref` set to an earlier commit on `master`.
