# =============================================================================
# DocVault production infrastructure
#
# The root stack only composes modules; every resource lives in ./modules so the
# network, data, compute and observability layers can be read and changed
# independently. The values, names and connections are the same as the single
# file stack that this replaced.
# =============================================================================

locals {
  # The four API services plus the private admin console, Grafana and the
  # Prometheus sidecar get their own repository.
  ecr_repositories = [
    "user-service",
    "document-service",
    "content-service",
    "admin-service",
    "admin-web",
    "grafana",
    "prometheus",
  ]

  image_base = "${local.acct}.dkr.ecr.${var.region}.amazonaws.com/${var.project}"
}

# ---- network and encryption -------------------------------------------------
module "network" {
  source = "./modules/network"

  name_prefix        = local.prefix
  project            = var.project
  environment        = var.environment
  vpc_cidr           = var.vpc_cidr
  availability_zones = var.availability_zones
  log_retention_days = var.log_retention_days
}

module "security_groups" {
  source = "./modules/security_groups"

  name_prefix = local.prefix
  vpc_id      = module.network.vpc_id
  alb_port    = local.alb_port
}

module "kms" {
  source = "./modules/kms"

  name_prefix = local.prefix
  account_id  = local.acct
  partition   = local.partition
}

# ---- images -----------------------------------------------------------------
module "ecr" {
  source = "./modules/ecr"

  project          = var.project
  repositories     = local.ecr_repositories
  kms_key_arn      = module.kms.data_key_arn
  force_delete     = !var.enable_deletion_protection
  keep_image_count = 40
}

# ---- data tier --------------------------------------------------------------
module "database" {
  source = "./modules/database"

  name_prefix         = local.prefix
  engine_version      = var.aurora_engine_version
  database_name       = var.db_name
  instance_class      = var.db_instance_class
  instance_count      = var.db_instance_count
  subnet_ids          = module.network.data_subnet_ids
  security_group_id   = module.security_groups.db_security_group_id
  kms_key_arn         = module.kms.data_key_arn
  deletion_protection = var.enable_deletion_protection
  enable_dr           = var.enable_dr
}

module "redis" {
  source = "./modules/redis"

  name_prefix         = local.prefix
  node_type           = var.redis_node_type
  subnet_ids          = module.network.data_subnet_ids
  security_group_id   = module.security_groups.redis_security_group_id
  kms_key_arn         = module.kms.data_key_arn
  deletion_protection = var.enable_deletion_protection
}

module "s3" {
  source = "./modules/s3"

  name_prefix   = local.prefix
  account_id    = local.acct
  kms_key_arn   = module.kms.docs_key_arn
  force_destroy = !var.enable_deletion_protection
}

# ---- email ------------------------------------------------------------------
# Amazon SES is NOT part of this stack. The domain lives at GoDaddy, so the
# identity, the DKIM/MAIL FROM/DMARC records and the SMTP user are created by
# hand once (SETUP.md, step 5) and their values are passed in as the two
# smtp_* variables below. Terraform only stores the credentials in Secrets
# Manager and injects them into the tasks.
module "secrets" {
  source = "./modules/secrets"

  project             = var.project
  environment         = var.environment
  kms_key_arn         = module.kms.data_key_arn
  redis_auth_token    = module.redis.auth_token
  smtp_username       = var.smtp_username
  smtp_password       = var.smtp_password
  deletion_protection = var.enable_deletion_protection
  enable_dr           = var.enable_dr
  dr_region           = var.dr_region
}

# ---- observability ----------------------------------------------------------
module "monitoring" {
  source = "./modules/monitoring"

  name_prefix = local.prefix
  alarm_email = var.alarm_email
}

# ---- identity ---------------------------------------------------------------
module "iam" {
  source = "./modules/iam"

  name_prefix          = local.prefix
  partition            = local.partition
  account_id           = local.acct
  app_secret_arn       = module.secrets.app_secret_arn
  smtp_secret_arn      = module.secrets.smtp_secret_arn
  grafana_secret_arn   = module.secrets.grafana_secret_arn
  db_master_secret_arn = module.database.master_user_secret_arn
  data_key_arn         = module.kms.data_key_arn
  documents_bucket_arn = module.s3.documents_bucket_arn
  docs_key_arn         = module.kms.docs_key_arn
  amp_workspace_arn    = module.monitoring.workspace_arn
  enable_ecs_exec      = var.enable_ecs_exec
  services             = var.services
}

