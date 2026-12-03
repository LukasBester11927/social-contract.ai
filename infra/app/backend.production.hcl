# Social Contract app stack, PRODUCTION state. Paired with env/production.tfvars
# by `make app-init ENV=production`. See backend.hcl.example.
#
# /production/ in the key is what the Makefile's check_backend guard compares
# with ENV before every plan and apply.

bucket = "mnr-terraform-state-204926377547"
key    = "shared-services/social-contract/app/production/terraform.tfstate"
region = "af-south-1"

encrypt      = true
use_lockfile = true
