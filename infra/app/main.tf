# =============================================================================
# Social Contract on the shared tier.
#
# Placement, per Standard section 12:
#   - The API is always-on and low-traffic  -> container on the shared app host,
#     behind the shared ALB.
#   - The web app is a built Angular SPA    -> S3 + CloudFront.
#   - The database is low-volume            -> a database on the shared Postgres
#     instance for this environment, not its own instance.
#   - Uploads (publication PDFs, covers)    -> one private S3 bucket owned by
#     this stack, reached through the API task role.
#
# Two module calls plus the media bucket. Everything shared, and everything that
# must be coordinated with other apps, lives in MnR-Server-Infrastructure.
# =============================================================================

# -----------------------------------------------------------------------------
# Module versions.
#
# Terraform requires a module `source` to be a literal, so the ref is written into
# both strings and bumping it is a reviewed file edit. Both move together: two
# modules from one repository at one tag. Read modules/RELEASES.md in the infra
# repo for the tag you are moving to, then:
#
#   terraform -chdir=app init -upgrade -reconfigure -backend-config=backend.<env>.hcl
#   make app-plan ENV=<env>      # this is the module diff
#
# `init -upgrade` is not optional: init caches modules under .terraform/modules
# and does not notice a changed ref without it.
#
#   terraform-v1.2.0  adds certificate_arn and manage_dns to both modules, which
#                     is what serving production on the client's own domain
#                     takes (domain.tf). Every new input defaults to the prior
#                     behaviour, so sandbox, which sets none of them, plans no
#                     changes on the bump; check that before applying it. The
#                     release Azi's production cut over on. It keeps v1.1.0's
#                     scheduled scale-to-zero, which the sandbox host schedule
#                     needs.
# -----------------------------------------------------------------------------

locals {
  # The mandatory tag set. The modules layer Name and Component on top, and set
  # Application themselves; it is here as well for the resources this stack
  # declares directly (the media bucket and the two parameters).
  tags = {
    Project     = var.project
    Application = var.application
    Client      = var.client
    Owner       = var.owner
    CostCenter  = var.cost_center
  }

  # The web app's origin. Derived from the hostname the registry allocated, so the
  # emailed links and the CORS allow-list cannot drift from where the SPA is
  # actually served.
  ui_origin = "https://${module.ui.hostname}"

  # Mail settings for whichever transport this environment uses; env.ts refuses
  # both at once. Sandbox's map is exactly what it was before SES existed, so
  # its task definition does not move.
  mail_environment = var.mail_transport == "ses" ? tomap({
    SES_REGION            = var.region
    SES_CONFIGURATION_SET = one(aws_sesv2_configuration_set.mail[*].configuration_set_name)
    }) : tomap({
    SMTP_HOST   = var.smtp_host
    SMTP_PORT   = tostring(var.smtp_port)
    SMTP_SECURE = tostring(var.smtp_secure)
    SMTP_USER   = var.smtp_user
  })

  # SMTP_PASSWORD only where SMTP is the transport. SES needs no secret at all:
  # the SDK signs with the task role. Kept first so sandbox's list is
  # unchanged, order included.
  secret_keys = concat(
    var.mail_transport == "smtp" ? ["SMTP_PASSWORD"] : [],
    ["RECAPTCHA_SECRET_KEY"],
  )

  # Named like modules/static-site's mnr-shared-ui-<app>-<env>, but under
  # `media` rather than `ui`. The difference is load bearing: the platform's
  # deploy roles may write to mnr-shared-ui-*-<env> (platform iam.tf,
  # StaticSiteDeploy*), so a name in that pattern would hand every app repo's
  # pipeline write access to this app's uploaded documents.
  media_bucket_name = "mnr-shared-media-${var.application}-${var.environment}"
}

# -----------------------------------------------------------------------------
# API
# -----------------------------------------------------------------------------

module "api" {
  # Pinned. Move module.ui to the same tag in the same edit.
  source = "git::https://github.com/Monkey-River/MnR-Server-Infrastructure.git//terraform/modules/shared-tier-service?ref=terraform-v1.2.0"

  application         = var.application
  environment         = var.environment
  service             = "api"
  component           = "api"
  short_name          = var.short_name
  region              = var.region
  ecr_repository_name = "social-contract-api"

  image_tag = var.image_tag