# ---- ingress -----------------------------------------------------------------
# The public load balancer of the two admin tools only exists when both the
# domain and the ARN of a hand-made ACM certificate are set (SETUP.md, 13.2).
# It is a separate load balancer: the API one stays internal behind the API
# Gateway VPC link. No certificate is created here - DNS is at GoDaddy.
module "admin_ingress" {
  source = "./modules/admin_ingress"
  count  = local.admin_ingress_enabled ? 1 : 0

  name_prefix           = local.prefix
  project               = var.project
  environment           = var.environment
  region                = var.region
  vpc_id                = module.network.vpc_id
  public_subnet_ids     = module.network.public_subnet_ids
  app_security_group_id = module.security_groups.app_security_group_id

  domain          = var.admin_ingress_domain
  certificate_arn = var.admin_ingress_certificate_arn
  allowed_cidrs   = var.admin_ingress_allowed_cidrs

  admin_web_port = local.tools["admin-web"].port
  grafana_port   = local.tools["grafana"].port

  enable_deletion_protection = var.enable_deletion_protection
}

module "alb" {
  source = "./modules/alb"

  name_prefix                = local.prefix
  project                    = var.project
  environment                = var.environment
  vpc_id                     = module.network.vpc_id
  subnet_ids                 = module.network.app_subnet_ids
  security_group_id          = module.security_groups.alb_security_group_id
  alb_port                   = local.alb_port
  enable_deletion_protection = var.enable_deletion_protection
  routes                     = local.routes
  lb_services                = local.lb_services
}

module "api_gateway" {
  source = "./modules/api_gateway"

  name_prefix        = local.prefix
  project            = var.project
  environment        = var.environment
  subnet_ids         = module.network.app_subnet_ids
  security_group_id  = module.security_groups.vpclink_security_group_id
  alb_listener_arn   = module.alb.listener_arn
  log_retention_days = var.log_retention_days
  throttle_rate      = var.api_throttle_rate
  throttle_burst     = var.api_throttle_burst
}

# ---- CI identity ------------------------------------------------------------
# Created before the Amplify app: the CI policy is what grants
# amplify:TagResource, and the app is created with tags.
module "ci_ecr_iam" {
  source = "./modules/ci_ecr_iam"

  name_prefix     = var.project
  environment     = var.environment
  repository_arns = values(module.ecr.repository_arns)

  existing_policy_arn     = var.ci_policy_arn
  allow_create_repository = false

  enable_amplify_permissions = true

  create_iam_user   = var.create_ci_iam_user
  iam_user_name     = var.ci_iam_user_name
  create_access_key = var.create_ci_access_key

  enable_github_oidc   = var.enable_github_oidc
  create_oidc_provider = var.create_oidc_provider
  github_org           = var.github_org
  github_repo          = var.github_repo
  github_branches      = var.github_branches
}

module "amplify" {
  source = "./modules/amplify"

  name_prefix  = local.prefix
  api_endpoint = module.api_gateway.api_endpoint

  depends_on = [module.ci_ecr_iam]
}

locals {
  # Public URL used in emails and links: your own domain once it is attached to
  # the Amplify app by hand (app_public_url), otherwise the Amplify branch URL.
  # Amplify proxies /api/* to the HTTP API, so everything is same-origin.
  amplify_url = module.amplify.branch_url
  app_url     = var.app_public_url != "" ? trimsuffix(var.app_public_url, "/") : local.amplify_url
}

# ---- alarms (before compute: the ECS services reference them) ----------------
module "alarms" {
  source = "./modules/alarms"

  name_prefix                = local.prefix
  alarm_topic_arn            = module.monitoring.alarm_topic_arn
  alb_arn_suffix             = module.alb.alb_arn_suffix
  target_group_arn_suffixes  = module.alb.target_group_arn_suffixes
  cluster_name               = local.cluster_name
  services                   = var.services
  lb_services                = local.lb_services
  db_cluster_identifier      = module.database.cluster_identifier
  redis_replication_group_id = module.redis.replication_group_id
  apigw_api_id               = module.api_gateway.api_id
}

