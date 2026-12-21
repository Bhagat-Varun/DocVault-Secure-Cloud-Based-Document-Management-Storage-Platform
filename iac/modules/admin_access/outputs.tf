output "admin_web_service_name" {
  description = "ECS service name of the private admin console."
  value       = aws_ecs_service.tools["admin-web"].name
}

output "grafana_service_name" {
  description = "ECS service name of the private Grafana."
  value       = aws_ecs_service.tools["grafana"].name
}

output "bastion_instance_id" {
  description = "ID of the SSM tunnel instance (null when enable_bastion = false)."
  value       = try(aws_instance.bastion[0].id, null)
}

output "admin_tunnel_policy_arn" {
  description = "ARN of the IAM policy that allows opening the admin tunnel."
  value       = aws_iam_policy.admin_tunnel.arn
}
