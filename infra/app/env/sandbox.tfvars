# Social Contract - SANDBOX
#
#   make app-init  ENV=sandbox
#   make app-apply ENV=sandbox
#
# Targets the shared SANDBOX Postgres instance and the shared SANDBOX ECS cluster,
# both separate from production (ADR-005, Standard section 5.1). The environment
# value below is the only thing that selects them; there is no hostname, cluster
# name or database name here that could be edited to point this at production.
#
# NOT HERE, DELIBERATELY:
#
#   hostnames, listener priority, database name   claimed in the shared-tier
#                                                 registry (apps.tfvars) and read
#                                                 from SSM by the modules
#   memory / cpu / task count                     the same registry; variables.tf
#                                                 only cross-checks them
#   CORS_ORIGINS and WEB_APP_URL                  derived in main.tf from the
#                                                 registry's UI hostname

environment = "sandbox"

# Sandbox logs are for debugging what somebody just did.
log_retention_days = 7

# Under the sandbox role's connection_limit of 20, with room for the nightly dump
# and an open tunnel.
db_pool_max = 10

# -----------------------------------------------------------------------------
# The first admin, created on boot. The password is generated into Secrets
# Manager: `make admin-password ENV=sandbox`. Changing this address later creates
# a second admin rather than renaming the first.
# -----------------------------------------------------------------------------
admin_email = "rynhardt@monkeyandriver.com"

# -----------------------------------------------------------------------------
# Mail. SendGrid, through one sender shared by every sandbox app on the estate,
# so no app needs an alias or a mailbox of its own. The display name is what
# tells a recipient which app wrote to them.
#
# sandbox-noreply@ rather than sandbox@: the address says both that it is not
# production and that nobody reads replies, and it leaves sandbox@ free for a
# real group later. SendGrid accepts it without a mailbox as long as
# monkeyandriver.com is domain-authenticated there.
#
# SMTP_HOST and SMTP_USER ("apikey") are the defaults in variables.tf. The API
# key is the SMTP_PASSWORD secret: make set-secret ENV=sandbox KEY=SMTP_PASSWORD
# VALUE=<the shared sandbox SendGrid key, Mail Send permission only>.
# -----------------------------------------------------------------------------
mail_from_address = "sandbox-noreply@monkeyandriver.com"
mail_from_name    = "Social Contract (Sandbox)"

# Out of search engines. The web app's matching tag is baked into the sandbox
# build (apps/web/src/index.sandbox.html); this covers the API.
robots_noindex = true

# Feedback stays in the database and is not mailed anywhere from sandbox, so QA
# can submit as much as it likes without filling a real inbox. Each submission
# logs a warning that says so.
citizen_feedback_email = ""

# Contact enquiries ARE mailed, unlike feedback, so a QA run of the /contact form
# can be followed through to the inbox. A person rather than a client address,
# so a test enquiry never reaches anybody who would act on it.
contact_enquiry_email = "rynhardt@monkeyandriver.com"

# -----------------------------------------------------------------------------
# reCAPTCHA v2. GOOGLE'S PUBLISHED TEST KEY, for now: the widget renders with a
# red "for testing purposes only" banner and every token passes, so the two
# forms are not actually protected. Swap in a key registered for
# social-contract.sbx.aws.mnrtesting.co.za before the client's review.
#
# The secret half lives in the app secret, not here. For the test pair it is
# RECAPTCHA_SECRET_KEY in .env.example:
#   make set-secret ENV=sandbox KEY=RECAPTCHA_SECRET_KEY VALUE=<secret key>
# -----------------------------------------------------------------------------
recaptcha_site_key = "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI"

# NO DASHBOARD IN SANDBOX. The account's three free CloudWatch dashboards are
# taken; see the variable.
enable_dashboard = false
