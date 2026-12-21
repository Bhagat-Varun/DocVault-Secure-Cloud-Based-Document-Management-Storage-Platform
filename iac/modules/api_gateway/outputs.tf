output "api_id" {
  description = "ID of the HTTP API (CloudWatch alarm dimension)."
  value       = aws_apigatewayv2_api.main.id
}

output "api_endpoint" {
  description = "Invoke URL of the HTTP API (used by the Amplify rewrite rules)."
  value       = aws_apigatewayv2_api.main.api_endpoint
}

output "api_base_url" {
  description = "Public base URL the frontend build calls."
  value       = aws_apigatewayv2_api.main.api_endpoint
}
