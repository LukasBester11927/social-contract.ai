# Social Contract - PRODUCTION
#
#   make app-init  ENV=production
#   make app-apply ENV=production
#
# Targets the shared PRODUCTION Postgres instance and the shared PRODUCTION ECS
# cluster (ADR-005, Standard section 5.1). The environment value below is the
# only thing that selects them.
#
# NOT HERE, DELIBERATELY:
#
#   hostnames, listener priority, database name   claimed in the shared-tier
#                                                 registry (apps.tfvars):
#                                                 www.social-contract.ai,
#                                                 api.social-contract.ai,
#                                                 priority 602,
#                                                 social_contract_prod
#   memory / cpu / task count                     the same registry; variables.tf
#                                                 only cross-checks them
#   CORS_ORIGINS and WEB_APP_URL                  derived in main.tf from the
#                                                 registry's UI hostname

environment = "production"

# Production logs are for working out what happened last week, not just now.
log_retention_days = 30

# The registry grants this role 15 connections on the production instance,
# which is the last 15 of its budget, after allocation-monkey and howler went
# to 24 each to make room (see the infra repo's apps.tfvars). A
# deploy runs the old and the new task side by side for a minute, so two pools
# of 6 plus the migrator is 13, leaving the nightly dump and a tunnel their room.
db_pool_max = 6

# -----------------------------------------------------------------------------
# The client's own domain. DNS stays at Squarespace, where the client edits it;
# domain.tf requests the certificates and SES identity, and lists every record
# the client has to add (`make dns-records ENV=production`). The registry's
# hostnames, www. and api., must be under it. infra/PRODUCTION-RUNBOOK.md has
# the order.
# -----------------------------------------------------------------------------
custom_domain = "social-contract.ai"

# The first admin, created on boot. The password is generated into Secrets
# Manager: `make admin-password ENV=production`.
#
# A Monkey & River person, kept as the break-glass admin. The client's own
# admins are invited from the user directory once the site is up. CHANGING
# THIS LATER CREATES A SECOND ADMIN rather than renaming the first, so it is
# not how the client gets in.
admin_email = "rynhardt@monkeyandriver.com"

# -----------------------------------------------------------------------------
# Mail. Amazon SES in af-south-1, over its API with the task role, as
# no-reply@ on the client's main domain. No SMTP and no SMTP_PASSWORD: SES has
# no SMTP endpoint in Cape Town, and the API needs no credential of its own.
# The task role may send only as this address (domain.tf), so changing it is an
# apply as well as a deploy.
#
# The account has to be out of the SES sandbox in af-south-1 before this sends
# to anybody unverified; the runbook makes the request an early step.
# -----------------------------------------------------------------------------
mail_transport    = "ses"
mail_from_address = "no-reply@social-contract.ai"
mail_from_name    = "Social Contract"

# Indexable. The web build's half is checked by infra/scripts/deploy-web.sh,
# which refuses a production bundle that carries a noindex tag.
robots_noindex = false

# Both forms land in the client's contact mailbox, the address the privacy
# policy publishes, with Reply-To set to whoever wrote, so a reply goes straight
# back to them. Unlike sandbox, feedback is mailed too: in production it is
# real. The rows are written first either way; a failed send is logged and the
# visitor still gets their 201.
#
# CONFIRM THE MAILBOX RECEIVES MAIL BEFORE GO-LIVE. A hard bounce from it puts
# it on SES's suppression list, and every later enquiry is then silently not
# sent (the row is kept, emailed_at stays null).
citizen_feedback_email = "contact@social-contract.ai"
contact_enquiry_email  = "contact@social-contract.ai"

# -----------------------------------------------------------------------------
# reCAPTCHA v2 ("I'm not a robot" checkbox), registered at
# https://www.google.com/recaptcha/admin for the domain social-contract.ai,
# which covers www. Paste the SITE key here. The secret half goes in the app
# secret, never here:
#   make set-secret ENV=production KEY=RECAPTCHA_SECRET_KEY VALUE=<secret key>
#
# THE PLACEHOLDER BELOW FAILS VALIDATION ON PURPOSE (variables.tf), so
# production cannot be planned with Google's test key, which passes every
# token and leaves the three forms protected by their rate limits alone.
# -----------------------------------------------------------------------------
recaptcha_site_key = "6LeVcAwuAAAAAE5Y_4fBAHBnI2DiZdO65RI4u6Tk"

# NO DASHBOARD. It would be the account's fourth CloudWatch dashboard at USD
# 3.00/month, and every metric is in Grafana's "Social Contract" organization
# and the console anyway. The module's alarms are unaffected.
enable_dashboard = false
