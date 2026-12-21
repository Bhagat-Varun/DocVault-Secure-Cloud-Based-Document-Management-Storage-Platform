output "admin_alb_dns_name" {
  description = "DNS name of the public admin load balancer: the CNAME target for admin.<domain> and grafana.<domain>."
  value       = aws_lb.admin.dns_name
}

output "admin_alb_zone_id" {
  description = "Hosted zone id of the load balancer (only needed for Route 53 alias records)."
  value       = aws_lb.admin.zone_id
}

output "hostnames" {
  description = "Host headers the load balancer serves."
  value       = [local.admin_fqdn, local.grafana_fqdn]
}

output "certificate_arn" {
  description = "ARN of the hand-made ACM certificate attached to the listener."
  value       = var.certificate_arn
}

output "admin_web_target_group_arn" {
  description = "Target group that receives admin.<domain>."
  value       = aws_lb_target_group.admin_web.arn
}

output "grafana_target_group_arn" {
  description = "Target group that receives grafana.<domain>."
  value       = aws_lb_target_group.grafana.arn
}
