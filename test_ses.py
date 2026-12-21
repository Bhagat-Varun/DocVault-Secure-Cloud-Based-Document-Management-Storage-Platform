# test_ses.py
import os
from email.message import EmailMessage

SMTP_HOST = os.getenv("SMTP_HOST", "email-smtp.ap-south-1.amazonaws.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))

SMTP_USERNAME = os.getenv("SMTP_USERNAME", "")       # SMTP username from .env
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")          # SMTP password from .env

FROM_EMAIL = os.getenv("SMTP_FROM_EMAIL", "no-reply@docvaultsecure.in")
TO_EMAIL = os.getenv("SUPPORT_EMAIL", "support@docvaultsecure.in")

msg = EmailMessage()
msg["Subject"] = "DocVault SES test"
msg["From"] = FROM_EMAIL
msg["To"] = TO_EMAIL
msg.set_content(
    "Hello!\n\n"
    "If you can read this, DocVault Amazon SES SMTP is working correctly."
)

with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20) as server:
    server.starttls()
    server.login(SMTP_USERNAME, SMTP_PASSWORD)
    server.send_message(msg)

print("Email sent successfully!")
