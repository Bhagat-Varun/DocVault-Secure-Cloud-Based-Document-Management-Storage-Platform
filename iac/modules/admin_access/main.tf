# =============================================================================
# Private admin tier
#   admin-web  : nginx serving the admin SPA; proxies /api/admin/ to admin-service
#                and /grafana/ to Grafana. No load balancer, no public address.
#   grafana    : dashboards on top of Amazon Managed Prometheus (private).
#   bastion    : tiny EC2 with NO inbound access, only the SSM tunnel endpoint.
# Admins either open one local port (../scripts/admin-tunnel.sh) and browse
# http://localhost:8443, or reach the same containers through the public admin
# load balancer (modules/admin_ingress) on admin.<domain> and grafana.<domain>.
# =============================================================================
locals {
  # Per-tool container settings. An object (not a conditional) because the two
  # tools have different attributes, which Terraform will not unify in a ?:
  # expression.
  tool_extra = {
    "admin-web" = {
      environment = [
        { name = "PUBLIC_APP_URL", value = var.app_url },
        { name = "ADMIN_UPSTREAM", value = "http://admin-api.${var.namespace}:8000" },
        { name = "GRAFANA_UPSTREAM", value = "http://grafana.${var.namespace}:3000" },
        # The VPC DNS resolver (base address + 2) resolves the Cloud Map names.
        { name = "NGINX_RESOLVER", value = cidrhost(var.vpc_cidr, 2) },
      ]
      healthCheck = {
        command     = ["CMD-SHELL", "wget -qO- http://127.0.0.1/healthz || exit 1"]
        interval    = 15
        timeout     = 5
        retries     = 3
        startPeriod = 20
      }
    }
    "grafana" = {
      environment = [
        { name = "GF_SERVER_ROOT_URL", value = var.grafana_root_url },
        { name = "GF_SERVER_SERVE_FROM_SUB_PATH", value = "true" },
        { name = "GF_SECURITY_ADMIN_USER", value = "admin" },
        { name = "GF_USERS_ALLOW_SIGN_UP", value = "false" },
        { name = "GF_AUTH_ANONYMOUS_ENABLED", value = "false" },
        { name = "GF_AUTH_SIGV4_AUTH_ENABLED", value = "true" },
        { name = "GF_ANALYTICS_REPORTING_ENABLED", value = "false" },
        { name = "GF_ANALYTICS_CHECK_FOR_UPDATES", value = "false" },
        { name = "GF_PLUGINS_PLUGIN_ADMIN_ENABLED", value = "false" },
        { name = "AWS_REGION", value = var.region },
        { name = "AMP_QUERY_URL", value = var.amp_query_url },
      ]
      secrets = [
        { name = "GF_SECURITY_ADMIN_PASSWORD", valueFrom = "${var.grafana_secret_arn}:GRAFANA_ADMIN_PASSWORD::" },
      ]
      healthCheck = {
        command     = ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/grafana/api/health || exit 1"]
        interval    = 15
        timeout     = 5
        retries     = 5
        startPeriod = 40
      }
    }
  }
}

resource "aws_cloudwatch_log_group" "tools" {
  for_each          = var.tools
  name              = "/${var.project}/${var.environment}/${each.key}"
  retention_in_days = var.log_retention_days
}

resource "aws_service_discovery_service" "tools" {
  for_each = var.tools

  name = var.discovery_names[each.key]

  dns_config {
    namespace_id   = var.namespace_id
    routing_policy = "MULTIVALUE"

    dns_records {
      type = "A"
      ttl  = 10
    }
  }

  health_check_custom_config {
    failure_threshold = 1
  }
}

# ---- Grafana may only READ metrics
resource "aws_iam_role" "grafana_task" {
  name               = "${var.name_prefix}-grafana-task"
  assume_role_policy = var.ecs_trust_policy_json
}

resource "aws_iam_role_policy" "grafana_task" {
  role = aws_iam_role.grafana_task.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # Amazon Managed Prometheus: the app/service dashboard.
        Effect = "Allow"
        Action = [
          "aps:QueryMetrics",
          "aps:GetSeries",
          "aps:GetLabels",
          "aps:GetMetricMetadata",
          "aps:ListWorkspaces",
          "aps:DescribeWorkspace",
        ]
        Resource = "*"
      },
      {
        # CloudWatch: the ECS container dashboard (Container Insights CPU,
        # memory, ephemeral disk and network plus the AWS/ECS service metrics).
        # Read-only, and GetMetricData is enough for every panel; the extra
        # describe actions keep the picker and the alarm annotations working.
        Effect = "Allow"
        Action = [
          "cloudwatch:GetMetricData",
          "cloudwatch:GetMetricStatistics",
          "cloudwatch:ListMetrics",
          "cloudwatch:DescribeAlarms",
          "cloudwatch:DescribeAlarmsForMetric",
          "cloudwatch:DescribeAlarmHistory",
          "cloudwatch:ListTagsForResource",
        ]
        Resource = "*"
      }
    ]
  })
}

