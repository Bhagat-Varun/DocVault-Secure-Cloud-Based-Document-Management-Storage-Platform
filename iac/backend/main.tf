terraform {
  required_version = ">= 1.6.1"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = merge(
      {
        Project     = var.project_name
        Environment = var.environment
        ManagedBy   = "Terraform"
      },
      var.extra_tags
    )
  }
}

data "aws_caller_identity" "current" {}

locals {
  state_bucket_name = var.state_bucket_name != null ? var.state_bucket_name : "docvault-terraform-state-${data.aws_caller_identity.current.account_id}"
}

# ---------------------------------------------------------------------------
# Remote state backend: versioned, encrypted S3 bucket
# ---------------------------------------------------------------------------
resource "aws_s3_bucket" "terraform_state" {
  count  = var.create_backend_resources ? 1 : 0
  bucket = local.state_bucket_name
  tags   = var.extra_tags
}

resource "aws_s3_bucket_versioning" "terraform_state" {
  count  = var.create_backend_resources ? 1 : 0
  bucket = aws_s3_bucket.terraform_state[0].id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "terraform_state" {
  count  = var.create_backend_resources ? 1 : 0
  bucket = aws_s3_bucket.terraform_state[0].id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "terraform_state" {
  count  = var.create_backend_resources ? 1 : 0
  bucket = aws_s3_bucket.terraform_state[0].id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# ---------------------------------------------------------------------------
# State locking
# ---------------------------------------------------------------------------
# No DynamoDB table is needed: the S3 backend uses native locking
# (`use_lockfile = true`), which stores a `<key>.tflock` object next to the
# state file. It requires Terraform >= 1.10 (CI pins 1.17.2). A leftover
# `docvault-terraform-locks` table from earlier runs is safe to delete.