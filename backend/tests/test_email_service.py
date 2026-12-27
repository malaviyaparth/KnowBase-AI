import logging
from unittest.mock import MagicMock

import pytest
from fastapi import BackgroundTasks

from app.core import config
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
    assert "console" in caplog.text.lower()


def test_smtp_backend_rejects_partial_auth_credentials():
    backend = email_service.SMTPEmailBackend(
        host="smtp.example.com",
        port=587,
        username="mailer@example.com",
        password="",
        from_email="no-reply@example.com",
    )
    payload = email_service.render_activation_email(
        to_email="user@example.com",
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        raw_token="tok-partial",
    )
    with pytest.raises(RuntimeError, match="SMTP_USER and SMTP_PASSWORD"):
        backend.send(payload)


def test_send_activation_email_can_raise_on_error_without_leaking_secrets(caplog):
    class BrokenBackend:
        def send(self, payload):
            raise ConnectionError("SMTP unreachable")

    secret_token = "SECRET_RAISE_TOKEN_XYZ"
    with caplog.at_level(logging.ERROR):
        with pytest.raises(email_service.EmailDeliveryError):
            email_service.send_activation_email(
                to_email="user@example.com",
                purpose=ActionTokenPurpose.ADMIN_INVITE,
                raw_token=secret_token,
                backend=BrokenBackend(),
                raise_on_error=True,
            )

    assert "Failed to send activation email" in caplog.text
    assert secret_token not in caplog.text
    assert "/activate#token=" not in caplog.text


def test_refresh_email_settings_reloads_modified_dotenv_and_resolves_backend(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text("EMAIL_BACKEND=console\n", encoding="utf-8")

    saved_attrs = {
        "EMAIL_BACKEND": config.EMAIL_BACKEND,
        "SMTP_HOST": config.SMTP_HOST,
        "SMTP_PORT": config.SMTP_PORT,
        "SMTP_USER": config.SMTP_USER,
        "SMTP_PASSWORD": config.SMTP_PASSWORD,
        "SMTP_FROM": config.SMTP_FROM,
        "FRONTEND_URL": config.FRONTEND_URL,
        "INVITE_EXPIRE_HOURS": config.INVITE_EXPIRE_HOURS,
        "PASSWORD_RESET_EXPIRE_HOURS": config.PASSWORD_RESET_EXPIRE_HOURS,
        "_env_file_mtime_ns": config._env_file_mtime_ns,
    }
    try:
        monkeypatch.setattr(config, "ENV_FILE_PATH", env_file)
        monkeypatch.setattr(config, "_env_file_mtime_ns", None)

        import os

        assert isinstance(email_service.get_email_backend(), email_service.ConsoleEmailBackend)

        prev_mtime = env_file.stat().st_mtime_ns
        env_file.write_text(
            "EMAIL_BACKEND=smtp\n"
            "SMTP_HOST=smtp.example.com\n"
            "SMTP_PORT=587\n"
            "SMTP_USER=bot@example.com\n"
            "SMTP_PASSWORD=app-pass\n"
            "SMTP_FROM=bot@example.com\n",
            encoding="utf-8",
        )
        os.utime(env_file, ns=(prev_mtime + 1_000_000, prev_mtime + 1_000_000))
        backend = email_service.get_email_backend()
        assert isinstance(backend, email_service.SMTPEmailBackend)
        assert backend.host == "smtp.example.com"
        assert backend.username == "bot@example.com"
    finally:
        for attr, value in saved_attrs.items():
            setattr(config, attr, value)
