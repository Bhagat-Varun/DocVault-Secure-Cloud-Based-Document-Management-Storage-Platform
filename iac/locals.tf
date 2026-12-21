locals {
  prefix    = "${var.project}-${var.environment}"
  acct      = data.aws_caller_identity.me.account_id
  partition = data.aws_partition.p.partition

  # Name of the ECS cluster. It is deterministic, so staged modules (alarms)
  # can reference it before the compute module exists.
  cluster_name = "${local.prefix}-cluster"

  tags = merge(
    {
      Project     = var.project
      Environment = var.environment
      ManagedBy   = "terraform"
    },
    var.extra_tags,
  )

  # ALB path routing (mirrors the nginx gateway used in docker compose).
  # Chunks hold <=4 paths because an ALB rule allows 5 match values and one is
  # used for the origin-verification header.
  routes = {
    "user-a"   = { service = "user-service", paths = ["/api/auth*", "/api/contact*", "/api/vaults*", "/api/onboarding*"] }
    "user-b"   = { service = "user-service", paths = ["/api/dashboard*", "/api/security*", "/api/notifications*"] }
    "document" = { service = "document-service", paths = ["/api/documents*", "/api/shares*", "/api/teams*", "/api/public*"] }
    # Account deletion and its password check are served by document-service;
    # without this rule the browser reaches the ALB and gets 403.
    "document-b" = { service = "document-service", paths = ["/api/account*"] }
    "content"    = { service = "content-service", paths = ["/api/content*"] }
  }
  public_paths = flatten([for k, r in local.routes : r.paths])

  discovery_names = {
    "user-service"     = "user-api"
    "document-service" = "document-api"
    "content-service"  = "content-api"
    "admin-service"    = "admin-api"
    "admin-web"        = "admin-web"
    "grafana"          = "grafana"
  }

  # Services behind the internal ALB. admin-service is deliberately NOT here: it
  # is private and only reached by the admin-web container over Cloud Map DNS.
  lb_services = { for k, v in var.services : k => v if k != "admin-service" }

  namespace = "${var.project}-prod.internal"

  # ---- private admin tier (no public address unless admin_ingress_domain) ---
  tunnel_port = 8443
  tools = {
    "admin-web" = { cpu = 256, memory = 512, port = 80 }
    "grafana"   = { cpu = 512, memory = 1024, port = 3000 }
  }

  # The public admin load balancer exists only when a domain AND the ARN of the
  # hand-made ACM certificate are both given (SETUP.md, 13.2). Until then the two
  # tools stay reachable through the SSM tunnel alone.
  admin_ingress_enabled = (
    var.admin_ingress_domain != "" && var.admin_ingress_certificate_arn != ""
  )

  # Grafana always serves under /grafana/ (serve_from_sub_path), so the tunnel
  # and the public subdomain share one path.
  grafana_root_url = (
    local.admin_ingress_enabled
    ? "https://grafana.${var.admin_ingress_domain}/grafana/"
    : "http://localhost:${local.tunnel_port}/grafana/"
  )

  # Port of the internal ALB listener. The load balancer is internal and only
  # reachable through the API Gateway VPC link, so it talks plain HTTP: the
  # traffic never leaves AWS's private network. The public certificate is
  # issued by Amplify for your domain (see SETUP.md, step 12).
  alb_port = 80

  # Mail sender: an address that belongs to the SES identity you verified by
  # hand. Until you do that it falls back to the admin login address.
  ses_from      = var.ses_from_email != "" ? var.ses_from_email : var.admin_email
  support_email = var.support_email != "" ? var.support_email : local.ses_from
}
