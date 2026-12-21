"""Backwards-compatible re-export; delivery code now lives in the shared package."""

from shared.mailer import DeliveryResult, mail_configured, otp_email, reset_link_email, send_email

__all__ = ["DeliveryResult", "mail_configured", "otp_email", "reset_link_email", "send_email"]
