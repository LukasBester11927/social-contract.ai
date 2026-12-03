# =============================================================================
# The client's own domain: certificates, mail, and the records the client adds.
#
# Production only (var.custom_domain = "social-contract.ai"). Sandbox leaves it
# null and creates nothing here.
#
# THE DOMAIN'S DNS IS NOT OURS. social-contract.ai is registered at Squarespace
# and its DNS stays there, edited by the client in Squarespace's own screens. It
# carries their Google Workspace mail and whatever else they add, and nobody on
# their side has AWS access. That is Route 2 in the infra repo's terms
# (externally_validated_hostnames), the way Azi's production went. So nothing
# here writes a DNS record. Every record the client has to add comes out of the
# two dns_records_* outputs (`make dns-records ENV=production`), and
# infra/PRODUCTION-RUNBOOK.md says when.
#
# WILDCARDS, ON PURPOSE. Each certificate covers social-contract.ai and
# *.social-contract.ai. ACM validates the apex and the wildcard with the same
# CNAME, so the client keeps one validation record for as long as we serve the
# domain, and a name we add later (status., data.) needs one CNAME at
# Squarespace and no new certificate. The CloudFront one also covers the apex
# for the day DNS moves somewhere that can point it at CloudFront; today
# Squarespace forwards the apex to www instead.
#
# FIRST APPLY IS IN TWO PASSES, because CloudFront and the ALB listener both
# refuse a certificate that has not been issued, and it cannot be issued until
# the client has added the validation record:
#
#   1. make app-apply-domain ENV=production   certificates and SES identity only
#   2. make dns-records ENV=production        hand the "before launch" records over
#   3. (client adds them; wait for ISSUED)
#   4. make app-apply ENV=production          everything else
# =============================================================================

locals {
  custom_domain = var.custom_domain != null
  ses           = var.mail_transport == "ses"

  # Passed to the module calls. one() rather than [0], so sandbox's empty
  # lists give null, which is the modules' "request your own" default. The
  # validation resource's ARN, not the certificate's, so nothing attaches the
  # certificate before ACM has issued it.
  ui_certificate_arn  = one(aws_acm_certificate_validation.ui[*].certificate_arn)
  api_certificate_arn = one(aws_acm_certificate_validation.api[*].certificate_arn)

  certificate_names = local.custom_domain ? [var.custom_domain, "*.${var.custom_domain}"] : []

  # SES's custom MAIL FROM, the envelope sender bounces go to. On a subdomain
  # of its own so its SPF record never touches the apex, which is the client's
  # (Google Workspace's) to manage.
  mail_from_domain = local.ses ? "bounce.${var.custom_domain}" : null
}

# -----------------------------------------------------------------------------
# Certificates. CloudFront reads its certificate from us-east-1 only; the ALB
# from its own region.
# -----------------------------------------------------------------------------

# The registry's hostnames for this environment, read here rather than off the
# module calls so the first, targeted pass does not pull the modules in.
data "aws_ssm_parameter" "registry_hostname" {
  for_each = local.custom_domain ? toset(["ui-hostname", "api-hostname"]) : toset([])
  name     = "/mnr/platform/apps/${var.application}/${var.environment}/${each.key}"
}

# Tag values on a certificate are held to letters, digits, spaces and
# _ . : / = + - @, which is narrower than most services: a Name with brackets
# is refused at request time. Hence "cloudfront" rather than "(CloudFront)".
resource "aws_acm_certificate" "ui" {
  count    = local.custom_domain ? 1 : 0
  provider = aws.us_east_1

  domain_name               = local.certificate_names[0]
  subject_alternative_names = [local.certificate_names[1]]
  validation_method         = "DNS"

  tags = merge(local.tags, {
    Name      = "${var.custom_domain} cloudfront"
    Component = "frontend"
  })

  lifecycle {
    create_before_destroy = true

    # Both hostnames the registry gave this environment have to be under the
    # domain the certificate is for, or CloudFront and the listener refuse it
    # at apply time, after the client has already been asked for records.
    precondition {
      condition = alltrue([
        for p in data.aws_ssm_parameter.registry_hostname :
        endswith(nonsensitive(p.value), ".${var.custom_domain}")
      ])
      error_message = "The registry's hostnames for ${var.environment} are not all under custom_domain (${var.custom_domain}). Change apps.tfvars in the infra repo and apply the platform stack first, or fix custom_domain here."
    }
  }
}

resource "aws_acm_certificate" "api" {
  count = local.custom_domain ? 1 : 0

  domain_name               = local.certificate_names[0]
  subject_alternative_names = [local.certificate_names[1]]
  validation_method         = "DNS"

  tags = merge(local.tags, {
    Name      = "${var.custom_domain} api"
    Component = "api"
  })

  lifecycle {
    create_before_destroy = true
  }
}

# No validation_record_fqdns: the records are at Squarespace, not in a zone this
# stack can write to. These only wait for ACM to report ISSUED, which is what
# lets step 4 of the first apply run unattended once the client has added the
# record. The timeout is generous because a person is in the loop.
resource "aws_acm_certificate_validation" "ui" {
  count    = local.custom_domain ? 1 : 0
  provider = aws.us_east_1

  certificate_arn = aws_acm_certificate.ui[0].arn

  timeouts {
    create = "2h"
  }
}

