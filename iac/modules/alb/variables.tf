variable "name_prefix" {
  description = "Prefix for the load balancer name (project-environment)."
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

variable "vpc_id" {
  description = "VPC of the target groups."
  type        = string
}

variable "subnet_ids" {
  description = "Private app subnets the ALB is created in."
  type        = list(string)
}

variable "security_group_id" {
  description = "Security group of the ALB."
  type        = string
}

variable "alb_port" {
  description = "Listener port of the internal load balancer (80, plain HTTP inside the VPC)."
  type        = number
}

variable "enable_deletion_protection" {
  description = "Protect the ALB from accidental deletion."
  type        = bool
}

variable "routes" {
  description = "Path rules: rule key to the target service and its path patterns."
  type = map(object({
    service = string
    paths   = list(string)
  }))
}

variable "lb_services" {
  description = "Services that need a target group (excludes the private admin-service)."
  type = map(object({
    cpu         = number
    memory      = number
    min         = number
    max         = number
    spot_weight = number
  }))
}
