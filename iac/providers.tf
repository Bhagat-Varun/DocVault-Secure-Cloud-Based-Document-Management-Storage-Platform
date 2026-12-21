terraform {
  # S3 native state locking (`use_lockfile`) needs Terraform >= 1.10; CI pins 1.10.5.
  required_version = ">= 1.10.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.80"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # Remote state: S3 (versioned + encrypted) with native S3 locking. The bucket
  # is provisioned once by iac/backend/ and passed to every command with
  # `terraform init -backend-config="bucket=<state bucket>"`; the CI validation
  # job only ever runs `-backend=false`.
  backend "s3" {
    key          = "docvault/prod/terraform.tfstate"
    region       = "ap-south-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = local.tags
  }
}

# Unused by this configuration. Kept so a state file that still holds the
# retired CloudFront/WAF resources (created by an older revision of these files)
# can destroy them: Terraform refuses to destroy a resource whose provider alias
# is no longer configured.
provider "aws" {
  alias  = "use1"
  region = "us-east-1"

  default_tags {
    tags = local.tags
  }
}

provider "aws" {
  alias  = "dr"
  region = var.dr_region

  default_tags {
    tags = local.tags
  }
}
