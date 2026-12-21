variable "project" {
  type    = string
  default = "docvault"
}
variable "environment" {
  type    = string
  default = "prod"
}
variable "region" {
  type    = string
  default = "ap-south-1"
}
variable "dr_region" {
  type    = string
  default = "ap-southeast-1"
}
variable "enable_dr" {
  type        = bool
  default     = false
  description = "Aurora Global Database secondary + S3 replication in dr_region. Needs db.r*/x* instance classes."
}

# ---- your own domain (attached by hand in the Amplify console) --------------
# The domain is registered at GoDaddy and its DNS stays there, so no Route 53
# hosted zone exists and Terraform does not touch it. You connect it to the
# Amplify app once, in the console (SETUP.md, step 12). The only thing Terraform
# needs is the public address, so emails and links point at the real site.
variable "app_public_url" {
  type        = string
  default     = ""
  description = "Public site address used in emails and links, e.g. https://www.example.com. Empty = the Amplify branch URL."

  # This value becomes FRONTEND_BASE_URL (email links), CORS_ORIGINS and the
  # links in the admin console, so a missing scheme or a trailing path breaks
  # every one of them at once. Reject it here instead of after an apply.
  validation {
    condition = (
      var.app_public_url == "" ||
      can(regex("^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{2,5})?/?$", var.app_public_url))
    )
    error_message = "app_public_url must be a full origin including the scheme, e.g. https://www.example.com (no path, no trailing slash needed). Leave it empty to use the Amplify URL."
  }
}
variable "ses_from_email" {
  type        = string
  default     = ""
  description = "Sender address (an SES-verified identity created by hand), e.g. no-reply@example.com. Defaults to admin_email."
}
variable "support_email" {
  type        = string
  default     = ""
  description = "Reply-to / support address shown to users. Defaults to ses_from_email."
}
variable "alarm_email" { type = string }

variable "vpc_cidr" {
  type    = string
  default = "10.20.0.0/16"
}
variable "availability_zones" {
  type    = list(string)
  default = ["ap-south-1a", "ap-south-1b"]
}

# --- data tier
variable "aurora_engine_version" {
  type        = string
  default     = "8.0.mysql_aurora.3.14.0"
  description = "Check: aws rds describe-db-engine-versions --engine aurora-mysql --query 'DBEngineVersions[].EngineVersion'"
}
variable "db_instance_class" {
  type    = string
  default = "db.r6g.large"
}
variable "db_instance_count" {
  type    = number
  default = 2
}
variable "db_name" {
  type    = string
  default = "docvault"
}
variable "redis_node_type" {
  type = string
  # Same 0.5 GiB as cache.t4g.micro, which frequently reports "does not have
  # sufficient capacity" for ap-south-1a/1b and leaves the replication group in
  # create-failed. cache.t3.micro (x86) has capacity in both AZs.
  default = "cache.t3.micro"
}

# --- compute
variable "image_tag" {
  type        = string
  description = "Image tag for the FIRST deployment (git sha pushed by scripts/bootstrap-images.sh). CI manages it afterwards."
}
variable "services" {
  type = map(object({
    cpu         = number
    memory      = number
    min         = number
    max         = number
    spot_weight = number
  }))
  # One task per service is enough while the stack is idle, and ECS adds another
  # task as soon as the average CPU passes 70% (see modules/ecs), up to 4 per
  # service. Spot capacity comes first for the API services; admin-service is
  # on-demand only because its single task must not be reclaimed.
  default = {
    "user-service"     = { cpu = 512, memory = 1024, min = 1, max = 4, spot_weight = 1 }
    "document-service" = { cpu = 1024, memory = 2048, min = 1, max = 4, spot_weight = 1 }
    "content-service"  = { cpu = 256, memory = 512, min = 1, max = 4, spot_weight = 2 }
    "admin-service"    = { cpu = 256, memory = 512, min = 1, max = 4, spot_weight = 0 }
  }
}
variable "max_upload_mb" {
  type        = number
  default     = 9
  description = "API Gateway HTTP APIs cap request/response payloads at 10 MB, so keep this at 9 or lower."
}
variable "enable_ecs_exec" {
  type    = bool
  default = false
}
variable "enable_deletion_protection" {
  type        = bool
  default     = false
  description = <<-EOT
    false (default while testing) keeps `terraform destroy` clean: the ALB and Aurora cluster
    have no deletion protection, Aurora takes no final snapshot, secrets are deleted
    immediately instead of waiting out a recovery window, and S3/ECR wipe their contents.
    Set true for a production account: protects the ALB and database from accidental deletion,
    takes a final DB snapshot, and keeps deleted secrets recoverable for 7 days.
  EOT
}
variable "log_retention_days" {
  type    = number
  default = 90
}

