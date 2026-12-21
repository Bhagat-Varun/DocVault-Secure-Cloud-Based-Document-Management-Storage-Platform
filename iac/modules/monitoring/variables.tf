variable "name_prefix" {
  description = "Prefix for the workspace alias and the alarm topic name."
  type        = string
}

variable "alarm_email" {
  description = "Address subscribed to the alarm topic (confirm the SNS email once)."
  type        = string
}
