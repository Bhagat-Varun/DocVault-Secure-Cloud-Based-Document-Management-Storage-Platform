"""Email delivery shared by the DocVault services.

Today the stack sends with a Gmail account and an app password. Switching to
AWS SES later only means changing environment values (EMAIL_PROVIDER=ses plus
the SES SMTP credentials) — no code change.
"""

from __future__ import annotations

import html
import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr

from shared.config import settings

logger = logging.getLogger("docvault.mail")


@dataclass(frozen=True)
class DeliveryResult:
    sent: bool
    transport: str


def _provider_host() -> str:
    if settings.smtp_host:
        return settings.smtp_host
    if settings.email_provider == "gmail":
        return "smtp.gmail.com"
    if settings.email_provider == "ses":
        return f"email-smtp.{settings.aws_region}.amazonaws.com"
    return ""


def _provider_port() -> int:
    if settings.smtp_port and settings.smtp_port != 587:
        return settings.smtp_port
    return 465 if settings.smtp_use_ssl else 587


def _from_address() -> str:
    return settings.smtp_from_email or settings.smtp_username


def mail_configured() -> bool:
    return bool(_provider_host() and settings.smtp_username and settings.smtp_password)


def send_email(*, to: str, subject: str, text: str, html: str | None = None) -> DeliveryResult:
    """Send one email. Never raises: callers surface a generic message."""

    if settings.email_provider == "console" or not mail_configured():
        # Development fallback: the content is logged, never sent. In a
        # container this shows up in `docker compose logs user-api`.
        logger.warning(
            "mail not configured; logging message instead (provider=%s to=%s subject=%s)\n%s",
            settings.email_provider,
            to,
            subject,
            text,
        )
        return DeliveryResult(sent=False, transport="console")

    message = EmailMessage()
    message["From"] = formataddr((settings.smtp_from_name, _from_address()))
    message["To"] = to
    message["Subject"] = subject
    message.set_content(text)
    if html:
        message.add_alternative(html, subtype="html")

    host = _provider_host()
    port = _provider_port()
    context = ssl.create_default_context()

    try:
        if settings.smtp_use_ssl or port == 465:
            with smtplib.SMTP_SSL(
                host, port, timeout=settings.smtp_timeout_seconds, context=context
            ) as smtp:
                smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(host, port, timeout=settings.smtp_timeout_seconds) as smtp:
                smtp.ehlo()
                if settings.smtp_use_tls:
                    smtp.starttls(context=context)
                    smtp.ehlo()
                smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(message)
    except Exception:  # pragma: no cover - network/provider failures
        logger.exception("email delivery failed via %s", settings.email_provider)
        return DeliveryResult(sent=False, transport="error")

    return DeliveryResult(sent=True, transport=settings.email_provider)


# ---------------------------------------------------------------------------
# Templates
# ---------------------------------------------------------------------------

_BRAND = "DocVault"


def _layout(title: str, body: str, footer: str) -> str:
    return f"""<!doctype html>
<html><body style="margin:0;background:#f5f3ee;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px;border:1px solid #e7e2d8;">
        <tr><td style="font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#8a8378;">{_BRAND}</td></tr>
        <tr><td style="padding-top:12px;font-size:24px;font-weight:600;color:#1f1d1a;">{title}</td></tr>
        <tr><td style="padding-top:14px;font-size:15px;line-height:1.6;color:#45403a;">{body}</td></tr>
        <tr><td style="padding-top:26px;font-size:12px;line-height:1.6;color:#8a8378;border-top:1px solid #eee8dd;">{footer}</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>"""


def otp_email(*, code: str, purpose: str, ttl_seconds: int) -> tuple[str, str, str]:
    label = "sign in" if purpose == "login" else "verify your email"
    minutes = max(1, round(ttl_seconds / 60))
    subject = f"{_BRAND} code: {code} (expires in {minutes} min)"
    text = (
        f"Your {_BRAND} one-time code is {code}.\n\n"
        f"Use it to {label}. The code expires in {ttl_seconds} seconds and works once.\n"
        "If you did not request this, you can ignore this email.\n"
    )
    html = _layout(
        "Your one-time code",
        f"<p>Use this code to {label}:</p>"
        f'<p style="font-size:30px;letter-spacing:10px;font-weight:700;color:#1f1d1a;margin:18px 0;">{code}</p>'
        f"<p>It expires in <strong>{ttl_seconds} seconds</strong> and works once.</p>",
        "Never share this code. DocVault will never ask for it by phone or chat.",
    )
    return subject, text, html


def reset_link_email(*, link: str, ttl_minutes: int, email: str) -> tuple[str, str, str]:
    subject = f"Reset your {_BRAND} password"
    text = (
        f"We received a request to reset the password for {email}.\n\n"
        f"Open this link to choose a new password:\n{link}\n\n"
        f"The link works once and expires in {ttl_minutes} minutes. "
        "If you did not ask for this, no action is needed.\n"
    )
    html = _layout(
        "Reset your password",
        f"<p>We received a request to reset the password for <strong>{email}</strong>.</p>"
        f'<p style="margin:22px 0;"><a href="{link}" style="display:inline-block;background:#1f1d1a;color:#fff;'
        'text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;">Choose a new password</a></p>'
        f"<p>The link works once and expires in {ttl_minutes} minutes.</p>",
        "If you did not request this, you can ignore this email — your password stays unchanged.",
    )
    return subject, text, html


