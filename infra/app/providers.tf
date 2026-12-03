provider "aws" {
  region = var.region

  # Standard section 11.3: default_tags is the practical tag enforcer. The modules
  # add Name, Application, Component and DataClass on top.
  default_tags {
    tags = {
      Project     = var.project
      Environment = var.environment
      Client      = var.client
      Owner       = var.owner
      CostCenter  = var.cost_center
      ManagedBy   = "Terraform"
    }
  }
}

# CloudFront is a global service and holds its certificates in us-east-1, so the
# static-site module needs this alias. Standard section 3 permits it as the one
# cross-region artifact: a control-plane certificate, not customer data, so POPIA
# residency is unaffected. The ALB certificate stays in af-south-1.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  default_tags {
    tags = {
      Project     = var.project
      Environment = var.environment
      Client      = var.client
      Owner       = var.owner
      CostCenter  = var.cost_center
      ManagedBy   = "Terraform"
    }
  }
}
