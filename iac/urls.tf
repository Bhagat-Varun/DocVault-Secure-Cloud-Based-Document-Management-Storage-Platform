# CI and the ops scripts read these from SSM, so nothing in GitHub has to be
# edited when you add (or change) a custom domain later.
resource "aws_ssm_parameter" "app_url" {
  name  = "/${var.project}/${var.environment}/urls/app"
  type  = "String"
  value = local.app_url
}

resource "aws_ssm_parameter" "bastion" {
  count = var.enable_bastion ? 1 : 0

  name  = "/${var.project}/${var.environment}/admin/bastion-instance-id"
  type  = "String"
  value = module.admin_access.bastion_instance_id
}

resource "aws_ssm_parameter" "admin_host" {
  name  = "/${var.project}/${var.environment}/admin/remote-host"
  type  = "String"
  value = "admin-web.${local.namespace}"
}