resource "aws_acm_certificate_validation" "api" {
  count = local.custom_domain ? 1 : 0

  certificate_arn = aws_acm_certificate.api[0].arn

  timeouts {
    create = "2h"
  }
}

# ACM renews these by itself, and only for as long as the validation CNAME is
# still at Squarespace, in somebody else's hands. If it goes, renewal fails
# quietly and the first sign is an expired site. ACM starts renewing at 60 days,
# so under 45 means it has been failing for two weeks: enough warning to get the
# record put back.
#
# The API certificate only, because an alarm has to live in its metric's region
# and publish to a topic in the same region, and the platform's alerts topic is
# in af-south-1. Both certificates are validated by the same record, so the one
# alarm speaks for both.
data "aws_ssm_parameter" "alerts_topic_arn" {
  count = local.custom_domain ? 1 : 0
  name  = "/mnr/platform/shared/alerts-topic-arn"
}

resource "aws_cloudwatch_metric_alarm" "certificate_expiry" {
  count = local.custom_domain ? 1 : 0

  alarm_name        = "${var.application}-${var.environment}-certificate-expiry"
  alarm_description = "The ${var.custom_domain} certificate is not renewing. Check that the ACM validation CNAME is still at Squarespace (make dns-records ENV=${var.environment})."

  namespace   = "AWS/CertificateManager"
  metric_name = "DaysToExpiry"
  dimensions = {
    CertificateArn = aws_acm_certificate.api[0].arn
  }

  statistic           = "Minimum"
  period              = 86400
  evaluation_periods  = 1
  comparison_operator = "LessThanThreshold"
  threshold           = 45

  # ACM publishes once a day, and not at all before the first issue.
  treat_missing_data = "notBreaching"

  alarm_actions = [nonsensitive(data.aws_ssm_parameter.alerts_topic_arn[0].value)]
  ok_actions    = [nonsensitive(data.aws_ssm_parameter.alerts_topic_arn[0].value)]

  tags = merge(local.tags, { Component = "api" })
}

# -----------------------------------------------------------------------------
# Mail: Amazon SES in af-south-1, as no-reply@social-contract.ai.
#
# The identity is the whole domain, because the client wants mail from their
# main domain rather than a subdomain. That lets this ACCOUNT send as any
# address on it, so the task role below is held to the one From address, and
# nothing else in this account is given ses:Send*.
#
# A NEW SES ACCOUNT STARTS IN THE SANDBOX, sending only to verified addresses,
# 200 a day. Production access for af-south-1 is a request in the SES console,
# answered in about a day, and the runbook makes it an early step.
# -----------------------------------------------------------------------------

resource "aws_sesv2_configuration_set" "mail" {
  count = local.ses ? 1 : 0

  configuration_set_name = "${var.application}-${var.environment}"

  # Bounce and complaint rates per configuration set, in CloudWatch. These are
  # what SES reviews an account on, so they are worth having from the first
  # message.
  reputation_options {
    reputation_metrics_enabled = true
  }

  sending_options {
    sending_enabled = true
  }

  # An address that hard-bounced or complained is not sent to again. Belt and
  # braces with the account-level list, which this repeats so the behaviour
  # does not depend on how the account was set up.
  suppression_options {
    suppressed_reasons = ["BOUNCE", "COMPLAINT"]
  }

  tags = merge(local.tags, { Component = "api" })
}

resource "aws_sesv2_email_identity" "mail" {
  count = local.ses ? 1 : 0

  email_identity = var.custom_domain

  # Easy DKIM: SES holds the keys and rotates them, and the client publishes
  # three CNAMEs that point at SES's copies, so a rotation never needs them
  # again.
  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }

  tags = merge(local.tags, { Component = "api" })
}

# Without a custom MAIL FROM the envelope sender is amazonses.com, so SPF passes
# for Amazon and does not align with social-contract.ai. With it, both SPF and
# DKIM align, which is what a DMARC policy at the apex will want.
# USE_DEFAULT_VALUE: if the MX record is ever missing, mail still goes, from the
# default envelope, rather than being refused.
resource "aws_sesv2_email_identity_mail_from_attributes" "mail" {
  count = local.ses ? 1 : 0

  email_identity         = aws_sesv2_email_identity.mail[0].email_identity
  mail_from_domain       = local.mail_from_domain
  behavior_on_mx_failure = "USE_DEFAULT_VALUE"
}

# The API's only SES permission. Both actions because nodemailer sends the
# whole MIME message as raw content through SESv2's SendEmail, and SES checks
# either name depending on the content type. The configuration set is listed
# because naming one in a request makes SES authorise it as a resource too.
#
# ses:FromAddress twice over: SES may hand the condition the bare address or
# the From line as nodemailer writes it ("Social Contract <no-reply@...>"),
# and the second pattern matches the latter whatever the display name.
data "aws_iam_policy_document" "api_ses" {
  count = local.ses ? 1 : 0

  statement {
    sid     = "SendAsTheAppOnly"
    actions = ["ses:SendEmail", "ses:SendRawEmail"]
    resources = [
      aws_sesv2_email_identity.mail[0].arn,
      aws_sesv2_configuration_set.mail[0].arn,
    ]

    condition {
      test     = "StringLike"
      variable = "ses:FromAddress"
      values = [
        var.mail_from_address,
        "*<${var.mail_from_address}>",
      ]
    }
  }
}

