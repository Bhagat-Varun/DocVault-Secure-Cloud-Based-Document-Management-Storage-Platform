output "cluster_id" {
  description = "ID of the ECS cluster."
  value       = aws_ecs_cluster.main.id
}

output "cluster_name" {
  description = "Name of the ECS cluster."
  value       = aws_ecs_cluster.main.name
}

output "namespace_id" {
  description = "ID of the Cloud Map private namespace."
  value       = aws_service_discovery_private_dns_namespace.main.id
}

output "namespace" {
  description = "Cloud Map private DNS namespace name."
  value       = aws_service_discovery_private_dns_namespace.main.name
}

output "service_names" {
  description = "Map of service name to ECS service name."
  value       = { for k, svc in aws_ecs_service.svc : k => svc.name }
}

output "discovery_service_arns" {
  description = "Map of service name to Cloud Map service ARN."
  value       = { for k, svc in aws_service_discovery_service.svc : k => svc.arn }
}
