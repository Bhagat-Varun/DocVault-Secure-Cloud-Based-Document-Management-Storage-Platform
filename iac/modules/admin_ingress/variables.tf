variable "name_prefix" {
  description = "Prefix for the load balancer, target groups and security group names."
  type        = string
}

variable "project" {
  description = "Project name used in the target group names."
  type        = string
}

variable "environment" {
  description = "Environment label used in the target group names."
  type        = string
}

variable "region" {
  description = "Region of the load balancer; the ACM certificate must be in the same one."
  type        = string
}

variable "vpc_id" {
  description = "VPC that holds the load balancer and the tool security groups."
  type        = string
}

variable "public_subnet_ids" {
  description = "Public subnets (internet gateway route) the load balancer sits in."
  type        = list(string)
}

variable "app_security_group_id" {
  description = "Security group of the ECS tools; the load balancer may reach it on the tool ports."
  type        = string
}

variable "domain" {
  description = "Apex domain the subdomains are cut from, e.g. example.com."
  type        = string
}

variable "certificate_arn" {
  description = "ARN of the hand-made ACM certificate covering the subdomains (same region as the load balancer)."
  type        = string
}

variable "admin_host" {
  description = "Subdomain label of the admin console."
  type        = string
  default     = "admin"
}

variable "grafana_host" {
  description = "Subdomain label of the Grafana dashboard."
  type        = string
  default     = "grafana"
}

variable "admin_web_port" {
  description = "Container port of admin-web (nginx)."
  type        = number
  default     = 80
}

variable "grafana_port" {
  description = "Container port of Grafana."
  type        = number
  default     = 3000
}

variable "allowed_cidrs" {
  description = "IPv4 ranges allowed to reach the admin console and Grafana. Narrow this to your own address."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "enable_deletion_protection" {
  description = "Protect the load balancer from accidental deletion."
  type        = bool
  default     = false
}