resource "aws_ecs_task_definition" "tools" {
  for_each = var.tools

  family                   = "${var.name_prefix}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = each.value.cpu
  memory                   = each.value.memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = each.key == "grafana" ? aws_iam_role.grafana_task.arn : null

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([
    merge(
      {
        name         = "app"
        image        = "${var.image_base}/${each.key}:${var.image_tag}"
        essential    = true
        portMappings = [{ containerPort = each.value.port, protocol = "tcp" }]
        stopTimeout  = 30
        logConfiguration = {
          logDriver = "awslogs"
          options = {
            awslogs-group         = aws_cloudwatch_log_group.tools[each.key].name
            awslogs-region        = var.region
            awslogs-stream-prefix = "app"
          }
        }
      },
      local.tool_extra[each.key],
    )
  ])
}

resource "aws_ecs_service" "tools" {
  for_each = var.tools

  name            = each.key
  cluster         = var.cluster_id
  task_definition = aws_ecs_task_definition.tools[each.key].arn
  desired_count   = 1

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  propagate_tags                     = "SERVICE"

  capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
  }

  network_configuration {
    subnets          = var.subnet_ids
    security_groups  = [var.security_group_id]
    assign_public_ip = false
  }

  service_registries {
    registry_arn = aws_service_discovery_service.tools[each.key].arn
  }

  # Only present when the public admin load balancer exists (admin_ingress).
  # The load balancer registers the task IP itself, so "ip" target groups need
  # this block on the service rather than an explicit attachment.
  dynamic "load_balancer" {
    for_each = contains(keys(var.target_group_arns), each.key) ? [1] : []
    content {
      target_group_arn = var.target_group_arns[each.key]
      container_name   = "app"
      container_port   = each.value.port
    }
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  lifecycle {
    ignore_changes = [task_definition]
  }
}

# ---- bastion: SSM tunnel endpoint only
# x86_64 + t3.micro: the free-tier eligible combination. An ARM AMI (t4g.*) or a
# larger type is rejected on a new/free AWS account, which used to stop the whole
# apply before the rest of the stack existed.
data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

data "aws_iam_policy_document" "ec2_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "bastion" {
  name               = "${var.name_prefix}-bastion"
  assume_role_policy = data.aws_iam_policy_document.ec2_trust.json
}

resource "aws_iam_role_policy_attachment" "bastion_ssm" {
  role       = aws_iam_role.bastion.name
  policy_arn = "arn:${var.partition}:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "bastion" {
  name = "${var.name_prefix}-bastion"
  role = aws_iam_role.bastion.name
}

resource "aws_instance" "bastion" {
  count = var.enable_bastion ? 1 : 0

  ami                    = data.aws_ssm_parameter.al2023.value
  instance_type          = var.bastion_instance_type
  subnet_id              = var.subnet_ids[0]
  vpc_security_group_ids = [var.bastion_security_group_id]
  iam_instance_profile   = aws_iam_instance_profile.bastion.name

  metadata_options {
    http_tokens   = "required" # IMDSv2 only
    http_endpoint = "enabled"
  }

  root_block_device {
    encrypted   = true
    volume_type = "gp3"
    volume_size = 8
  }

  tags = { Name = "${var.name_prefix}-bastion" }

  lifecycle {
    ignore_changes = [ami]
  }

  # The SSM agent can only register once the NAT gateway route exists. The
  # module call declares `depends_on = [module.network]` in the root stack so
  # this instance waits for the NAT route, exactly like the single-file stack
  # did.
}

# ---- who may open the tunnel (attach to admins' IAM users/roles)
resource "aws_iam_policy" "admin_tunnel" {
  name        = "${var.name_prefix}-admin-tunnel"
  description = "Open the private admin-console tunnel through the bastion"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = ["ssm:StartSession"]
        Resource = concat(
          var.enable_bastion ? [aws_instance.bastion[0].arn] : [],
          ["arn:${var.partition}:ssm:${var.region}::document/AWS-StartPortForwardingSessionToRemoteHost"],
        )
      },
      {
        Effect   = "Allow"
        Action   = ["ssm:TerminateSession", "ssm:ResumeSession"]
        Resource = "arn:${var.partition}:ssm:*:*:session/$${aws:username}-*"
      },
      {
        Effect   = "Allow"
        Action   = ["ssm:GetParameter"]
        Resource = "arn:${var.partition}:ssm:${var.region}:${var.account_id}:parameter/${var.project}/${var.environment}/admin/*"
      },
    ]
  })
}
