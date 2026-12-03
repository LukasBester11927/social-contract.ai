# =============================================================================
# Social Contract (API + web), one environment per state file.
#
# What is NOT here, deliberately: hostnames, the ALB listener priority, the
# database name and the container's size. Those are claimed in the shared-tier
# registry (MnR-Server-Infrastructure: terraform/accounts/shared-services/
# apps.tfvars) and read from SSM by the modules, so a collision with another app
# is structurally impossible rather than something a comment asks you to avoid.
#
# What IS here: how this application is configured.
# =============================================================================

variable "region" {
  description = "AWS region. Fixed at af-south-1 by Standard section 3."
  type        = string
  default     = "af-south-1"
}

variable "environment" {
  description = <<-EOT
    Which registry environment this stack is. Selects the shared database
    instance, the ECS cluster and the hostnames, and is the value of the
    mandatory Environment tag.
  EOT
  type        = string

  validation {
    condition     = contains(["production", "sandbox"], var.environment)
    error_message = "environment must be production or sandbox (Standard section 11.1 allowed values)."
  }
}

# -----------------------------------------------------------------------------
# Mandatory tags (Standard section 11.1). Must agree with the registry entry.
# -----------------------------------------------------------------------------

variable "project" {
  description = "Project tag, from the project register."
  type        = string
  default     = "Social Contract"
}

variable "application" {
  description = "Registry key. Must match the entry in the shared-tier apps.tfvars."
  type        = string
  default     = "social-contract"
}

variable "short_name" {
  description = "Abbreviated name for resources AWS length-limits (target group names cap at 32 characters)."
  type        = string
  default     = "sc-api"
}

variable "client" {
  description = "Client tag. Same value as `client` in the registry entry, which is also what names the Grafana organization."
  type        = string
  default     = "Social Contract"
}

variable "owner" {
  description = "Owner tag."
  type        = string
  default     = "Rynhardt Cloete"
}

variable "cost_center" {
  description = "CostCenter tag. Client work, so Delivery."
  type        = string
  default     = "Delivery"

  validation {
    condition     = contains(["Delivery", "Internal", "Shared-Infra"], var.cost_center)
    error_message = "cost_center must be Delivery, Internal or Shared-Infra (Standard section 11.1)."
  }
}

# -----------------------------------------------------------------------------
# Container
# -----------------------------------------------------------------------------

variable "image_tag" {
  description = <<-EOT
    Image tag for the task definition Terraform creates.

    Terraform does not own the running revision after the first deploy: the
    service ignores task_definition changes so CI can register one per commit. To
    roll back deliberately, run infra/scripts/deploy.sh with the older SHA.
  EOT
  type        = string
  default     = "latest"
}

# -----------------------------------------------------------------------------
# Sizing is NOT set here, it is CROSS-CHECKED here.
#
# modules/shared-tier-service sizes the container from the registry allocation
# the platform stack published (/mnr/platform/apps/social-contract/<env>/
# {memory-mb,cpu-units,task-count}), because the platform's capacity guard summed
# those numbers to decide the host fleet had room. The values below must match
# the registry or the plan fails; they cannot override it.
#
# To resize, change memory_mb / cpu_units in the infra repo's apps.tfvars first.
# -----------------------------------------------------------------------------

variable "task_cpu" {
  description = "Cross-check against the registry's cpu_units. A floor, not a ceiling: the container may burst into idle host CPU."
  type        = number
  default     = 256
}

variable "task_memory" {
  description = <<-EOT
    Cross-check against the registry's memory_mb. A HARD limit in MiB: the
    container is OOM-killed above it. The SCI workbook import holds a whole .xlsx
    in memory through exceljs, which is the peak this is sized for.
  EOT
  type        = number
  default     = 512
}

variable "log_retention_days" {
  description = "CloudWatch retention for API logs. Ingest is the cost; retention is the smaller part."
  type        = number
  default     = 30
}

variable "enable_dashboard" {
  description = <<-EOT
    Create this environment's CloudWatch dashboard.

    FALSE BY DEFAULT, the opposite of the module's default. CloudWatch gives an
    ACCOUNT three dashboards free and then charges USD 3.00/month each, and all
    three are already spoken for (the tier capacity view and two production
    apps). Every metric stays queryable in the console and in Grafana, and the
    module's alarms are unaffected: only the saved arrangement is missing.
  EOT
  type        = bool
  default     = false
}

