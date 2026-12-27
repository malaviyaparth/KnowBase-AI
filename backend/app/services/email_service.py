from __future__ import annotations

import html
import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage
from typing import Protocol

from fastapi import BackgroundTasks

from app.core import config
from app.core.constants import ActionTokenPurpose
from app.services.token_service import build_activation_link

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class EmailPayload:
    """Rendered email message ready for delivery."""

    to_email: str
    subject: str
    text_body: str
    html_body: str
    purpose: str


class EmailDeliveryError(RuntimeError):
    """Raised when an outgoing email cannot be delivered."""


class EmailBackend(Protocol):
    """Transport abstraction for sending rendered emails."""

    def send(self, payload: EmailPayload) -> None: ...


class SMTPEmailBackend:
    """SMTP transport using TLS (STARTTLS or implicit SSL on port 465)."""

    def __init__(
        self,
        *,
        host: str,
        port: int,
        username: str,
        password: str,
        from_email: str,
        timeout: int = 15,
    ) -> None:
        self.host = host
        self.port = port
        self.username = username
        self.password = password
        self.from_email = from_email
        self.timeout = timeout

    def send(self, payload: EmailPayload) -> None:
        host = self.host.strip()
        from_email = _sanitize_header(self.from_email)
        username = self.username.strip()
        password = self.password.strip()

        if not host:
            raise RuntimeError("SMTP_HOST is not configured")
        if not from_email:
            raise RuntimeError("SMTP_FROM is not configured")
        if bool(username) != bool(password):
            raise RuntimeError("Both SMTP_USER and SMTP_PASSWORD must be configured together")

        msg = EmailMessage()
        msg["Subject"] = _sanitize_header(payload.subject)
        msg["From"] = from_email
        msg["To"] = _sanitize_header(payload.to_email)
        msg.set_content(payload.text_body)
        msg.add_alternative(payload.html_body, subtype="html")

        tls_context = ssl.create_default_context()
        if self.port == 465:
            with smtplib.SMTP_SSL(
                host,
                self.port,
                context=tls_context,
                timeout=self.timeout,
            ) as server:
                if username and password:
                    server.login(username, password)
                server.send_message(msg)
            logger.info("SMTP email sent (purpose=%s)", payload.purpose)
            return

        with smtplib.SMTP(host, self.port, timeout=self.timeout) as server:
            server.ehlo()
            server.starttls(context=tls_context)
            server.ehlo()
            if username and password:
                server.login(username, password)
            server.send_message(msg)
        logger.info("SMTP email sent (purpose=%s)", payload.purpose)


@dataclass
class ConsoleEmailBackend:
    """In-memory / console email backend for local development and tests."""

    sent_messages: list[EmailPayload] = field(default_factory=list)

    def send(self, payload: EmailPayload) -> None:
        self.sent_messages.append(payload)
        # Never log tokens or activation links (AGENTS.md).
        logger.warning(
            "Email backend is 'console'; email NOT sent via SMTP (purpose=%s, subject=%s)",
            payload.purpose,
            _sanitize_header(payload.subject),
        )


_console_backend = ConsoleEmailBackend()


def get_console_backend() -> ConsoleEmailBackend:
    """Return the shared console backend instance for dev/test inspection."""
    return _console_backend


def get_email_backend() -> EmailBackend:
    """Resolve the active email backend from configuration."""
    config.refresh_email_settings()
    if config.EMAIL_BACKEND == "smtp":
        return SMTPEmailBackend(
            host=config.SMTP_HOST,
            port=config.SMTP_PORT,
            username=config.SMTP_USER,
            password=config.SMTP_PASSWORD,
            from_email=config.SMTP_FROM,
        )
    if config.EMAIL_BACKEND != "console":
        logger.warning(
            "Unknown EMAIL_BACKEND=%r; falling back to console backend",
            config.EMAIL_BACKEND,
        )
    return _console_backend


def _sanitize_header(value: str) -> str:
    return value.replace("\r", " ").replace("\n", " ").strip()


