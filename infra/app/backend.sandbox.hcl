# Social Contract app stack, SANDBOX state. Paired with env/sandbox.tfvars by
# `make app-init ENV=sandbox`. See backend.hcl.example.

bucket = "mnr-terraform-state-204926377547"
key    = "shared-services/social-contract/app/sandbox/terraform.tfstate"
region = "af-south-1"

encrypt      = true
use_lockfile = true
