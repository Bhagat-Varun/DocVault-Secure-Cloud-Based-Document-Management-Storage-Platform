variable "name_prefix" {
  description = "Prefix for the API and VPC link names."
  type        = string
}

variable "project" {
  description = "Project name used in the access log group path."
  type        = string
}

variable "environment" {
  description = "Environment label used in the access log group path."
  type        = string
}

variable "subnet_ids" {
  description = "Private app subnets that host the VPC link ENIs."
  type        = list(string)
}

variable "security_group_id" {
  description = "Security group attached to the VPC link ENIs."
  type        = string
}

variable "alb_listener_arn" {
  description = "ARN of the ALB listener that every request is proxied to."
  type        = string
}

variable "log_retention_days" {
  description = "Retention of the access log group."
  type        = number
}

variable "throttle_rate" {
  description = "Steady-state request rate limit of the default stage."
  type        = number
}

variable "throttle_burst" {
  description = "Burst request limit of the default stage."
  type        = number
}
