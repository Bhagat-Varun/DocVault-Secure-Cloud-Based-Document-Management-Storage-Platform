# Every deploy is a unique git sha, so IMMUTABLE tags are what makes a rollback
# exact: a tag can never be repointed at a different image.
resource "aws_ecr_repository" "repo" {
  for_each             = toset(var.repositories)
  name                 = "${var.project}/${each.key}"
  image_tag_mutability = "IMMUTABLE"

  # Lets Terraform remove a retired repository (or a test stack) even when it
  # still holds images, so a destroy/apply cycle cannot get stuck.
  force_delete = var.force_delete

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = var.kms_key_arn
  }
}

resource "aws_ecr_lifecycle_policy" "repo" {
  for_each   = aws_ecr_repository.repo
  repository = each.value.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last ${var.keep_image_count} images (rollback window)"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = var.keep_image_count }
      action       = { type = "expire" }
    }]
  })
}
