terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
      # Every DR resource below declares `provider = aws.dr` explicitly, so this
      # module needs the alias in addition to the default (primary) provider.
      configuration_aliases = [aws.dr]
    }
  }
}

# Disaster recovery (enable_dr = true): Aurora Global Database secondary cluster
# and S3 cross-region replication. The application tier is NOT pre-provisioned in
# the DR region (pilot light); setup.md section 12 is the runbook to bring it up.
resource "aws_vpc" "dr" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr

  cidr_block           = "10.30.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = "${var.name_prefix}-dr-vpc" }
}

data "aws_availability_zones" "dr" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr
  state    = "available"
}

resource "aws_subnet" "dr_data" {
  count    = var.enable_dr ? 2 : 0
  provider = aws.dr

  vpc_id            = aws_vpc.dr[0].id
  availability_zone = data.aws_availability_zones.dr[0].names[count.index]
  cidr_block        = cidrsubnet("10.30.0.0/16", 8, count.index + 10)
}

resource "aws_db_subnet_group" "dr" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr

  name       = "${var.name_prefix}-dr-db"
  subnet_ids = aws_subnet.dr_data[*].id
}

resource "aws_security_group" "dr_db" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr

  name        = "${var.name_prefix}-dr-db"
  description = "Aurora secondary"
  vpc_id      = aws_vpc.dr[0].id

  ingress {
    description = "MySQL from the DR VPC (tasks are created at failover time)"
    from_port   = 3306
    to_port     = 3306
    protocol    = "tcp"
    cidr_blocks = ["10.30.0.0/16"]
  }
}

resource "aws_kms_key" "dr_data" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr

  description         = "${var.name_prefix} DR data"
  enable_key_rotation = true
}

resource "aws_kms_key" "dr_docs" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr

  description         = "${var.name_prefix} DR documents"
  enable_key_rotation = true
}

resource "aws_rds_cluster" "secondary" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr

  cluster_identifier        = "${var.name_prefix}-aurora-dr"
  engine                    = "aurora-mysql"
  engine_version            = var.engine_version
  global_cluster_identifier = var.global_cluster_id
  db_subnet_group_name      = aws_db_subnet_group.dr[0].name
  vpc_security_group_ids    = [aws_security_group.dr_db[0].id]
  storage_encrypted         = true
  kms_key_id                = aws_kms_key.dr_data[0].arn
  source_region             = var.region
  skip_final_snapshot       = true

  lifecycle {
    ignore_changes = [global_cluster_identifier, replication_source_identifier]
  }
}

resource "aws_rds_cluster_instance" "secondary" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr

  identifier         = "${var.name_prefix}-aurora-dr-1"
  cluster_identifier = aws_rds_cluster.secondary[0].id
  engine             = "aurora-mysql"
  engine_version     = var.engine_version
  instance_class     = var.instance_class
}

# ---- S3 replication
resource "aws_s3_bucket" "docs_dr" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr

  bucket        = "${var.name_prefix}-documents-dr-${var.account_id}"
  force_destroy = var.force_destroy
}

resource "aws_s3_bucket_versioning" "docs_dr" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr
  bucket   = aws_s3_bucket.docs_dr[0].id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "docs_dr" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr
  bucket   = aws_s3_bucket.docs_dr[0].id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "docs_dr" {
  count    = var.enable_dr ? 1 : 0
  provider = aws.dr
  bucket   = aws_s3_bucket.docs_dr[0].id

  rule {
    bucket_key_enabled = true

    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.dr_docs[0].arn
    }
  }
}

data "aws_iam_policy_document" "repl_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["s3.amazonaws.com"]
    }
  }
}

# The replication role and the replication configuration both belong to the
# PRIMARY region: the role is assumed by S3 there and the rule is attached to
# the primary bucket.
resource "aws_iam_role" "replication" {
  count              = var.enable_dr ? 1 : 0
  name               = "${var.name_prefix}-s3-replication"
  assume_role_policy = data.aws_iam_policy_document.repl_trust.json
}

resource "aws_iam_role_policy" "replication" {
  count = var.enable_dr ? 1 : 0
  role  = aws_iam_role.replication[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetReplicationConfiguration", "s3:ListBucket"]
        Resource = var.documents_bucket_arn
      },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObjectVersionForReplication", "s3:GetObjectVersionAcl", "s3:GetObjectVersionTagging"]
        Resource = "${var.documents_bucket_arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["s3:ReplicateObject", "s3:ReplicateDelete", "s3:ReplicateTags"]
        Resource = "${aws_s3_bucket.docs_dr[0].arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["kms:Decrypt"]
        Resource = var.docs_key_arn
      },
      {
        Effect   = "Allow"
        Action   = ["kms:Encrypt", "kms:GenerateDataKey"]
        Resource = aws_kms_key.dr_docs[0].arn
      },
    ]
  })
}

resource "aws_s3_bucket_replication_configuration" "docs" {
  count  = var.enable_dr ? 1 : 0
  bucket = var.documents_bucket_id
  role   = aws_iam_role.replication[0].arn

  rule {
    id     = "documents-to-dr"
    status = "Enabled"
    filter {}

    delete_marker_replication {
      status = "Disabled"
    }

    source_selection_criteria {
      sse_kms_encrypted_objects {
        status = "Enabled"
      }
    }

    destination {
      bucket = aws_s3_bucket.docs_dr[0].arn

      encryption_configuration {
        replica_kms_key_id = aws_kms_key.dr_docs[0].arn
      }
    }
  }
}
