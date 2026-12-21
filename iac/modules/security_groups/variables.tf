variable "name_prefix" {
  description = "Prefix for every security group name (project-environment)."
  type        = string
}

variable "vpc_id" {
  description = "VPC that holds all security groups."
  type        = string
}

variable "alb_port" {
  description = "Internal ALB listener port (80 without a domain, 443 with one)."
  type        = number
}
