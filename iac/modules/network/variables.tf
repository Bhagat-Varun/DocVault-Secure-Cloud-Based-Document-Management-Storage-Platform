variable "name_prefix" {
  description = "Prefix for every network resource name (project-environment)."
  type        = string
}

variable "project" {
  description = "Project name used in log group paths."
  type        = string
}

variable "environment" {
  description = "Environment label used in log group paths."
  type        = string
}

variable "vpc_cidr" {
  description = "CIDR block of the VPC."
  type        = string
}

variable "availability_zones" {
  description = "Availability zones that receive one public, app and data subnet each."
  type        = list(string)

  validation {
    condition     = length(var.availability_zones) >= 2
    error_message = "At least two availability zones are required for a multi-AZ stack."
  }
}

variable "log_retention_days" {
  description = "Retention of the VPC flow log group."
  type        = number
}
