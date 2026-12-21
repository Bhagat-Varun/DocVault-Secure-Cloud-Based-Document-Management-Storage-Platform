output "execution_role_arn" {
  description = "ARN of the shared ECS task execution role."
  value       = aws_iam_role.execution.arn
}

output "task_role_arns" {
  description = "Map of service name to its task role ARN."
  value       = { for k, role in aws_iam_role.task : k => role.arn }
}

output "ecs_trust_policy_json" {
  description = "Trust policy that lets ecs-tasks.amazonaws.com assume a role in this account."
  value       = data.aws_iam_policy_document.ecs_trust.json
}