# ---- compute ----------------------------------------------------------------
module "ecs" {
  source = "./modules/ecs"

  name_prefix = local.prefix
  project     = var.project
  environment = var.environment
  region      = var.region
  image_base  = local.image_base
  image_tag   = var.image_tag

  services        = var.services
  lb_services     = local.lb_services
  discovery_names = local.discovery_names
  namespace       = local.namespace
  vpc_id          = module.network.vpc_id

  subnet_ids        = module.network.app_subnet_ids
  security_group_id = module.security_groups.app_security_group_id
  vpc_cidr          = module.network.vpc_cidr

  app_url           = local.app_url
  support_email     = local.support_email
  admin_email       = var.admin_email
  admin_console_url = local.admin_ingress_enabled ? "https://admin.${var.admin_ingress_domain}" : local.app_url
  ses_from          = local.ses_from

  documents_bucket           = module.s3.documents_bucket
  docs_key_arn               = module.kms.docs_key_arn
  database_endpoint          = module.database.endpoint
  database_name              = var.db_name
  database_master_secret_arn = module.database.master_user_secret_arn
  redis_host                 = module.redis.primary_endpoint
  app_secret_arn             = module.secrets.app_secret_arn
  smtp_secret_arn            = module.secrets.smtp_secret_arn

  execution_role_arn = module.iam.execution_role_arn
  task_role_arns     = module.iam.task_role_arns
  target_group_arns  = module.alb.target_group_arns
  alarm_names = {
    tg_5xx       = module.alarms.tg_5xx_alarm_names
    tg_unhealthy = module.alarms.tg_unhealthy_alarm_names
  }

  amp_endpoint       = module.monitoring.prometheus_endpoint
  log_retention_days = var.log_retention_days
  max_upload_mb      = var.max_upload_mb
  trusted_proxy_hops = var.trusted_proxy_hops
  enable_ecs_exec    = var.enable_ecs_exec

  depends_on = [module.alb, module.alarms]
}

# ---- private admin tier -----------------------------------------------------
module "admin_access" {
  source = "./modules/admin_access"

  name_prefix = local.prefix
  project     = var.project
  environment = var.environment
  region      = var.region
  partition   = local.partition
  account_id  = local.acct

  app_url         = local.app_url
  namespace       = local.namespace
  namespace_id    = module.ecs.namespace_id
  discovery_names = local.discovery_names
  vpc_cidr        = module.network.vpc_cidr

  subnet_ids                = module.network.app_subnet_ids
  security_group_id         = module.security_groups.app_security_group_id
  bastion_security_group_id = module.security_groups.bastion_security_group_id

  cluster_id            = module.ecs.cluster_id
  execution_role_arn    = module.iam.execution_role_arn
  ecs_trust_policy_json = module.iam.ecs_trust_policy_json

  tools              = local.tools
  image_base         = local.image_base
  image_tag          = var.image_tag
  log_retention_days = var.log_retention_days
  grafana_secret_arn = module.secrets.grafana_secret_arn
  amp_query_url      = module.monitoring.prometheus_endpoint

  grafana_root_url = local.grafana_root_url
  target_group_arns = local.admin_ingress_enabled ? {
    "admin-web" = module.admin_ingress[0].admin_web_target_group_arn
    "grafana"   = module.admin_ingress[0].grafana_target_group_arn
  } : {}
  enable_bastion        = var.enable_bastion
  bastion_instance_type = var.bastion_instance_type

  # The SSM agent in the bastion can only register once the NAT route exists.
  depends_on = [module.network]
}

# ---- disaster recovery (pilot light: data only) ------------------------------
module "dr" {
  source = "./modules/dr"

  providers = {
    aws    = aws
    aws.dr = aws.dr
  }

  enable_dr   = var.enable_dr
  name_prefix = local.prefix
  account_id  = local.acct
  region      = var.region

  engine_version = var.aurora_engine_version
  instance_class = var.db_instance_class

  global_cluster_id    = module.database.global_cluster_id
  documents_bucket_id  = module.s3.documents_bucket_id
  documents_bucket_arn = module.s3.documents_bucket_arn
  docs_key_arn         = module.kms.docs_key_arn
  force_destroy        = !var.enable_deletion_protection

  # The secondary cluster can only join once the primary instances exist.
  depends_on = [module.database, module.s3]
}
