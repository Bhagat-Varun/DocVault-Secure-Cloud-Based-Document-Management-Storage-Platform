output "alb_arn" {
  description = "ARN of the internal application load balancer."
  value       = aws_lb.internal.arn
}

output "alb_dns_name" {
  description = "DNS name of the internal ALB (only resolves inside the VPC)."
  value       = aws_lb.internal.dns_name
}

output "alb_arn_suffix" {
  description = "arn_suffix of the ALB (CloudWatch alarm dimension)."
  value       = aws_lb.internal.arn_suffix
}

output "listener_arn" {
  description = "ARN of the listener that the API Gateway integration targets."
  value       = aws_lb_listener.main.arn
}

output "target_group_arns" {
  description = "Map of service name to target group ARN."
  value       = { for k, tg in aws_lb_target_group.svc : k => tg.arn }
}

output "target_group_arn_suffixes" {
  description = "Map of service name to target group arn_suffix (alarm dimension)."
  value       = { for k, tg in aws_lb_target_group.svc : k => tg.arn_suffix }
}