def invite_email(*, name: str, link: str, account_type: str, ttl_days: int) -> tuple[str, str, str]:
    """Invitation sent when an administrator creates a customer or admin account."""

    display_name = (name or "there").strip().split(" ")[0] or "there"
    safe_name = html.escape(display_name)
    safe_link = html.escape(link, quote=True)
    is_admin = account_type == "admin"
    console = "admin console" if is_admin else "DocVault"
    subject = (
        f"You are invited to the {_BRAND} admin console"
        if is_admin
        else f"You are invited to {_BRAND}"
    )
    text = (
        f"Hi {display_name},\n\n"
        f"An administrator invited you to {console}.\n\n"
        f"Open this link to set your password and activate your account:\n{link}\n\n"
        f"The link works once and expires in {ttl_days} days.\n"
        "If you did not expect this invitation, you can ignore this email.\n"
    )
    html_body = _layout(
        "Set your password",
        f"<p>Hi {safe_name},</p>"
        f"<p>An administrator invited you to <strong>{html.escape(console)}</strong>.</p>"
        f'<p style="margin:22px 0;"><a href="{safe_link}" style="display:inline-block;background:#1f1d1a;color:#fff;'
        'text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;">Set your password</a></p>'
        f"<p>The link works once and expires in {ttl_days} days.</p>",
        "If you did not expect this invitation, you can ignore this email.",
    )
    return subject, text, html_body


def contact_received_email(
    *, name: str, topic: str, message: str
) -> tuple[str, str, str]:
    """Confirmation sent to someone who used the Contact Us form.

    It acknowledges the message and promises a reply; the copy is kept generic
    so the same template fits every topic.
    """

    display_name = (name or "there").strip().split(" ")[0] or "there"
    safe_name = html.escape(display_name)
    safe_message = html.escape(message)
    safe_topic = html.escape(topic)
    subject = f"We received your message — {_BRAND} will contact you back"
    text = (
        f"Hi {display_name},\n\n"
        "Thanks for contacting DocVault. This email confirms that your message "
        "reached our team, and we will contact you back at this address, usually "
        "within one business day.\n\n"
        f"Topic: {topic}\n\n"
        "Your message:\n"
        f'{message}\n\n'
        "If you need to add anything, reply to this email.\n\n"
        f"— The {_BRAND} team\n"
    )
    html_body = _layout(
        "We received your message",
        f"<p>Hi {safe_name},</p>"
        "<p>Thanks for contacting DocVault. Your message reached our team and we "
        "will contact you back at this address, usually within one business day.</p>"
        f'<p style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8a8378;margin-bottom:4px;">{safe_topic}</p>'
        f'<p style="background:#f7f6f3;border:1px solid #eee8dd;border-radius:10px;padding:12px 14px;">{safe_message}</p>'
        "<p>If you need to add anything, simply reply to this email.</p>",
        f"You are receiving this because you contacted {_BRAND} support.",
    )
    return subject, text, html_body


def expiry_reminder_email(
    *,
    user_name: str,
    document_name: str,
    category: str | None,
    expiry_date: str,
    days_left: int,
    link: str,
) -> tuple[str, str, str]:
    """Reminder sent 14, 7 and 1 day before a document expires."""

    if days_left <= 1:
        subject = f"URGENT: {document_name} expires tomorrow"
        title = "Expires tomorrow"
        accent = "#b42318"
        lead = (
            f"<strong>{document_name}</strong> expires tomorrow, {expiry_date}. "
            "Renew it today or upload the new copy so your vault stays current."
        )
        footer = "This is the final reminder. Open DocVault to upload the renewed document."
    elif days_left <= 7:
        subject = f"Action needed: {document_name} expires in {days_left} days"
        title = f"Expires in {days_left} days"
        accent = "#b54708"
        lead = (
            f"<strong>{document_name}</strong> expires on {expiry_date}. "
            "Start the renewal now so you are not caught without a valid document."
        )
        footer = "You will get one more reminder the day before expiry."
    else:
        subject = f"Upcoming expiry: {document_name} in {days_left} days"
        title = f"Expires in {days_left} days"
        accent = "#b7791f"
        lead = (
            f"<strong>{document_name}</strong> expires on {expiry_date}. "
            "This is an early heads-up so you have time to renew."
        )
        footer = "Reminders continue at 7 days and 1 day before expiry."

    text = (
        f"Hi {user_name},\n\n"
        f"{document_name}"
        + (f" ({category})" if category else "")
        + f" expires on {expiry_date} — {days_left} day{'s' if days_left != 1 else ''} from today.\n\n"
        f"Open your vault to view or update it: {link}\n\n"
        "You are receiving this because the document has an expiry date in DocVault.\n"
    )
    html = _layout(
        title,
        f'<p style="color:{accent};font-weight:600;margin:0 0 12px;">{days_left} day'
        f'{"s" if days_left != 1 else ""} left</p>'
        f"<p>{lead}</p>"
        f'<p style="margin:22px 0;"><a href="{link}" style="display:inline-block;background:#1f1d1a;color:#fff;'
        'text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;">Open DocVault</a></p>',
        footer,
    )
    return subject, text, html
