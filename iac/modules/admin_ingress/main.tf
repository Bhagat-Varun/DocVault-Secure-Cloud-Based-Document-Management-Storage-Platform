# ---------------------------------------------------------------------------
# Public entry point for the two admin tools
#
#   https://admin.<domain>    -> admin-web  (nginx + admin SPA on :80)
#   https://grafana.<domain>  -> grafana    (dashboards on :3000)
#
# The API load balancer stays internal (only the API Gateway VPC link reaches
# it); this one is a second, separate load balancer in the public subnets so the
# admin console and Grafana can be opened from a browser without a tunnel.
#
# The AWS Certificate Manager certificate is NOT created here. DNS lives at
# GoDaddy, so the certificate is requested by hand and validated with records
# you add there (SETUP.md, step 13.2); Terraform only attaches the finished
# certificate to the listener. The whole module is instantiated only when both
# the domain and the certificate ARN are set, so there is never half a load
# balancer waiting for DNS.
# ---------------------------------------------------------------------------
locals {
  admin_fqdn   = "${var.admin_host}.${var.domain}"
  grafana_fqdn = "${var.grafana_host}.${var.domain}"
  tool_ports   = toset([tostring(var.admin_web_port), tostring(var.grafana_port)])
}

resource "aws_security_group" "admin_alb" {
  name        = "${var.name_prefix}-admin-alb"
  description = "Public load balancer of the admin console and Grafana"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "admin_alb_http" {
  for_each = toset(var.allowed_cidrs)

  security_group_id = aws_security_group.admin_alb.id
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}

resource "aws_vpc_security_group_ingress_rule" "admin_alb_https" {
  for_each = toset(var.allowed_cidrs)

  security_group_id = aws_security_group.admin_alb.id
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

# The load balancer may only talk to the tools, on their own ports.
resource "aws_vpc_security_group_egress_rule" "admin_alb_tools" {
  for_each = local.tool_ports

  security_group_id            = aws_security_group.admin_alb.id
  referenced_security_group_id = var.app_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = tonumber(each.value)
  to_port                      = tonumber(each.value)
}

# ... and the tools accept traffic only from this load balancer.
resource "aws_vpc_security_group_ingress_rule" "app_from_admin_alb" {
  for_each = local.tool_ports

  security_group_id            = var.app_security_group_id
  referenced_security_group_id = aws_security_group.admin_alb.id
  ip_protocol                  = "tcp"
  from_port                    = tonumber(each.value)
  to_port                      = tonumber(each.value)
}

resource "aws_lb" "admin" {
  name                       = "${var.name_prefix}-admin-alb"
  internal                   = false
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.admin_alb.id]
  subnets                    = var.public_subnet_ids
  drop_invalid_header_fields = true
  enable_deletion_protection = var.enable_deletion_protection
  idle_timeout               = 60

  lifecycle {
    # An ALB can only use a certificate from its own region. A us-east-1
    # certificate is for CloudFront and would fail here with a bare
    # "CertificateNotFound", so fail early with the actual reason.
    precondition {
      condition     = can(regex(":acm:${var.region}:", var.certificate_arn))
      error_message = "admin_ingress_certificate_arn must be an ACM certificate in ${var.region}. Certificates in us-east-1 only work with CloudFront."
    }
  }
}

resource "aws_lb_target_group" "admin_web" {
  name                 = "${var.project}-${var.environment}-admin-web"
  port                 = var.admin_web_port
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = var.vpc_id
  deregistration_delay = 30

  health_check {
    path                = "/healthz"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_lb_target_group" "grafana" {
  name                 = "${var.project}-${var.environment}-grafana"
  port                 = var.grafana_port
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = var.vpc_id
  deregistration_delay = 30

  health_check {
    # Grafana is baked with serve_from_sub_path = true, so even its health
    # endpoint lives under /grafana/.
    path                = "/grafana/api/health"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.admin.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn

  default_action {
    type = "fixed-response"

    fixed_response {
      content_type = "text/plain"
      message_body = "Not found"
      status_code  = "404"
    }
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.admin.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"

    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener_rule" "admin" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 10

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.admin_web.arn
  }

  condition {
    host_header {
      values = [local.admin_fqdn]
    }
  }
}

resource "aws_lb_listener_rule" "grafana" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 20

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.grafana.arn
  }

  condition {
    host_header {
      values = [local.grafana_fqdn]
    }
  }
}