def _purpose_copy(
    purpose: str,
    *,
    company_name: str | None,
    role_name: str | None,
) -> tuple[str, str, str]:
    if purpose == ActionTokenPurpose.ADMIN_INVITE.value:
        return (
            "You are invited as a KnowBase AI Admin",
            "Platform Admin Invitation",
            "You have been invited to join KnowBase AI as a platform Admin.",
        )
    if purpose == ActionTokenPurpose.OWNER_ACTIVATION.value:
        company_label = company_name or "your organization"
        return (
            f"Activate your {company_label} workspace on KnowBase AI",
            "Company Owner Activation",
            f"Your registration request for {company_label} has been approved. Activate your Company Owner access below.",
        )
    if purpose == ActionTokenPurpose.MEMBER_INVITE.value:
        company_label = company_name or "an organization"
        role_label = role_name or "member"
        return (
            f"Invitation to join {company_label} on KnowBase AI",
            "Organization Invitation",
            f"You have been invited to join {company_label} on KnowBase AI with the role {role_label}.",
        )
    return (
        "Reset your KnowBase AI password",
        "Password Reset Request",
        "A password reset was requested for your KnowBase AI account. Use the one-time link below to choose a new password.",
    )


def render_activation_email(
    *,
    to_email: str,
    purpose: ActionTokenPurpose | str,
    raw_token: str,
    full_name: str | None = None,
    company_name: str | None = None,
    role_name: str | None = None,
    expire_hours: int | None = None,
    frontend_url: str | None = None,
) -> EmailPayload:
    """Render both plain-text and HTML-escaped email templates for a one-time link."""
    purpose_value = ActionTokenPurpose(purpose).value
    ttl_hours = expire_hours if expire_hours is not None else config.INVITE_EXPIRE_HOURS
    activation_link = build_activation_link(raw_token, frontend_url=frontend_url)
    subject, heading, intro = _purpose_copy(
        purpose_value,
        company_name=company_name,
        role_name=role_name,
    )
    greeting_name = full_name.strip() if full_name and full_name.strip() else "there"

    context_lines: list[str] = []
    if company_name:
        context_lines.append(f"Company: {company_name}")
    if role_name:
        context_lines.append(f"Role: {role_name}")
    context_text = ("\n" + "\n".join(context_lines) + "\n") if context_lines else "\n"

    text_body = (
        f"Hello {greeting_name},\n\n"
        f"{intro}\n"
        f"{context_text}"
        f"Complete this step using the one-time link below (valid for {ttl_hours} hours):\n"
        f"{activation_link}\n\n"
        "If you did not expect this email, you can safely ignore it.\n"
    )

    esc_heading = html.escape(heading, quote=True)
    esc_greeting = html.escape(greeting_name, quote=True)
    esc_intro = html.escape(intro, quote=True)
    esc_link = html.escape(activation_link, quote=True)
    esc_ttl = html.escape(str(ttl_hours), quote=True)

    meta_items = ""
    if company_name:
        meta_items += f"<li><strong>Company:</strong> {html.escape(company_name, quote=True)}</li>"
    if role_name:
        meta_items += f"<li><strong>Role:</strong> {html.escape(role_name, quote=True)}</li>"
    meta_html = f"<ul>{meta_items}</ul>" if meta_items else ""

    html_body = (
        "<!DOCTYPE html>"
        "<html><body style=\"font-family: Arial, sans-serif; color: #1f2937; line-height: 1.5;\">"
        f"<h2>{esc_heading}</h2>"
        f"<p>Hello {esc_greeting},</p>"
        f"<p>{esc_intro}</p>"
        f"{meta_html}"
        f"<p><a href=\"{esc_link}\" style=\"display:inline-block;padding:10px 18px;"
        "background:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;\">"
        "Continue</a></p>"
        f"<p>Or copy this link into your browser:<br><code>{esc_link}</code></p>"
        f"<p>This one-time link expires in {esc_ttl} hours.</p>"
        "<p style=\"color:#6b7280;font-size:12px;\">"
        "If you did not expect this email, you can safely ignore it.</p>"
        "</body></html>"
    )

    return EmailPayload(
        to_email=to_email.strip().lower(),
        subject=_sanitize_header(subject),
        text_body=text_body,
        html_body=html_body,
        purpose=purpose_value,
    )


def send_activation_email(
    *,
    to_email: str,
    purpose: ActionTokenPurpose | str,
    raw_token: str,
    full_name: str | None = None,
    company_name: str | None = None,
    role_name: str | None = None,
    expire_hours: int | None = None,
    frontend_url: str | None = None,
    backend: EmailBackend | None = None,
    raise_on_error: bool = False,
) -> bool:
    """Render and send a one-time activation email, logging failures without secrets."""
    transport = backend or get_email_backend()
    payload = render_activation_email(
        to_email=to_email,
        purpose=purpose,
        raw_token=raw_token,
        full_name=full_name,
        company_name=company_name,
        role_name=role_name,
        expire_hours=expire_hours,
        frontend_url=frontend_url,
    )
    try:
        transport.send(payload)
        return True
    except Exception as exc:
        # Never log raw tokens, activation links, or credentials.
        logger.exception("Failed to send activation email (purpose=%s)", payload.purpose)
        if raise_on_error:
            raise EmailDeliveryError("Failed to deliver activation email") from exc
        return False