  # env.ts reads API_PORT, not PORT. The bare name is avoided on purpose: Nx loads
  # the root .env into every task and a PORT would move the Angular dev server.
  container_port = 3000
  port_env_var   = "API_PORT"

  # The liveness route, not /api/health. That one pings the database and answers
  # 503 when it cannot, which is right for a person reading it and wrong for the
  # ALB: a database blip would pull the only task out of service and turn a
  # recoverable error into an outage. See apps/api/src/routes/health.route.ts.
  health_check_path = "/api/health/live"

  # The entrypoint applies pending migrations before the server listens, so the
  # first boot after a schema change is slower than an ordinary one.
  health_check_grace_period_seconds = 60

  # A Node image, the one case the module's `node -e` probe works in. It decides
  # whether ECS REPLACES the task, which is what recovers a process that is alive
  # with a wedged event loop.
  enable_container_health_check = true

  task_cpu    = var.task_cpu
  task_memory = var.task_memory

  log_retention_days = var.log_retention_days
  enable_dashboard   = var.enable_dashboard

  # On the client's domain, the wildcard certificate domain.tf requests, and no
  # record in the shared zone: the client points api. at the ALB from
  # Squarespace. Null and true elsewhere, which is the module's own default.
  certificate_arn = local.api_certificate_arn
  manage_dns      = var.custom_domain == null

  environment_variables = merge(local.mail_environment, {
    NODE_ENV    = "production"
    LOG_LEVEL   = var.log_level
    APP_VERSION = var.app_version

    API_HOST   = "0.0.0.0"
    API_PREFIX = "/api"

    # One hop: the shared ALB. Every value this enables is read out of
    # X-Forwarded-For, which the client writes, so one more than the traffic
    # really crosses lets a caller choose the IP the rate limiter counts and the
    # audit log records.
    TRUST_PROXY = "1"

    # Keeps a non-production API out of search results. See the variable.
    ROBOTS_NOINDEX = tostring(var.robots_noindex)

    # The SPA is on its own hostname, so every API call is cross-origin and
    # credentialed. Same site, though (both under mnrtesting.co.za), which is
    # what lets the sameSite=lax refresh cookie travel at all.
    CORS_ORIGINS = local.ui_origin
    WEB_APP_URL  = local.ui_origin

    # The shared instances enforce TLS (rds.force_ssl). Verification stays on:
    # the image trusts the RDS CA bundle through NODE_EXTRA_CA_CERTS, see
    # apps/api/Dockerfile.
    DATABASE_SSL      = "true"
    DATABASE_POOL_MAX = tostring(var.db_pool_max)

    # Applied by the entrypoint on every boot. Safe while the registry holds this
    # service to one task; with two, they would race each other to migrate.
    RUN_MIGRATIONS = "true"

    ADMIN_EMAIL = var.admin_email

    # The transport's own settings are local.mail_environment, merged in
    # above: SES_REGION in production, SendGrid's SMTP relay in sandbox.
    MAIL_FROM_ADDRESS      = var.mail_from_address
    MAIL_FROM_NAME         = var.mail_from_name
    CITIZEN_FEEDBACK_EMAIL = var.citizen_feedback_email
    CONTACT_ENQUIRY_EMAIL  = var.contact_enquiry_email

    # Public: the browser renders the widget with it, by way of GET /config. The
    # secret half is RECAPTCHA_SECRET_KEY in secret_keys below.
    RECAPTCHA_SITE_KEY = var.recaptcha_site_key

    # No S3_ENDPOINT and no static keys: the SDK resolves the regional endpoint
    # and picks up the task role from the container credentials provider.
    #
    # No S3_PUBLIC_BASE_URL either, so objects under public/ are served through
    # signed URLs like everything else. That costs durable og:image URLs and
    # saves a second CloudFront distribution. Production goes without one too
    # for now: the report library is a placeholder, so nothing public is filed
    # yet. Add a distribution in front of public/ when publications go live.
    S3_BUCKET         = aws_s3_bucket.media.id
    S3_REGION         = var.region
    S3_SIGNED_URL_TTL = tostring(var.s3_signed_url_ttl)
  })

