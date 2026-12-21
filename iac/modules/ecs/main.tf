resource "aws_ecs_cluster" "main" {
  name = "${var.name_prefix}-cluster"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]
}

# Cloud Map namespace and one service per API service (plus the private tools,
# which the admin-access module registers in the same namespace).
resource "aws_service_discovery_private_dns_namespace" "main" {
  name = var.namespace
  vpc  = var.vpc_id
}

resource "aws_service_discovery_service" "svc" {
  for_each = var.services

  name = var.discovery_names[each.key]

  dns_config {
    namespace_id   = aws_service_discovery_private_dns_namespace.main.id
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

resource "aws_cloudwatch_log_group" "svc" {
  for_each          = var.services
  name              = "/${var.project}/${var.environment}/${each.key}"
  retention_in_days = var.log_retention_days
}

locals {
  db_host = var.database_endpoint

  common_env = {
    APP_ENV         = "production"
    AWS_REGION      = var.region
    S3_REGION       = var.region
    STORAGE_BACKEND = "s3"
    S3_BUCKET       = var.documents_bucket
    S3_KMS_KEY_ID   = var.docs_key_arn
    DATABASE_HOST   = local.db_host
    DATABASE_PORT   = "3306"
    DATABASE_NAME   = var.database_name

    # The services run as the cluster's master user from the RDS-managed secret
    # (see svc_secrets) and create any missing table themselves on first boot;
    # there is no separate migration task and no second database user to keep in
    # sync.
    DATABASE_USER           = "dbadmin"
    DATABASE_SSL_CA         = "/etc/ssl/rds/global-bundle.pem"
    REDIS_HOST              = var.redis_host
    REDIS_PORT              = "6379"
    REDIS_TLS               = "true"
    REDIS_CACHE_TTL_SECONDS = "30"
    FRONTEND_BASE_URL       = var.app_url
    SUPPORT_EMAIL           = var.support_email
    SESSION_COOKIE_SECURE   = "true"
    SESSION_COOKIE_SAMESITE = "lax"
    REQUIRE_CSRF_HEADER     = "true"
    HSTS_ENABLED            = "true"
    TRUSTED_PROXY_HOPS      = tostring(var.trusted_proxy_hops)
    FORWARDED_ALLOW_IPS     = var.vpc_cidr
    UVICORN_WORKERS         = "2"
    EMAIL_PROVIDER          = "ses"
    SMTP_HOST               = "email-smtp.${var.region}.amazonaws.com"
    SMTP_PORT               = "587"
    SMTP_USE_TLS            = "true"
    SMTP_FROM_EMAIL         = var.ses_from
    SMTP_FROM_NAME          = "DocVault"
  }

  # per-service extras
  svc_env = {
    "user-service" = {
      CORS_ORIGINS       = var.app_url
      AVATAR_BACKEND     = "s3"
      LOGIN_OTP_REQUIRED = "true"
    }
    "document-service" = {
      CORS_ORIGINS                = var.app_url
      MAX_UPLOAD_MB               = tostring(var.max_upload_mb)
      DOCUMENT_VERSIONING_ENABLED = "true"
      EXPIRY_REMINDERS_ENABLED    = "true"
      REMINDER_CHECK_SECONDS      = "3600"
    }
    "content-service" = {
      CORS_ORIGINS = var.app_url
    }
    "admin-service" = {
      CORS_ORIGINS = var.app_url
      # admin-web (nginx) is the only caller and sets X-Forwarded-For itself:
      # one hop.
      TRUSTED_PROXY_HOPS       = "1"
      ADMIN_EMAIL              = var.admin_email
      ADMIN_CONSOLE_URL        = var.admin_console_url
      JWT_ISSUER               = "docvault-admin-api"
      SESSION_COOKIE_NAME      = "dv_admin_session"
      SERVICE_DISCOVERY_DOMAIN = var.namespace
    }
  }

  # secrets: ECS injects them from Secrets Manager at start (never in the task
  # definition).
  app_secret  = var.app_secret_arn
  db_pass     = "${var.database_master_secret_arn}:password::"
  smtp_secret = var.smtp_secret_arn

  svc_secrets = {
    "user-service" = [
      { name = "JWT_SECRET", valueFrom = "${local.app_secret}:JWT_SECRET::" },
      { name = "REDIS_PASSWORD", valueFrom = "${local.app_secret}:REDIS_PASSWORD::" },
      { name = "DATABASE_PASSWORD", valueFrom = local.db_pass },
      { name = "SMTP_USERNAME", valueFrom = "${local.smtp_secret}:SMTP_USERNAME::" },
      { name = "SMTP_PASSWORD", valueFrom = "${local.smtp_secret}:SMTP_PASSWORD::" },
    ]
    "document-service" = [
      { name = "JWT_SECRET", valueFrom = "${local.app_secret}:JWT_SECRET::" },
      { name = "DOCUMENT_ENCRYPTION_KEY", valueFrom = "${local.app_secret}:DOCUMENT_ENCRYPTION_KEY::" },
      { name = "REDIS_PASSWORD", valueFrom = "${local.app_secret}:REDIS_PASSWORD::" },
      { name = "DATABASE_PASSWORD", valueFrom = local.db_pass },
      { name = "SMTP_USERNAME", valueFrom = "${local.smtp_secret}:SMTP_USERNAME::" },
      { name = "SMTP_PASSWORD", valueFrom = "${local.smtp_secret}:SMTP_PASSWORD::" },
    ]
    "content-service" = [
      { name = "JWT_SECRET", valueFrom = "${local.app_secret}:JWT_SECRET::" },
      { name = "REDIS_PASSWORD", valueFrom = "${local.app_secret}:REDIS_PASSWORD::" },
      { name = "DATABASE_PASSWORD", valueFrom = local.db_pass },
    ]
    "admin-service" = [
      { name = "JWT_SECRET", valueFrom = "${local.app_secret}:JWT_SECRET::" },
      { name = "ADMIN_PASSWORD", valueFrom = "${local.app_secret}:ADMIN_PASSWORD::" },
      { name = "REDIS_PASSWORD", valueFrom = "${local.app_secret}:REDIS_PASSWORD::" },
      { name = "DATABASE_PASSWORD", valueFrom = local.db_pass },
      { name = "SMTP_USERNAME", valueFrom = "${local.smtp_secret}:SMTP_USERNAME::" },
      { name = "SMTP_PASSWORD", valueFrom = "${local.smtp_secret}:SMTP_PASSWORD::" },
    ]
  }
}

resource "aws_ecs_task_definition" "svc" {
  for_each = var.services

  family                   = "${var.name_prefix}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = each.value.cpu
  memory                   = each.value.memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.task_role_arns[each.key]

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([
    {
      name            = "app"
      image           = "${var.image_base}/${each.key}:${var.image_tag}"
      essential       = true
      portMappings    = [{ containerPort = 8000, protocol = "tcp" }]
      environment     = [for k, v in merge(local.common_env, local.svc_env[each.key], { SERVICE_NAME = each.key }) : { name = k, value = v }]
      secrets         = local.svc_secrets[each.key]
      stopTimeout     = 30
      linuxParameters = { initProcessEnabled = true }

      healthCheck = {
        command     = ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=2)"]
        interval    = 15
        timeout     = 5
        retries     = 3
        startPeriod = 45
      }

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.svc[each.key].name
          awslogs-region        = var.region
          awslogs-stream-prefix = "app"
        }
      }
    },
    {
      name  = "prometheus"
      image = "${var.image_base}/prometheus:${var.image_tag}"

      # Metrics trouble must never take the API down.
      essential         = false
      memoryReservation = 64

      environment = [
        { name = "AMP_REMOTE_WRITE_URL", value = "${var.amp_endpoint}api/v1/remote_write" },
        { name = "AWS_REGION", value = var.region },
        { name = "SERVICE_NAME", value = each.key },
        { name = "ENVIRONMENT", value = var.environment },
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.svc[each.key].name
          awslogs-region        = var.region
          awslogs-stream-prefix = "prometheus"
        }
      }
    }
  ])
}