def enqueue_activation_email(
    background_tasks: BackgroundTasks,
    *,
    to_email: str,
    purpose: ActionTokenPurpose | str,
    raw_token: str,
    full_name: str | None = None,
    company_name: str | None = None,
    role_name: str | None = None,
    expire_hours: int | None = None,
    frontend_url: str | None = None,
    backend: EmailBackend | None = None,
    deliver_now: bool = False,
    raise_on_error: bool = False,
) -> None:
    """Deliver immediately or schedule one-time activation email via FastAPI BackgroundTasks."""
    if deliver_now:
        send_activation_email(
            to_email=to_email,
            purpose=purpose,
            raw_token=raw_token,
            full_name=full_name,
            company_name=company_name,
            role_name=role_name,
            expire_hours=expire_hours,
            frontend_url=frontend_url,
            backend=backend,
            raise_on_error=raise_on_error,
        )
        return

    background_tasks.add_task(
        send_activation_email,
        to_email=to_email,
        purpose=purpose,
        raw_token=raw_token,
        full_name=full_name,
        company_name=company_name,
        role_name=role_name,
        expire_hours=expire_hours,
        frontend_url=frontend_url,
        backend=backend,
    )


def render_rejection_email(
    *,
    to_email: str,
    owner_name: str | None,
    company_name: str,
    reason: str,
) -> EmailPayload:
    """Render plain-text and HTML-escaped rejection notification emails."""
    greeting_name = owner_name.strip() if owner_name and owner_name.strip() else "there"
    subject = _sanitize_header(f"Update on your {company_name} registration request")

    text_body = (
        f"Hello {greeting_name},\n\n"
        f"Your registration request for {company_name} on KnowBase AI was not approved.\n\n"
        f"Reason:\n{reason}\n\n"
        "You may submit a new registration request once the issue above is addressed.\n"
    )

    esc_greeting = html.escape(greeting_name, quote=True)
    esc_company = html.escape(company_name, quote=True)
    esc_reason = html.escape(reason, quote=True)

    html_body = (
        "<!DOCTYPE html>"
        "<html><body style=\"font-family: Arial, sans-serif; color: #1f2937; line-height: 1.5;\">"
        "<h2>Company Registration Request Rejected</h2>"
        f"<p>Hello {esc_greeting},</p>"
        f"<p>Your registration request for <strong>{esc_company}</strong> on KnowBase AI was not approved.</p>"
        f"<p><strong>Reason:</strong><br>{esc_reason}</p>"
        "<p style=\"color:#6b7280;font-size:12px;\">"
        "You may submit a new registration request once the issue above is addressed.</p>"
        "</body></html>"
    )

    return EmailPayload(
        to_email=to_email.strip().lower(),
        subject=subject,
        text_body=text_body,
        html_body=html_body,
        purpose="company_request_rejected",
    )


def send_rejection_email(
    *,
    to_email: str,
    owner_name: str | None,
    company_name: str,
    reason: str,
    backend: EmailBackend | None = None,
) -> bool:
    """Send a company registration rejection email, logging failures without sensitive info."""
    payload = render_rejection_email(
        to_email=to_email,
        owner_name=owner_name,
        company_name=company_name,
        reason=reason,
    )
    transport = backend or get_email_backend()
    try:
        transport.send(payload)
        return True
    except Exception:
        logger.exception("Failed to send rejection email (purpose=%s)", payload.purpose)
        return False


def enqueue_rejection_email(
    background_tasks: BackgroundTasks,
    *,
    to_email: str,
    owner_name: str | None,
    company_name: str,
    reason: str,
    backend: EmailBackend | None = None,
) -> None:
    """Schedule rejection notification delivery via FastAPI BackgroundTasks."""
    background_tasks.add_task(
        send_rejection_email,
        to_email=to_email,
        owner_name=owner_name,
        company_name=company_name,
        reason=reason,
        backend=backend,
    )
