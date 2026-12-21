output "vpc_id" {
  description = "ID of the VPC."
  value       = aws_vpc.main.id
}

output "vpc_cidr" {
  description = "CIDR block of the VPC (used for the DNS resolver and forwarded-IPs)."
  value       = aws_vpc.main.cidr_block
}

output "public_subnet_ids" {
  description = "Public subnet IDs (NAT gateway only)."
  value       = aws_subnet.public[*].id
}

output "app_subnet_ids" {
  description = "Private subnet IDs for ECS tasks and the internal ALB."
  value       = aws_subnet.app[*].id
}

output "data_subnet_ids" {
  description = "Private subnet IDs for Aurora and ElastiCache."
  value       = aws_subnet.data[*].id
}

output "nat_gateway_id" {
  description = "ID of the single NAT gateway."
  value       = aws_nat_gateway.main.id
}

output "flow_log_group_name" {
  description = "Name of the VPC flow log group."
  value       = aws_cloudwatch_log_group.flow.name
}
