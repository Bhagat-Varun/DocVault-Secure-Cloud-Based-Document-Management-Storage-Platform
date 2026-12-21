# One key encrypts the document bucket (the objects carry the KMS data key), the
# other encrypts the data stores, the secrets and the performance-insights data.
data "aws_iam_policy_document" "key_root" {
  statement {
    sid       = "EnableIAMPolicies"
    actions   = ["kms:*"]
    resources = ["*"]
    principals {
      type        = "AWS"
      identifiers = ["arn:${var.partition}:iam::${var.account_id}:root"]
    }
  }
}

resource "aws_kms_key" "docs" {
  description             = "${var.name_prefix} document storage (S3 SSE-KMS)"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = data.aws_iam_policy_document.key_root.json
}

resource "aws_kms_alias" "docs" {
  name          = "alias/${var.name_prefix}-docs"
  target_key_id = aws_kms_key.docs.key_id
}

resource "aws_kms_key" "data" {
  description             = "${var.name_prefix} data stores and secrets"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = data.aws_iam_policy_document.key_root.json
}

resource "aws_kms_alias" "data" {
  name          = "alias/${var.name_prefix}-data"
  target_key_id = aws_kms_key.data.key_id
}
