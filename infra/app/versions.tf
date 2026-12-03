terraform {
  required_version = ">= 1.10.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  backend "s3" {
    # Partial configuration. One state file per environment; see backend.hcl.example.
    #   terraform init -reconfigure -backend-config=backend.sandbox.hcl
  }
}
