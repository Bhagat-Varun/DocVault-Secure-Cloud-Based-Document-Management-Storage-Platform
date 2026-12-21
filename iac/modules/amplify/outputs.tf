output "app_id" {
  description = "Amplify app ID used by the manual frontend CD workflow."
  value       = aws_amplify_app.web.id
}

output "app_arn" {
  description = "ARN of the Amplify app."
  value       = aws_amplify_app.web.arn
}

output "branch_name" {
  description = "Amplify branch that receives CD deployments."
  value       = aws_amplify_branch.main.branch_name
}

output "default_domain" {
  description = "Default Amplify domain of the app."
  value       = aws_amplify_app.web.default_domain
}

output "branch_url" {
  description = "HTTPS URL of the deployed branch."
  value       = "https://${aws_amplify_branch.main.branch_name}.${aws_amplify_app.web.default_domain}"
}