# -----------------------------------------------------------------------------
# Application configuration. These map onto apps/api/src/config/env.ts.
#
# Non-secret values are plain task-definition environment variables, so a change
# shows up in a Terraform diff. Secrets are injected by ECS from Secrets Manager
# at task start and never appear in the task definition, state or a tfvars file.
# -----------------------------------------------------------------------------

variable "app_version" {
  description = "APP_VERSION, served by GET /api/health."
  type        = string
  default     = "0.0.0"
}

variable "log_level" {
  description = "LOG_LEVEL. `debug` multiplies the log volume, and CloudWatch bills on ingest."
  type        = string
  default     = "info"

  validation {
    condition     = contains(["fatal", "error", "warn", "info", "debug", "trace", "silent"], var.log_level)
    error_message = "log_level must be one of the pino levels env.ts accepts."
  }
}

variable "db_pool_max" {
  description = <<-EOT
    DATABASE_POOL_MAX, the pg pool's maximum connections.

    MUST STAY BELOW the connection_limit the registry grants this environment's
    database role (20 in sandbox, 15 in production). That limit is real: the
    platform's registry guard sums every tenant's limit against the shared
    instance's capacity, and Postgres refuses the connection past it. The
    nightly dump task and an open SSM tunnel draw from the same limit, hence the
    headroom.

    Count it twice. A deploy starts the new task before the old one stops (the
    module allows 200%), so for a minute both pools are open at once, plus the
    new task's migrator.
  EOT
  type        = number
  default     = 10
}

variable "admin_email" {
  description = <<-EOT
    ADMIN_EMAIL, the first admin, created on boot when the address has no
    account (apps/api/src/auth/bootstrap-admin.ts). Registration is switched off
    and only an admin can invite one, so without this nobody can get in.

    A plain variable rather than a secret key: the schema validates it as an
    email address, so the module's REPLACE_ME placeholder would stop the process
    booting at all. Its password, ADMIN_PASSWORD, IS a secret and is generated;
    read it from Secrets Manager (`make admin-password`).
  EOT
  type        = string
}

