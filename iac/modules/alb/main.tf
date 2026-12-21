# ------------------------------------------------------------ internal ALB
# The load balancer is internal: the only way in is the API Gateway VPC link,
# so it listens on plain HTTP inside the VPC. The public HTTPS certificate is
# issued and renewed by Amplify for your own domain (see SETUP.md, step 12).
resource "aws_lb" "internal" {
  name                       = "${var.name_prefix}-alb"
  internal                   = true
  load_balancer_type         = "application"
  security_groups            = [var.security_group_id]
  subnets                    = var.subnet_ids
  drop_invalid_header_fields = true
  enable_deletion_protection = var.enable_deletion_protection
  idle_timeout               = 60
}

resource "aws_lb_target_group" "svc" {
  for_each = var.lb_services

  name                 = "${var.project}-${var.environment}-${replace(each.key, "-service", "")}"
  port                 = 8000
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

resource "aws_lb_listener" "main" {
  load_balancer_arn = aws_lb.internal.arn
  port              = var.alb_port
  protocol          = "HTTP"

  default_action {
    type = "fixed-response"

    fixed_response {
      content_type = "application/json"
      message_body = "{\"detail\":\"Forbidden\"}"
      status_code  = "403"
    }
  }
}

# API Gateway is the only public entry point and the ALB is internal, so the
# path rules are enough: traffic can only arrive from the VPC link's security
# group.
resource "aws_lb_listener_rule" "public" {
  for_each     = var.routes
  listener_arn = aws_lb_listener.main.arn
  priority     = 100 + index(keys(var.routes), each.key)

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.svc[each.value.service].arn
  }

  condition {
    path_pattern {
      values = each.value.paths
    }
  }
}
