resource "aws_db_subnet_group" "main" {
  name       = "${var.name_prefix}-db"
  subnet_ids = var.subnet_ids
}

resource "aws_rds_cluster_parameter_group" "main" {
  name   = "${var.name_prefix}-aurora-mysql8"
  family = "aurora-mysql8.0"

  parameter {
    name  = "require_secure_transport"
    value = "ON"
  }
  parameter {
    name  = "character_set_server"
    value = "utf8mb4"
  }
  parameter {
    name  = "collation_server"
    value = "utf8mb4_unicode_ci"
  }
  parameter {
    name         = "server_audit_logging"
    value        = "1"
    apply_method = "immediate"
  }
  parameter {
    name         = "server_audit_events"
    value        = "CONNECT,QUERY_DDL,QUERY_DCL"
    apply_method = "immediate"
  }
}

# Aurora Global Database primary (the secondary cluster lives in modules/dr).
resource "aws_rds_global_cluster" "main" {
  count                     = var.enable_dr ? 1 : 0
  global_cluster_identifier = "${var.name_prefix}-global"
  engine                    = "aurora-mysql"
  engine_version            = var.engine_version
  database_name             = var.database_name
  storage_encrypted         = true
}

# Aurora storage is elastic and is NOT provisioned: `aws_rds_cluster` has no size
# attribute. The volume grows and shrinks by itself in 10 GiB increments up to
# 128 TiB, and you are billed per GB-month of what is actually stored.
#
# Plan for a 30 GB working set (the 45-table schema, the seed content and the
# document metadata; blobs live in S3, not here). Growth towards that figure is
# automatic, so no apply is needed when the data grows - only the bill moves.
# The same 30 GB is the assumption used by COST.md.
resource "aws_rds_cluster" "main" {
  cluster_identifier              = "${var.name_prefix}-aurora"
  engine                          = "aurora-mysql"
  engine_version                  = var.engine_version
  database_name                   = var.database_name
  master_username                 = "dbadmin"
  manage_master_user_password     = true
  master_user_secret_kms_key_id   = var.kms_key_arn
  db_subnet_group_name            = aws_db_subnet_group.main.name
  vpc_security_group_ids          = [var.security_group_id]
  db_cluster_parameter_group_name = aws_rds_cluster_parameter_group.main.name
  storage_encrypted               = true
  kms_key_id                      = var.kms_key_arn
  backup_retention_period         = 14
  preferred_backup_window         = "21:00-22:00"
  preferred_maintenance_window    = "sun:22:30-sun:23:30"
  copy_tags_to_snapshot           = true
  deletion_protection             = var.deletion_protection

  # Test mode: no final snapshot, so destroy never collides with a snapshot
  # name left over from a previous teardown attempt.
  skip_final_snapshot       = !var.deletion_protection
  final_snapshot_identifier = var.deletion_protection ? "${var.name_prefix}-aurora-final" : null

  # Apply parameter/instance changes now instead of waiting for the maintenance
  # window.
  apply_immediately               = !var.deletion_protection
  enabled_cloudwatch_logs_exports = ["audit", "error", "slowquery"]

  global_cluster_identifier = var.enable_dr ? aws_rds_global_cluster.main[0].id : null

  lifecycle {
    # After a regional failover the roles swap; Terraform must not fight that.
    ignore_changes = [global_cluster_identifier, replication_source_identifier]
  }
}

resource "aws_rds_cluster_instance" "main" {
  count = var.instance_count

  identifier         = "${var.name_prefix}-aurora-${count.index + 1}"
  cluster_identifier = aws_rds_cluster.main.id
  engine             = aws_rds_cluster.main.engine
  engine_version     = aws_rds_cluster.main.engine_version
  instance_class     = var.instance_class

  # Do NOT pin availability_zone: pinning a single AZ turns a transient shortage
  # of the chosen instance class into a hard failure ("Insufficient instance
  # capacity") after RDS retries for ~20-40 minutes. With no AZ set, RDS places
  # each instance in any AZ of the DB subnet group that currently has capacity,
  # and still spreads multiple instances across AZs.
  db_subnet_group_name = aws_db_subnet_group.main.name

  performance_insights_enabled    = true
  performance_insights_kms_key_id = var.kms_key_arn
  auto_minor_version_upgrade      = true
  promotion_tier                  = count.index
}
