import logging
from unittest.mock import MagicMock

from fastapi import BackgroundTasks

from app.core.constants import ActionTokenPurpose
from app.services import email_service
from app.services.token_service import build_activation_link


def test_build_activation_link_uses_fragment_and_strips_trailing_slash():
    link = build_activation_link("abc123", frontend_url="http://localhost:5173/")
    assert link == "http://localhost:5173/activate#token=abc123"


def test_render_activation_email_escapes_html_and_sanitizes_headers():
    payload = email_service.render_activation_email(
        to_email="Alice@Example.COM\r\nBcc: evil@attacker.com",
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        raw_token="raw_tok_value",
        full_name='<script>alert("xss")</script>',
        company_name='Acme & "Co" <Inc>',
        role_name="Manager<img src=x>",
        expire_hours=48,
        frontend_url="https://app.knowbase.ai/",
    )

    assert "\r" not in payload.subject and "\n" not in payload.subject
    assert "https://app.knowbase.ai/activate#token=raw_tok_value" in payload.text_body
    assert "https://app.knowbase.ai/activate#token=raw_tok_value" in payload.html_body
    assert "<script>" not in payload.html_body
    assert "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;" in payload.html_body
    assert "Acme &amp; &quot;Co&quot; &lt;Inc&gt;" in payload.html_body
    assert "Manager&lt;img src=x&gt;" in payload.html_body


def test_smtp_email_backend_uses_starttls_and_logs_in(monkeypatch):
    mock_smtp_instance = MagicMock()
    mock_smtp_cm = MagicMock()
    mock_smtp_cm.__enter__.return_value = mock_smtp_instance
    mock_smtp_cls = MagicMock(return_value=mock_smtp_cm)
    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp_cls)

    backend = email_service.SMTPEmailBackend(
        host="smtp.example.com",
        port=587,
        username="mailer",
        password="super-secret-smtp-password",
        from_email="no-reply@example.com",
    )
    payload = email_service.render_activation_email(
        to_email="user@example.com",
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        raw_token="tok-123",
        full_name="Jane Doe",
    )
    backend.send(payload)

    mock_smtp_cls.assert_called_once()
    mock_smtp_instance.starttls.assert_called_once()
    mock_smtp_instance.login.assert_called_once_with("mailer", "super-secret-smtp-password")
    mock_smtp_instance.send_message.assert_called_once()


def test_smtp_email_backend_port_465_uses_smtp_ssl(monkeypatch):
    mock_ssl_instance = MagicMock()
    mock_ssl_cm = MagicMock()
    mock_ssl_cm.__enter__.return_value = mock_ssl_instance
    mock_ssl_cls = MagicMock(return_value=mock_ssl_cm)
    monkeypatch.setattr(email_service.smtplib, "SMTP_SSL", mock_ssl_cls)

    backend = email_service.SMTPEmailBackend(
        host="smtp.example.com",
        port=465,
        username="mailer",
        password="secret",
        from_email="no-reply@example.com",
    )
    payload = email_service.render_activation_email(
        to_email="user@example.com",
        purpose=ActionTokenPurpose.PASSWORD_RESET,
        raw_token="tok-456",
    )
    backend.send(payload)

    mock_ssl_cls.assert_called_once()
    mock_ssl_instance.login.assert_called_once_with("mailer", "secret")
    mock_ssl_instance.send_message.assert_called_once()


def test_send_activation_email_logs_failures_without_leaking_secrets(caplog):
    class BrokenBackend:
        def send(self, payload):
            raise ConnectionError("SMTP unreachable")

    secret_token = "SECRET_RAW_TOKEN_VALUE_XYZ"
    with caplog.at_level(logging.ERROR):
        ok = email_service.send_activation_email(
            to_email="user@example.com",
            purpose=ActionTokenPurpose.OWNER_ACTIVATION,
            raw_token=secret_token,
            company_name="Acme",
            backend=BrokenBackend(),
        )

    assert ok is False
    assert "Failed to send activation email" in caplog.text
    assert secret_token not in caplog.text
    assert "/activate#token=" not in caplog.text


def test_console_backend_and_background_tasks_never_log_tokens(caplog):
    console = email_service.ConsoleEmailBackend()
    tasks = BackgroundTasks()
    secret_token = "RAW_TOKEN_DO_NOT_LOG"

    email_service.enqueue_activation_email(
        tasks,
        to_email="user@example.com",
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        raw_token=secret_token,
        full_name="Test User",
        backend=console,
    )

    assert len(tasks.tasks) == 1
    with caplog.at_level(logging.INFO):
        task = tasks.tasks[0]
        task.func(*task.args, **task.kwargs)

    assert len(console.sent_messages) == 1
    assert secret_token in console.sent_messages[0].text_body
    assert secret_token not in caplog.text
    assert "/activate#token=" not in caplog.text
