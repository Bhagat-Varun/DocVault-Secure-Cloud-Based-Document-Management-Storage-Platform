variable "name_prefix" {
  description = "Prefix for every alarm name (project-environment)."
  type        = string
}

variable "alarm_topic_arn" {
  description = "ARN of the SNS topic that receives every alarm."
  type        = string
}

variable "alb_arn_suffix" {
  description = "arn_suffix of the internal ALB."
  type        = string
}

variable "target_group_arn_suffixes" {
  description = "Map of service name to target group arn_suffix."
  type        = map(string)
}

variable "cluster_name" {
  description = "ECS cluster name (alarm dimension)."
  type        = string
}

variable "services" {
  description = "API services that get a CPU alarm."
  type = map(object({
    cpu         = number
    memory      = number
    min         = number
    max         = number
    spot_weight = number
  }))
}

variable "lb_services" {
  description = "Services behind the ALB that get the 5xx and unhealthy-host alarms."
  type = map(object({
    cpu         = number
    memory      = number
    min         = number
    max         = number
    spot_weight = number
  }))
}

variable "db_cluster_identifier" {
  description = "Aurora cluster identifier (alarm dimension)."
  type        = string
}

variable "redis_replication_group_id" {
  description = "ElastiCache replication group ID (alarm dimension)."
  type        = string
}

variable "apigw_api_id" {
  description = "HTTP API ID (alarm dimension)."
  type        = string
}