variable "custom_domain" {
  description = <<-EOT
    A domain this environment serves on that is NOT in this account's Route 53,
    or null. Production: social-contract.ai, whose DNS stays at Squarespace,
    edited by the client (Route 2 in the infra repo's terms, the way Azi went).

    Set, this stack requests one wildcard certificate per region for the domain
    and *.domain, hands both module calls certificate_arn with
    manage_dns = false, and lists every record the client has to add in the
    dns_records_* outputs. The registry's hostnames for this environment must
    be inside it (domain.tf checks). With mail_transport = "ses" it is also the
    SES identity.

    Null (sandbox) leaves both modules requesting their own certificates in the
    shared aws.mnrtesting.co.za zone, exactly as before this existed.
  EOT
  type        = string
  default     = null

  validation {
    condition     = var.custom_domain == null || can(regex("^[a-z0-9-]+(\\.[a-z0-9-]+)+$", var.custom_domain))
    error_message = "custom_domain is a bare domain such as social-contract.ai: lower case, no scheme, no trailing dot."
  }
}

variable "mail_transport" {
  description = <<-EOT
    How the API sends mail: "smtp" (sandbox, through SendGrid) or "ses"
    (production, through Amazon SES's API with the task role).

    SES rather than SES's SMTP interface because af-south-1 has none, and not a
    second region because the mail carries recipients' addresses and forwarded
    enquiries. "ses" needs custom_domain (the verified identity) and sets
    SES_REGION; "smtp" sets the smtp_* variables below and SMTP_PASSWORD.
  EOT
  type        = string
  default     = "smtp"

  validation {
    condition     = contains(["smtp", "ses"], var.mail_transport)
    error_message = "mail_transport must be smtp or ses."
  }

  validation {
    condition     = var.mail_transport != "ses" || var.custom_domain != null
    error_message = "mail_transport = \"ses\" needs custom_domain: it is the SES identity mail is sent as."
  }
}

variable "smtp_host" {
  description = <<-EOT
    SMTP_HOST, when mail_transport is "smtp". With NODE_ENV=production and no
    mail transport the API's mailer throws rather than dropping mail, and
    invitations are the only way an account is created.
  EOT
  type        = string
  default     = "smtp.sendgrid.net"
}

variable "smtp_user" {
  description = "SMTP_USER, when mail_transport is \"smtp\". SendGrid's SMTP username is the literal `apikey`; the key itself is the SMTP_PASSWORD secret."
  type        = string
  default     = "apikey"
}

variable "smtp_port" {
  description = "SMTP_PORT, when mail_transport is \"smtp\". 587 with SMTP_SECURE=false is STARTTLS, the usual pair."
  type        = number
  default     = 587
}

variable "smtp_secure" {
  description = "SMTP_SECURE, when mail_transport is \"smtp\". True only for implicit TLS on 465."
  type        = bool
  default     = false
}

variable "mail_from_address" {
  description = <<-EOT
    MAIL_FROM_ADDRESS. No mailbox has to exist behind it.

    Over SMTP (sandbox), SendGrid refuses an address on a domain it has not
    authenticated, so sandbox sends from the estate's shared
    sandbox-noreply@monkeyandriver.com.

    Over SES (production) it must be on custom_domain, the verified identity,
    and it is also the only address the task role may send as (domain.tf).
    Changing it is therefore an apply as well as a deploy.
  EOT
  type        = string

  validation {
    condition     = var.mail_transport != "ses" || endswith(lower(var.mail_from_address), "@${coalesce(var.custom_domain, "-")}")
    error_message = "With mail_transport = \"ses\", mail_from_address must be an address on custom_domain, the identity SES verifies."
  }
}

variable "mail_from_name" {
  description = "MAIL_FROM_NAME."
  type        = string
  default     = "Social Contract"
}

variable "citizen_feedback_email" {
  description = "CITIZEN_FEEDBACK_EMAIL. Empty keeps feedback in the database only and logs a warning per submission."
  type        = string
  default     = ""
}

variable "contact_enquiry_email" {
  description = "CONTACT_ENQUIRY_EMAIL, where the /contact form is mailed. Empty keeps enquiries in the database only and logs a warning per enquiry."
  type        = string
  default     = ""
}

variable "recaptcha_site_key" {
  description = <<-EOT
    RECAPTCHA_SITE_KEY, the public half of the reCAPTCHA v2 checkbox on the
    contact form and the citizen feedback tab. The browser fetches it from
    GET /config. Register one per environment at
    https://www.google.com/recaptcha/admin against that environment's UI
    hostname: a key only renders on the domains it was registered for.

    Required and never empty. Its secret half, RECAPTCHA_SECRET_KEY, is always
    in the task definition (secret_keys in main.tf), and env.ts refuses to boot
    with one of the pair set and not the other. Leaving both out is no better:
    with NODE_ENV=production and no keys, the API refuses every submission of
    both forms.
  EOT
  type        = string

  validation {
    condition     = trimspace(var.recaptcha_site_key) != ""
    error_message = "recaptcha_site_key is required: RECAPTCHA_SECRET_KEY is always set, and env.ts will not boot with only one of the pair."
  }

  # Google's published test key renders a red "for testing purposes only"
  # banner and passes every token, so in production the contact, forgot
  # password and feedback forms would be held back by their rate limits alone.
  # A placeholder fails the shape check, so production cannot be applied at
  # all until the real key is in.
  validation {
    condition = var.environment != "production" || (
      var.recaptcha_site_key != "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI" &&
      can(regex("^6L[0-9A-Za-z_-]{38}$", var.recaptcha_site_key))
    )
    error_message = "Production needs its own reCAPTCHA v2 site key, registered for social-contract.ai at https://www.google.com/recaptcha/admin, not Google's test key or a placeholder."
  }
}

variable "robots_noindex" {
  description = <<-EOT
    ROBOTS_NOINDEX: every API response carries X-Robots-Tag: noindex, nofollow.

    FALSE BY DEFAULT, so that a production environment added later is
    indexable without anybody remembering to say so. Sandbox sets it true. The
    web app's half is not a variable: the sandbox Angular build ships
    index.sandbox.html with the robots meta tag, and infra/scripts/deploy-web.sh
    refuses to publish a build whose tag does not match its environment.
  EOT
  type        = bool
  default     = false

  # Set by accident in production it takes the site out of search results, and
  # nothing looks broken until the traffic has gone.
  validation {
    condition     = !(var.environment == "production" && var.robots_noindex)
    error_message = "robots_noindex must be false in production: it would remove the site from search engines."
  }
}

variable "s3_signed_url_ttl" {
  description = "S3_SIGNED_URL_TTL in seconds. The link is the whole credential, so it should outlive a slow download and little else."
  type        = number
  default     = 900
}

variable "cloudfront_price_class" {
  description = <<-EOT
    PriceClass_All includes the Cape Town edge location. PriceClass_100 is
    cheaper per GB but excludes Africa, which adds latency for every user of a
    South African product. At sandbox traffic the difference is cents.
  EOT
  type        = string
  default     = "PriceClass_All"
}