resource "aws_iam_role_policy" "api_ses" {
  count = local.ses ? 1 : 0

  name   = "ses-send"
  role   = module.api.task_role_name
  policy = data.aws_iam_policy_document.api_ses[0].json
}

# -----------------------------------------------------------------------------
# What the client adds at Squarespace. Two lists, because the first apply is in
# two passes (see the top of this file):
#
#   dns_records_before_launch  certificate validation and mail. Available after
#                              `make app-apply-domain`, and safe to add while
#                              the Squarespace site is still live: none of them
#                              touches www or the apex.
#   dns_records_cutover        www and api. Added only when the site is ready
#                              to go live, because they move the traffic.
#
# `host` is what Squarespace's "Host" field takes: the name without the domain.
# `priority` is set on the MX record only, because Squarespace asks for it in a
# field of its own rather than as part of the value.
# -----------------------------------------------------------------------------

data "aws_ssm_parameter" "alb_dns_name" {
  count = local.custom_domain ? 1 : 0
  name  = "/mnr/platform/shared/alb-dns-name"
}

data "aws_cloudfront_distribution" "ui" {
  count = local.custom_domain ? 1 : 0
  id    = module.ui.distribution_id
}

locals {
  # The apex and the wildcard share a validation record, and ACM normally
  # reuses it across regions too, so this is usually one record. Grouped by
  # name so a second one, if ACM ever issues it, is listed rather than lost.
  validation_records = local.custom_domain ? [
    for name, records in {
      for r in concat(
        tolist(aws_acm_certificate.ui[0].domain_validation_options),
        tolist(aws_acm_certificate.api[0].domain_validation_options),
      ) : trimsuffix(r.resource_record_name, ".") => r...
    } :
    {
      purpose  = "Certificate validation (ACM). Keep for as long as we host the site: renewal depends on it."
      type     = "CNAME"
      name     = name
      host     = trimsuffix(name, ".${var.custom_domain}")
      value    = trimsuffix(records[0].resource_record_value, ".")
      priority = null
    }
  ] : []

  # Regional, not the global dkim.amazonses.com. Cape Town is an opt-in region,
  # and SES publishes its Easy DKIM keys there under dkim.<region>.amazonses.com
  # only: checked on 2026-11-09, <token>.dkim.amazonses.com is NXDOMAIN while
  # <token>.dkim.af-south-1.amazonses.com holds the key, and pointing the
  # CNAMEs at the global name left DKIM PENDING with HOST_NOT_FOUND. A region
  # that is not opt-in would use the global name instead.
  dkim_records = local.ses ? [
    for token in aws_sesv2_email_identity.mail[0].dkim_signing_attributes[0].tokens : {
      purpose  = "SES DKIM signing. Without it, mail from ${var.mail_from_address} lands in spam."
      type     = "CNAME"
      name     = "${token}._domainkey.${var.custom_domain}"
      host     = "${token}._domainkey"
      value    = "${token}.dkim.${var.region}.amazonses.com"
      priority = null
    }
  ] : []

  cutover_records = local.custom_domain ? [
    {
      purpose  = "The web app. Replaces the Squarespace site's www record."
      type     = "CNAME"
      name     = module.ui.hostname
      host     = trimsuffix(module.ui.hostname, ".${var.custom_domain}")
      value    = data.aws_cloudfront_distribution.ui[0].domain_name
      priority = null
    },
    {
      # The dualstack. name, because the shared ALB is dual stack and the plain
      # name answers A records only: the other environments get AAAA through
      # the module's own alias records, and this one would quietly lose IPv6.
      purpose  = "The API, on the shared load balancer."
      type     = "CNAME"
      name     = module.api.hostname
      host     = trimsuffix(module.api.hostname, ".${var.custom_domain}")
      value    = "dualstack.${nonsensitive(data.aws_ssm_parameter.alb_dns_name[0].value)}"
      priority = null
    },
  ] : []

  mail_from_records = local.ses ? [
    {
      purpose  = "SES bounce handling (custom MAIL FROM)."
      type     = "MX"
      name     = local.mail_from_domain
      host     = trimsuffix(local.mail_from_domain, ".${var.custom_domain}")
      value    = "feedback-smtp.${var.region}.amazonses.com"
      priority = 10
    },
    {
      purpose  = "SPF for the bounce domain only. Leaves the apex's own SPF to the client."
      type     = "TXT"
      name     = local.mail_from_domain
      host     = trimsuffix(local.mail_from_domain, ".${var.custom_domain}")
      value    = "v=spf1 include:amazonses.com ~all"
      priority = null
    },
  ] : []
}
