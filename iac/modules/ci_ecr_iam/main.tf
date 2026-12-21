data "aws_caller_identity" "current" {}

data "aws_region" "current" {}

locals {
  # Amplify app ARNs cannot be referenced directly: the app is created in the
  # same apply, and TagResource is evaluated against `apps/*` before the app ID
  # exists. Scoping to this account + region keeps the grant tight.
  amplify_apps_arn = "arn:aws:amplify:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:apps/*"
  ecs_services_arn = "arn:aws:ecs:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:service/${var.name_prefix}-${var.environment}/*"

  # This policy is the only IAM object Terraform still creates. When the
  # account already has it (for example from an earlier manual setup), pass its
  # ARN in `existing_policy_arn` instead of importing or recreating it.
  ci_policy_arn = var.existing_policy_arn != null ? var.existing_policy_arn : aws_iam_policy.ecr_push[0].arn
}

data "aws_iam_policy_document" "ecr_push" {
  statement {
    sid       = "AllowECRAuthorizationToken"
    effect    = "Allow"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid    = "AllowScopedECRPushAndPull"
    effect = "Allow"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:BatchGetImage",
      "ecr:CompleteLayerUpload",
      "ecr:DescribeImages",
      "ecr:DescribeRepositories",
      "ecr:GetDownloadUrlForLayer",
      "ecr:InitiateLayerUpload",
      "ecr:ListImages",
      "ecr:PutImage",
      "ecr:UploadLayerPart",
    ]
    resources = var.repository_arns
  }

  statement {
    sid       = "AllowScopedECSServiceDeployments"
    effect    = "Allow"
    actions   = ["ecs:UpdateService"]
    resources = [local.ecs_services_arn]
  }

  statement {
    sid       = "AllowECSServiceStatusChecks"
    effect    = "Allow"
    actions   = ["ecs:DescribeServices"]
    resources = ["*"]
  }

  # Deploying an immutable image tag means CI registers a new task definition
  # revision, so it needs to read the current one, clone it and update the
  # service to the new revision. Rollback uses the same permissions.
  statement {
    sid    = "AllowScopedTaskDefinitionRollouts"
    effect = "Allow"
    actions = [
      "ecs:DescribeTaskDefinition",
      "ecs:ListTaskDefinitions",
      "ecs:ListTaskDefinitionFamilies",
      "ecs:RegisterTaskDefinition",
    ]
    resources = ["*"]
  }

  statement {
    sid       = "AllowPassEcsTaskRoles"
    effect    = "Allow"
    actions   = ["iam:PassRole"]
    resources = ["arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/${var.name_prefix}-${var.environment}-ecs-*", "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/${var.name_prefix}-${var.environment}-*-task"]
  }

  dynamic "statement" {
    for_each = var.allow_create_repository ? [1] : []
    content {
      sid       = "AllowOptionalRepositoryCreate"
      effect    = "Allow"
      actions   = ["ecr:CreateRepository"]
      resources = var.repository_arns
    }
  }

  # AWS Amplify Hosting: Terraform creates the app + branch, and the manual
  # frontend CD uploads a prebuilt zip and starts the deployment. TagResource
  # is required because both resources are created with tags.
  dynamic "statement" {
    for_each = var.enable_amplify_permissions ? [1] : []
    content {
      sid    = "AllowAmplifyHostingManage"
      effect = "Allow"
      actions = [
        "amplify:CreateApp",
        "amplify:UpdateApp",
        "amplify:DeleteApp",
        "amplify:GetApp",
        "amplify:CreateBranch",
        "amplify:UpdateBranch",
        "amplify:DeleteBranch",
        "amplify:GetBranch",
        "amplify:ListBranches",
        "amplify:CreateDeployment",
        "amplify:StartDeployment",
        "amplify:GetJob",
        "amplify:ListJobs",
        "amplify:StopJob",
        "amplify:DeleteJob",
        "amplify:ListTagsForResource",
        "amplify:TagResource",
        "amplify:UntagResource",
      ]
      resources = [local.amplify_apps_arn]
    }
  }

  # ListApps is account-wide only (no resource-level scoping in Amplify).
  dynamic "statement" {
    for_each = var.enable_amplify_permissions ? [1] : []
    content {
      sid       = "AllowAmplifyListApps"
      effect    = "Allow"
      actions   = ["amplify:ListApps"]
      resources = ["*"]
    }
  }
}

resource "aws_iam_policy" "ecr_push" {
  count = var.existing_policy_arn == null ? 1 : 0

  name        = "${var.name_prefix}-ci-ecr-push"
  description = "Scoped CI policy for DocVault image pushes, ECS service deployments, and Amplify hosting."
  policy      = data.aws_iam_policy_document.ecr_push.json
  tags        = var.tags
}

data "aws_iam_policy" "existing" {
  count = var.existing_policy_arn == null ? 0 : 1
  arn   = var.existing_policy_arn
}

# ---------------------------------------------------------------------------
# Option 1: IAM User for GitHub Actions (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)
# ---------------------------------------------------------------------------
resource "aws_iam_user" "ci" {
  count = var.create_iam_user ? 1 : 0

  name = var.iam_user_name
  path = "/ci/"
  tags = var.tags
}

resource "aws_iam_user_policy_attachment" "ci" {
  count = var.create_iam_user ? 1 : 0

  user       = aws_iam_user.ci[0].name
  policy_arn = local.ci_policy_arn
}

resource "aws_iam_access_key" "ci" {
  count = var.create_iam_user && var.create_access_key ? 1 : 0

  user = aws_iam_user.ci[0].name
}

# ---------------------------------------------------------------------------
# Option 2: Optional GitHub OIDC IAM Role (passwordless short-lived tokens)
# ---------------------------------------------------------------------------
resource "aws_iam_openid_connect_provider" "github" {
  count = var.enable_github_oidc && var.create_oidc_provider ? 1 : 0

  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1", "1c58a3a8518e8759bf075b76b750d4f2df264fcd"]
  tags            = var.tags
}

data "aws_iam_openid_connect_provider" "existing_github" {
  count = var.enable_github_oidc && !var.create_oidc_provider ? 1 : 0

  url = "https://token.actions.githubusercontent.com"
}

locals {
  oidc_provider_arn = var.enable_github_oidc ? (
    var.create_oidc_provider
    ? aws_iam_openid_connect_provider.github[0].arn
    : data.aws_iam_openid_connect_provider.existing_github[0].arn
  ) : null
}

data "aws_iam_policy_document" "github_assume_role" {
  count = var.enable_github_oidc ? 1 : 0

  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [local.oidc_provider_arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values   = [for branch in var.github_branches : "repo:${var.github_org}/${var.github_repo}:ref:refs/heads/${branch}"]
    }
  }
}

resource "aws_iam_role" "github_ci" {
  count = var.enable_github_oidc ? 1 : 0

  name               = "${var.name_prefix}-github-ci-ecr-role"
  assume_role_policy = data.aws_iam_policy_document.github_assume_role[0].json
  tags               = var.tags
}

resource "aws_iam_role_policy_attachment" "github_ci" {
  count = var.enable_github_oidc ? 1 : 0

  role       = aws_iam_role.github_ci[0].name
  policy_arn = local.ci_policy_arn
}
