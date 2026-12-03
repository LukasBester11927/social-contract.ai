output "api_url" {
  description = "Public base URL of the API, prefix included."
  value       = "${module.api.url}/api"
}

output "ui_url" {
  description = "Public URL of the web app."
  value       = module.ui.url
}

output "ecs_cluster_name" {
  description = "Cluster the service runs on. infra/scripts/deploy.sh resolves it from SSM instead; this is for reading."
  value       = module.api.ecs_cluster_name
}

output "ecs_service_name" {
  description = "Service name. Used by infra/scripts/deploy.sh and `make status`."
  value       = module.api.ecs_service_name
}

output "task_definition_family" {
  description = "Task definition family. CI registers new revisions against this."
  value       = module.api.task_definition_family
}

output "ecr_repository_url" {
  description = "Where CI pushes the API image."
  value       = module.api.ecr_repository_url
}

output "log_group" {
  description = "CloudWatch log group for the API container. `make logs` tails it."
  value       = module.api.log_group
}

output "app_secret_arn" {
  description = <<-EOT
    Secrets Manager entry holding this environment's app secrets. The keys set
    out of band start as REPLACE_ME: RECAPTCHA_SECRET_KEY everywhere, and
    SMTP_PASSWORD (the shared sandbox SendGrid key) where mail goes over SMTP.

      make set-secret ENV=<env> KEY=RECAPTCHA_SECRET_KEY VALUE=...

    JWT_ACCESS_SECRET, JWT_REFRESH_SECRET and ADMIN_PASSWORD are generated. Leave
    them alone, and read the admin password with `make admin-password`.
  EOT
  value       = module.api.app_secret_arn
}

output "database" {
  description = "Which shared instance and database this environment uses."
  value       = module.api.database
}

output "media_bucket" {
  description = "Private bucket the API stores uploads in (S3_BUCKET)."
  value       = aws_s3_bucket.media.id
}

output "ui_bucket" {
  description = "Bucket CI syncs the Angular build into. Also published to SSM for the pipeline."
  value       = module.ui.bucket
}

output "ui_distribution_id" {
  description = "Distribution to invalidate after a web deploy. Also published to SSM for the pipeline."
  value       = module.ui.distribution_id
}

# -----------------------------------------------------------------------------
# The client's domain (domain.tf). Empty in sandbox.
# -----------------------------------------------------------------------------

output "dns_records_before_launch" {
  description = <<-EOT
    Records the client adds at Squarespace before launch: certificate
    validation, SES DKIM and the bounce domain. None touches www or the apex,
    so they can go in while the Squarespace site is still live. Available after
    `make app-apply-domain`, the first pass. Print with `make dns-records`.
  EOT
  value       = concat(local.validation_records, local.dkim_records, local.mail_from_records)
}

output "dns_records_cutover" {
  description = <<-EOT
    The two records that move the traffic: www to CloudFront and api to the
    shared load balancer. Added at cutover, not before. Available after the
    full apply.
  EOT
  value       = local.cutover_records
}

output "custom_domain" {
  description = "The client's domain this environment serves on, or null. `make dns-records` uses it to ask ACM and SES for their live status, which no output can hold: plan never writes state, so a status output would only move on the next apply."
  value       = var.custom_domain
}