  # Key name IS the container environment variable name. Populated out of band
  # with `make set-secret`: SMTP_PASSWORD with the estate's shared sandbox
  # SendGrid key (sandbox only; see local.secret_keys), RECAPTCHA_SECRET_KEY
  # with the secret half of the key registered for this environment's UI
  # hostname.
  #
  # Only a fresh stack seeds these, with REPLACE_ME. The module ignores later
  # changes to the secret's value so that an apply cannot overwrite a real
  # token, which means a key added to this list later is NOT seeded. Set it
  # first, then add it here and apply. The other way round, the task definition
  # names a key the secret does not hold, and the next deploy fails at task
  # start and is rolled back, looking like a broken image.
  secret_keys = local.secret_keys

  # Generated rather than left as placeholders: a weak signing key or a guessable
  # admin password is a vulnerability, not a broken integration. 64 base62
  # characters each, which clears env.ts's 32-character floor for the JWT keys
  # and sits inside its 12 to 128 range for the password, and the two JWT keys
  # are drawn separately so they always differ as env.ts insists.
  generated_secret_keys = [
    "JWT_ACCESS_SECRET",
    "JWT_REFRESH_SECRET",
    "ADMIN_PASSWORD",
  ]

  # env.ts wants one DATABASE_URL, and the module hands over the parts: the host
  # and name from the registry, the password from the databases/ stack's secret.
  # apps/api/docker-entrypoint.sh assembles them, URL-encoding the password,
  # before either the migration or the server reads the variable.
  database_env_map = {
    DATABASE_HOST = "address"
    DATABASE_PORT = "port"
    DATABASE_NAME = "name"
    DATABASE_USER = "role"
  }

  database_secret_env_map = {
    DATABASE_PASSWORD = "password"
  }

  # User accounts, email addresses, citizen feedback with the author's
  # neighbourhood and occupation.
  tags = merge(local.tags, { DataClass = "pii" })
}

# -----------------------------------------------------------------------------
# Web app
# -----------------------------------------------------------------------------

module "ui" {
  # Pinned to the same tag as module.api. Keep them equal.
  source    = "git::https://github.com/Monkey-River/MnR-Server-Infrastructure.git//terraform/modules/static-site?ref=terraform-v1.2.0"
  providers = { aws = aws, aws.us_east_1 = aws.us_east_1 }

  application = var.application
  environment = var.environment

  # Client-side routing: /dashboard/CPT is not an object in the bucket, so 403
  # and 404 have to come back as index.html or a hard refresh breaks.
  is_spa      = true
  price_class = var.cloudfront_price_class

  # As for the API above: the wildcard certificate in us-east-1 on the client's
  # domain, where the client points www. at the distribution from Squarespace.
  certificate_arn = local.ui_certificate_arn
  manage_dns      = var.custom_domain == null

  tags = local.tags
}

# -----------------------------------------------------------------------------
# Publishing the UI deploy targets for the pipeline.
#
# The workflow cannot read this stack's state, and of the two things it needs the
# distribution id is neither derivable nor discoverable: the deploy roles hold
# cloudfront:CreateInvalidation without ListDistributions or GetDistribution. So
# both are published where the roles can read them, /mnr/platform/* (platform
# iam.tf, ReadPlatformParameters), exactly as Allocation Monkey and Howler do.
#
# This stack and not the platform stack, because the bucket and the distribution
# only exist once this stack has applied. If the platform stack ever claims these
# names, delete these two resources rather than letting the stacks fight.
# -----------------------------------------------------------------------------

resource "aws_ssm_parameter" "ui_bucket" {
  name        = "/mnr/platform/apps/${var.application}/${var.environment}/ui-bucket"
  description = "S3 bucket the web pipeline syncs the Angular build into. Published by the app stack."
  type        = "String"
  value       = module.ui.bucket

  tags = merge(local.tags, {
    Name      = "/mnr/platform/apps/${var.application}/${var.environment}/ui-bucket"
    Component = "frontend"
  })
}

resource "aws_ssm_parameter" "ui_distribution_id" {
  name        = "/mnr/platform/apps/${var.application}/${var.environment}/ui-distribution-id"
  description = "CloudFront distribution the web pipeline invalidates. Published here because the deploy roles cannot list distributions."
  type        = "String"
  value       = module.ui.distribution_id

  tags = merge(local.tags, {
    Name      = "/mnr/platform/apps/${var.application}/${var.environment}/ui-distribution-id"
    Component = "frontend"
  })
}

