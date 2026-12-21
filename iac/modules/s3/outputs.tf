output "documents_bucket" {
  description = "Name of the private bucket that stores document objects."
  value       = aws_s3_bucket.docs.bucket
}

output "documents_bucket_arn" {
  description = "ARN of the document bucket (used by the task IAM policies)."
  value       = aws_s3_bucket.docs.arn
}

output "documents_bucket_id" {
  description = "ID of the document bucket."
  value       = aws_s3_bucket.docs.id
}

output "artifacts_bucket" {
  description = "Name of the bucket that keeps frontend build artifacts."
  value       = aws_s3_bucket.artifacts.bucket
}
