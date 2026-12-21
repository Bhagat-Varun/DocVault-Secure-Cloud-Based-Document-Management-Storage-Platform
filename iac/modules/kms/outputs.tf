output "docs_key_arn" {
  description = "ARN of the key that encrypts document objects."
  value       = aws_kms_key.docs.arn
}

output "docs_key_id" {
  description = "ID of the document key."
  value       = aws_kms_key.docs.key_id
}

output "data_key_arn" {
  description = "ARN of the key that encrypts data stores and secrets."
  value       = aws_kms_key.data.arn
}

output "data_key_id" {
  description = "ID of the data key."
  value       = aws_kms_key.data.key_id
}
