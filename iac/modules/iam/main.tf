data "aws_iam_policy_document" "ecs_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [var.account_id]
    }
  }
}

# ---- execution role: pull images, write logs, inject secrets
resource "aws_iam_role" "execution" {
  name               = "${var.name_prefix}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_trust.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:${var.partition}:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secrets" {
  statement {
    actions = ["secretsmanager:GetSecretValue"]
    resources = [
      var.app_secret_arn,
      var.smtp_secret_arn,
      var.grafana_secret_arn,
      var.db_master_secret_arn,
    ]
  }

  statement {
    actions   = ["kms:Decrypt"]
    resources = [var.data_key_arn]
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets.json
}

# ---- task roles (what the running code may do)
data "aws_iam_policy_document" "task_common" {
  statement {
    sid       = "MetricsRemoteWrite"
    actions   = ["aps:RemoteWrite"]
    resources = [var.amp_workspace_arn]
  }

  dynamic "statement" {
    for_each = var.enable_ecs_exec ? [1] : []
    content {
      sid       = "EcsExec"
      actions   = ["ssmmessages:CreateControlChannel", "ssmmessages:CreateDataChannel", "ssmmessages:OpenControlChannel", "ssmmessages:OpenDataChannel"]
      resources = ["*"]
    }
  }
}

data "aws_iam_policy_document" "task_documents" {
  source_policy_documents = [data.aws_iam_policy_document.task_common.json]

  statement {
    sid       = "DocumentObjects"
    actions   = ["s3:GetObject", "s3:GetObjectVersion", "s3:PutObject", "s3:DeleteObject", "s3:DeleteObjectVersion"]
    resources = ["${var.documents_bucket_arn}/users/*"]
  }

  statement {
    sid       = "ListAndVersioning"
    actions   = ["s3:ListBucket", "s3:ListBucketVersions", "s3:GetBucketVersioning"]
    resources = [var.documents_bucket_arn]
  }

  statement {
    sid       = "UseDocsKey"
    actions   = ["kms:GenerateDataKey", "kms:Decrypt", "kms:DescribeKey"]
    resources = [var.docs_key_arn]
  }
}

data "aws_iam_policy_document" "task_user" {
  source_policy_documents = [data.aws_iam_policy_document.task_common.json]

  statement {
    sid       = "AvatarObjects"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${var.documents_bucket_arn}/avatars/*"]
  }

  statement {
    sid       = "UseDocsKey"
    actions   = ["kms:GenerateDataKey", "kms:Decrypt"]
    resources = [var.docs_key_arn]
  }
}

locals {
  task_policy_json = {
    "document-service" = data.aws_iam_policy_document.task_documents.json
    "user-service"     = data.aws_iam_policy_document.task_user.json
    "content-service"  = data.aws_iam_policy_document.task_common.json
    "admin-service"    = data.aws_iam_policy_document.task_common.json
  }
}

resource "aws_iam_role" "task" {
  for_each           = var.services
  name               = "${var.name_prefix}-${each.key}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_trust.json
}

resource "aws_iam_role_policy" "task" {
  for_each = var.services
  role     = aws_iam_role.task[each.key].id
  policy   = local.task_policy_json[each.key]
}