resource "aws_ecs_service" "svc" {
  for_each = var.services

  name            = each.key
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.svc[each.key].arn
  desired_count   = each.value.min

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = contains(keys(var.lb_services), each.key) ? 60 : null
  enable_execute_command             = var.enable_ecs_exec
  propagate_tags                     = "SERVICE"

  capacity_provider_strategy {
    capacity_provider = "FARGATE"
    base              = 1
    weight            = 1
  }

  dynamic "capacity_provider_strategy" {
    for_each = each.value.spot_weight > 0 ? [1] : []
    content {
      capacity_provider = "FARGATE_SPOT"
      weight            = each.value.spot_weight
    }
  }

  network_configuration {
    subnets          = var.subnet_ids
    security_groups  = [var.security_group_id]
    assign_public_ip = false
  }

  dynamic "load_balancer" {
    for_each = contains(keys(var.lb_services), each.key) ? [1] : []
    content {
      target_group_arn = var.target_group_arns[each.key]
      container_name   = "app"
      container_port   = 8000
    }
  }

  service_registries {
    registry_arn = aws_service_discovery_service.svc[each.key].arn
  }

  # Automatic rollback: a failing rollout (tasks crash/unhealthy) or a firing
  # alarm reverts the service to the last working task definition.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  dynamic "alarms" {
    for_each = contains(keys(var.lb_services), each.key) ? [1] : []
    content {
      enable      = true
      rollback    = true
      alarm_names = [var.alarm_names["tg_5xx"][each.key], var.alarm_names["tg_unhealthy"][each.key]]
    }
  }

  lifecycle {
    # CI owns the task definition (image tag) and autoscaling owns the count.
    ignore_changes = [task_definition, desired_count]
  }

  depends_on = [aws_service_discovery_service.svc]
}

# ---- autoscaling
resource "aws_appautoscaling_target" "svc" {
  for_each = var.services

  service_namespace  = "ecs"
  scalable_dimension = "ecs:service:DesiredCount"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.svc[each.key].name}"
  min_capacity       = each.value.min
  max_capacity       = each.value.max
}

resource "aws_appautoscaling_policy" "cpu" {
  for_each = var.services

  name               = "${var.name_prefix}-${each.key}-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.svc[each.key].service_namespace
  scalable_dimension = aws_appautoscaling_target.svc[each.key].scalable_dimension
  resource_id        = aws_appautoscaling_target.svc[each.key].resource_id

  # A new task starts once the average CPU passes 70%; scale-in waits 5 min so
  # a short spike does not remove a task that is still needed.
  target_tracking_scaling_policy_configuration {
    target_value       = 70
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

resource "aws_appautoscaling_policy" "memory" {
  for_each = var.services

  name               = "${var.name_prefix}-${each.key}-memory"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.svc[each.key].service_namespace
  scalable_dimension = aws_appautoscaling_target.svc[each.key].scalable_dimension
  resource_id        = aws_appautoscaling_target.svc[each.key].resource_id

  target_tracking_scaling_policy_configuration {
    # Memory is a second signal: a task that is short of memory is replaced
    # even when the CPU is quiet.
    target_value       = 80
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageMemoryUtilization"
    }
  }
}
