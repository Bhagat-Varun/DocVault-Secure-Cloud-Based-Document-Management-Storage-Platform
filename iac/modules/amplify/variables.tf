variable "name_prefix" {
  description = "Prefix for the Amplify app name."
  type        = string
}

variable "api_endpoint" {
  description = "Invoke URL of the HTTP API that /api/* is rewritten to."
  type        = string
}

