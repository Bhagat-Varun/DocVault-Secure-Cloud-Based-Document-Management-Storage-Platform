variable "name_prefix" {
  description = "Prefix for the tools, bastion role and tunnel policy names."
  type        = string
}

variable "project" {
  description = "Project name used in the log group paths and the SSM parameter ARN."
  type        = string
}

variable "environment" {
  description = "Environment label used in the log group paths and the SSM parameter ARN."
  type        = string
}

variable "region" {
  description = "Region used by the Grafana AWS_REGION and the tunnel policy ARNs."
  type        = string
}

variable "partition" {
  description = "AWS partition used in the managed policy and SSM document ARNs."
  type        = string
}

variable "account_id" {
  description = "Account ID used in the SSM parameter ARN."
  type        = string
}

variable "app_url" {
  description = "Public site origin that admin-web exposes as PUBLIC_APP_URL."
  type        = string
}

variable "namespace" {
  description = "Cloud Map private DNS namespace (admin-web upstream names)."
  type        = string
}

variable "namespace_id" {
  description = "Cloud Map namespace ID that the tools register in."
  type        = string
}

variable "discovery_names" {
  description = "Cloud Map record name per service and per private tool."
  type        = map(string)
}

variable "vpc_cidr" {
  description = "VPC CIDR; base address + 2 is the DNS resolver admin-web uses."
  type        = string
}

variable "subnet_ids" {
  description = "Private app subnets the tools and the bastion run in."
  type        = list(string)
}

variable "security_group_id" {
  description = "Security group of the tools."
  type        = string
}

variable "bastion_security_group_id" {
  description = "Security group of the bastion (no inbound rules)."
  type        = string
}

variable "cluster_id" {
  description = "ECS cluster that runs admin-web and Grafana."
  type        = string
}

variable "execution_role_arn" {
  description = "ARN of the shared task execution role."
  type        = string
}

variable "ecs_trust_policy_json" {
  description = "Trust policy for the Grafana task role."
  type        = string
}

variable "tools" {
  description = "Private containers (admin-web, grafana) and their sizing and port."
  type = map(object({
    cpu    = number
    memory = number
    port   = number
  }))
}

variable "image_base" {
  description = "Registry prefix of every image (account.dkr.ecr.region.amazonaws.com/project)."
  type        = string
}

variable "image_tag" {
  description = "Image tag of the FIRST deployment (CI repoints it afterwards)."
  type        = string
}

variable "log_retention_days" {
  description = "Retention of the tool log groups."
  type        = number
}

variable "grafana_secret_arn" {
  description = "ARN of the Grafana admin password secret."
  type        = string
}

variable "amp_query_url" {
  description = "Amazon Managed Prometheus endpoint that Grafana queries."
  type        = string
}

variable "grafana_root_url" {
  description = "Public address Grafana builds its links from (the tunnel URL or the public subdomain)."
  type        = string
}

variable "target_group_arns" {
  description = "Target groups per tool (admin-web, grafana) of the public admin load balancer. Empty = tunnel only."
  type        = map(string)
  default     = {}
}

variable "enable_bastion" {
  description = "Create the SSM tunnel instance. Without it the admin console is unreachable."
  type        = bool
}

variable "bastion_instance_type" {
  description = "Instance type of the tunnel host (t3.micro is free-tier eligible)."
  type        = string
}
