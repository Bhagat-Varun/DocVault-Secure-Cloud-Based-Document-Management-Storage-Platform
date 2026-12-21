resource "random_password" "jwt" {
  length  = 64
  special = false
}

resource "random_id" "doc_key" {
  byte_length = 32
}

resource "random_password" "admin" {
  length           = 24
  min_upper        = 2
  min_lower        = 2
  min_numeric      = 2
  min_special      = 2
  override_special = "!#%*-_=+"
}

resource "random_password" "grafana_admin" {
  length  = 24
  special = false
}

resource "aws_secretsmanager_secret" "app" {
  name        = "${var.project}/${var.environment}/app"
  description = "JWT, document encryption key, admin bootstrap password, Redis auth token"
  kms_key_id  = var.kms_key_arn

  # 0 = delete immediately while testing, so a destroy/apply cycle cannot fail
  # with "secret with this name is already scheduled for deletion".
  recovery_window_in_days = var.deletion_protection ? 7 : 0

  dynamic "replica" {
    for_each = var.enable_dr ? [1] : []
    content {
      region = var.dr_region
    }
  }
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id = aws_secretsmanager_secret.app.id

  secret_string = jsonencode({
    JWT_SECRET              = random_password.jwt.result
    DOCUMENT_ENCRYPTION_KEY = random_id.doc_key.b64_std
    ADMIN_PASSWORD          = random_password.admin.result
    REDIS_PASSWORD          = var.redis_auth_token
  })

  lifecycle {
    # Never rotate the document key by accident: existing documents become
    # unreadable.
    ignore_changes = [secret_string]
  }
}

resource "aws_secretsmanager_secret" "smtp" {
  name                    = "${var.project}/${var.environment}/smtp"
  description             = "SES SMTP credentials"
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.deletion_protection ? 7 : 0
}

resource "aws_secretsmanager_secret_version" "smtp" {
  secret_id = aws_secretsmanager_secret.smtp.id

  secret_string = jsonencode({
    SMTP_USERNAME = var.smtp_username
    SMTP_PASSWORD = var.smtp_password
  })
}

# Grafana (private, reached through the admin tunnel). A separate secret so it can
# be added to an existing deployment: the app secret above deliberately never
# changes after creation.
resource "aws_secretsmanager_secret" "grafana" {
  name                    = "${var.project}/${var.environment}/grafana"
  description             = "Grafana admin password"
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.deletion_protection ? 7 : 0
}

resource "aws_secretsmanager_secret_version" "grafana" {
  secret_id     = aws_secretsmanager_secret.grafana.id
  secret_string = jsonencode({ GRAFANA_ADMIN_PASSWORD = random_password.grafana_admin.result })
}