# -----------------------------------------------------------------------------
# Media bucket: publication PDFs, cover art and anything else the API stores
# through src/storage/object-store.ts.
#
# PRIVATE, ALL OF IT. The app files objects under public/ and private/ and
# expects a bucket policy to serve public/ unsigned through S3_PUBLIC_BASE_URL.
# That URL is not set here (see the API's environment above), so the API signs a
# URL for every read and nothing in this bucket is ever reachable without one.
#
# It is also where the backups of uploaded municipal data live: every
# spreadsheet an import was read from is filed under private/imports/ and
# named by dataset_import.source_asset_id. Those are protected three ways:
# versioning below, so an overwrite or a delete leaves the old bytes
# recoverable; a deny on the task role, so the API cannot delete one at all;
# and the API itself, which refuses to delete an asset an import points at.
# -----------------------------------------------------------------------------

resource "aws_s3_bucket" "media" {
  bucket = local.media_bucket_name

  tags = merge(local.tags, {
    Name      = local.media_bucket_name
    Component = "storage"
    DataClass = "confidential"
  })
}

resource "aws_s3_bucket_ownership_controls" "media" {
  bucket = aws_s3_bucket.media.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "media" {
  bucket = aws_s3_bucket.media.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Versioning for the whole bucket rather than a second backup bucket. The keys
# are uuids and the app never writes over one, so the only thing a version
# ever preserves is something deleted, and that is exactly what a backup is
# for. Noncurrent versions are kept indefinitely on purpose: an import backup
# has to outlive the readings it explains, and S3 lifecycle filters cannot
# exclude a prefix, so an expiry rule for the rest of the bucket would reach
# private/imports/ too.
resource "aws_s3_bucket_versioning" "media" {
  bucket = aws_s3_bucket.media.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "media" {
  bucket = aws_s3_bucket.media.id

  # SSE-S3 rather than the platform KMS key. KMS would add a request charge to
  # every signed download and a key-policy grant to the task role, and buys an
  # audit trail of decrypts nobody reads. That reasoning holds in production
  # too: the access that matters is the task role's, and it is in IAM below.
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "media" {
  bucket = aws_s3_bucket.media.id

  # The SDK uploads a large PDF in parts. A part upload the task never completed
  # (a deploy mid-request, an OOM) is billed as storage and invisible in a
  # listing, so it is cleared after a week.
  rule {
    id     = "abort-incomplete-multipart"
    status = "Enabled"

    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

data "aws_iam_policy_document" "media_bucket" {
  statement {
    sid     = "DenyInsecureTransport"
    effect  = "Deny"
    actions = ["s3:*"]
    resources = [
      aws_s3_bucket.media.arn,
      "${aws_s3_bucket.media.arn}/*",
    ]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "media" {
  bucket = aws_s3_bucket.media.id
  policy = data.aws_iam_policy_document.media_bucket.json

  # The public access block has to be in place first, or S3 can reject the
  # policy while it evaluates whether the bucket is public.
  depends_on = [aws_s3_bucket_public_access_block.media]
}

# The API's only AWS permission. Put, get and delete are the three calls
# object-store.ts makes, and a signed URL is a GetObject made later on the task
# role's behalf, so it needs nothing more. ListBucket is there for its side
# effect: without it, a GetObject on a missing key answers 403 instead of 404,
# and the app's "file not found" reads as "access denied" in the logs.
data "aws_iam_policy_document" "api_media" {
  statement {
    sid = "MediaObjects"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
      "s3:DeleteObject",
    ]
    resources = ["${aws_s3_bucket.media.arn}/*"]
  }

  statement {
    sid       = "MediaList"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.media.arn]
  }

  # The backups of uploaded municipal data are written once and never removed
  # by the app. An explicit deny wins over the allow above, so a bug or a
  # compromised task can add a file here but not take one away. The one call
  # this costs is storeAsset's clean-up after a failed row insert, which logs
  # the orphan instead; an orphaned backup is the right way for that to fail.
  #
  # The key has no prefix in front of private/ because S3_KEY_PREFIX is not
  # set for this stack. Setting it means changing this path too.
  statement {
    sid    = "ProtectImportBackups"
    effect = "Deny"
    actions = [
      "s3:DeleteObject",
      "s3:DeleteObjectVersion",
    ]
    resources = ["${aws_s3_bucket.media.arn}/private/imports/*"]
  }
}

resource "aws_iam_role_policy" "api_media" {
  name   = "media-bucket"
  role   = module.api.task_role_name
  policy = data.aws_iam_policy_document.api_media.json
}