# --- edge / ops
variable "api_throttle_rate" {
  type    = number
  default = 200
}
variable "api_throttle_burst" {
  type    = number
  default = 400
}

# --- email
# SES is created by hand (SETUP.md, step 5). These two values are the SMTP
# username and password AWS shows once, for the SMTP user of that identity.
# Empty = the app starts without email and logs every message instead, which is
# fine for a first look but not for sign-in codes.
variable "smtp_username" {
  type        = string
  default     = ""
  description = "SES SMTP username (the IAM access key id of the SES SMTP user)."
}
variable "smtp_password" {
  type        = string
  default     = ""
  sensitive   = true
  description = "SES SMTP password shown next to the username when the SMTP user is created."
}
variable "admin_email" {
  type        = string
  description = "Email of the first admin account created on first boot."
}
variable "trusted_proxy_hops" {
  type        = number
  default     = 3
  description = "Proxies appending to X-Forwarded-For: Amplify (CloudFront), API Gateway, ALB."
}

# ---- admin console + Grafana on their own subdomains -----------------------
# The load balancer is created only when BOTH values below are set: the apex
# domain and the ARN of a certificate you requested by hand in ACM (SETUP.md,
# 13.2). Nothing here requests, validates or renews a certificate - the domain's
# DNS is at GoDaddy.
variable "admin_ingress_domain" {
  type        = string
  default     = ""
  description = "Apex domain for admin.<domain> and grafana.<domain>, e.g. example.com. Empty = no public admin load balancer."

  # The module builds "${host}.${domain}" and matches it against the Host
  # header, so a scheme or a trailing slash here creates a host that can never
  # match. Catch it at plan time.
  validation {
    condition = (
      var.admin_ingress_domain == "" ||
      can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", var.admin_ingress_domain))
    )
    error_message = "admin_ingress_domain must be the apex domain only, e.g. example.com - no https://, no trailing slash, no admin. prefix."
  }
}
variable "admin_ingress_certificate_arn" {
  type        = string
  default     = ""
  description = <<-EOT
    ARN of the hand-made ACM certificate for admin.<domain> / grafana.<domain>, e.g.
    arn:aws:acm:ap-south-1:123456789012:certificate/xxxxxxxx-.... It must be in `region`:
    an ALB cannot use a certificate from another region (us-east-1 certificates are for CloudFront).
    Empty = no public admin load balancer, tools reachable through the SSM tunnel only.
  EOT

  validation {
    condition     = var.admin_ingress_certificate_arn == "" || can(regex("^arn:aws[a-z-]*:acm:[a-z0-9-]+:[0-9]{12}:certificate/[A-Za-z0-9-]+$", var.admin_ingress_certificate_arn))
    error_message = "Paste the certificate ARN exactly as ACM shows it: arn:aws:acm:ap-south-1:<account-id>:certificate/<uuid>. Leave it empty to disable the public admin load balancer."
  }
}
variable "admin_ingress_allowed_cidrs" {
  type        = list(string)
  default     = ["0.0.0.0/0"]
  description = "IPv4 ranges allowed to reach admin.<domain> and grafana.<domain>. Narrow this to your own IP for a private console."
}

variable "enable_bastion" {
  type        = bool
  default     = true
  description = "Tiny private EC2 that hosts the SSM tunnel to the admin console and Grafana. Can be false once admin_ingress_domain is set (the public admin load balancer is then the only door); without either, the admin console is unreachable."
}
variable "bastion_instance_type" {
  type        = string
  default     = "t3.micro"
  description = "Tiny private EC2 used only as the SSM tunnel endpoint. t3.micro is free-tier eligible; larger/ARM types need a paid account."
}

# ---- CI identity (GitHub Actions) --------------------------------------------
variable "create_ci_iam_user" {
  type        = bool
  default     = false
  description = "Create the least-privilege IAM user for GitHub Actions static credentials."
}
variable "ci_iam_user_name" {
  type    = string
  default = "docvault-github-ci"
}
variable "ci_policy_arn" {
  type        = string
  default     = null
  description = "Reuse an existing CI policy ARN instead of creating one."
}
variable "create_ci_access_key" {
  type    = bool
  default = false
}
variable "enable_github_oidc" {
  type    = bool
  default = false
}
variable "create_oidc_provider" {
  type    = bool
  default = true
}
variable "github_org" {
  type    = string
  default = "AryanV5314"
}
variable "github_repo" {
  type    = string
  default = "DocVault"
}
variable "github_branches" {
  type    = list(string)
  default = ["main"]
}
variable "extra_tags" {
  type    = map(string)
  default = {}
}
