"""Forward Supabase Auth mail, branding only the RO Survivors code template."""

import asyncio
import hmac
import json
import logging
import os
import re
import signal
import smtplib
import ssl
import sys
import threading
from contextlib import contextmanager, suppress
from email import policy
from email.headerregistry import Address
from email.parser import BytesParser
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from aiosmtpd.controller import Controller
from aiosmtpd.smtp import AuthResult, LoginPassword

GAME_HEADER = b'<meta name="ro-survivors-auth-mail" content="verification-code">'
GAME_SUBJECT = "RO Survivors 登入驗證碼"
SIGNUP_HEADER = b'<meta name="ro-survivors-auth-mail" content="signup-code">'
SIGNUP_SUBJECT = "RO Survivors 註冊驗證碼"
RESET_HEADER = b'<meta name="ro-survivors-auth-mail" content="password-reset-code">'
RESET_SUBJECT = "RO Survivors 重設密碼驗證碼"
GAME_TEMPLATES = {
    GAME_SUBJECT: GAME_HEADER,
    SIGNUP_SUBJECT: SIGNUP_HEADER,
    RESET_SUBJECT: RESET_HEADER,
}
FROM_HEADER = re.compile(rb"^From:[^\r\n]*(?:\r\n[ \t][^\r\n]*)*", re.IGNORECASE | re.MULTILINE)
LOG = logging.getLogger("ro-auth-mail")


def brand_message(raw, allowed_sender, game_sender=None):
    message = BytesParser(policy=policy.default).parsebytes(raw, headersonly=True)
    marker = GAME_TEMPLATES.get(str(message.get("Subject", "")))
    if marker is None:
        return raw, None

    message = BytesParser(policy=policy.default).parsebytes(raw)
    if not any(part.get_content_type() == "text/html" and marker in (part.get_payload(decode=True) or b"")
               for part in message.walk()):
        return raw, None

    senders = message.get_all("From", [])
    if len(senders) != 1 or len(senders[0].addresses) != 1:
        raise ValueError("Expected exactly one From address")
    address = senders[0].addresses[0].addr_spec
    if address.casefold() != allowed_sender.casefold():
        raise ValueError("Unexpected From address")

    headers, separator, body = raw.partition(b"\r\n\r\n")
    if not separator:
        raise ValueError("Expected an SMTP message with a header and body")
    sender = game_sender or address
    branded = ("From: " + str(Address(display_name="RO Survivors", addr_spec=sender))).encode("ascii")
    updated, count = FROM_HEADER.subn(lambda _: branded, headers)
    if count != 1:
        raise ValueError("Expected exactly one From header")
    return updated + separator + body, sender


class Upstream:
    def __init__(self):
        self.host = os.environ["UPSTREAM_SMTP_HOST"]
        self.port = int(os.environ["UPSTREAM_SMTP_PORT"])
        self.username = os.environ["UPSTREAM_SMTP_USER"]
        self.password = os.environ["UPSTREAM_SMTP_PASS"]
        self.tls = ssl.create_default_context()

    @contextmanager
    def connect(self):
        if self.port in (465, 2465):
            client = smtplib.SMTP_SSL(self.host, self.port, timeout=10, context=self.tls)
        else:
            client = smtplib.SMTP(self.host, self.port, timeout=10)
        try:
            if not isinstance(client, smtplib.SMTP_SSL):
                client.starttls(context=self.tls)
            client.login(self.username, self.password)
            yield client
        finally:
            # Once DATA was accepted, a late connection close must not trigger a resend.
            with suppress(OSError, smtplib.SMTPException):
                client.quit()
            client.close()

    def send(self, sender, recipients, message, options):
        with self.connect() as client:
            client.sendmail(sender, recipients, message, mail_options=options)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        return None


class CloudflareEmail:
    def __init__(self, account_id, token):
        if not re.fullmatch(r"[a-f0-9]{32}", account_id):
            raise ValueError("Expected a Cloudflare account ID")
        self.url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/email/sending/send"
        self.token = token
        self.opener = build_opener(NoRedirect())

    def send(self, sender, recipients, raw, _options):
        message = BytesParser(policy=policy.default).parsebytes(raw)
        html = message.get_body(("html",))
        if html is None:
            raise smtplib.SMTPDataError(554, "Game verification email is missing its HTML body")
        data = {
            "from": {"address": sender, "name": "RO Survivors"},
            "to": recipients[0],
            "subject": str(message["Subject"]),
            "html": html.get_content(),
        }
        plain = message.get_body(("plain",))
        if plain is not None:
            data["text"] = plain.get_content()
        request = Request(self.url, data=json.dumps(data).encode(), headers={
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
        })
        try:
            with self.opener.open(request, timeout=10) as response:
                result = json.load(response)
        except HTTPError as error:
            status = 451 if error.code == 429 or error.code >= 500 else 554
            error.close()
            raise smtplib.SMTPDataError(status, "Cloudflare Email Sending declined the request") from None
        except (OSError, ValueError):
            raise smtplib.SMTPDataError(451, "Cloudflare Email Sending returned no usable response") from None

        if not isinstance(result, dict):
            raise smtplib.SMTPDataError(451, "Cloudflare Email Sending returned an unexpected response")
        delivery = result.get("result") or {}
        if not isinstance(delivery, dict):
            raise smtplib.SMTPDataError(451, "Cloudflare Email Sending returned an unexpected delivery status")
        if not result.get("success") or not delivery.get("message_id"):
            raise smtplib.SMTPDataError(554, "Cloudflare Email Sending did not accept the message")
        if delivery.get("permanent_bounces") or delivery.get("suppressed_recipients"):
            raise smtplib.SMTPDataError(550, "Cloudflare Email Sending refused the recipient")


class Relay:
    def __init__(self, sender, deliver, game_sender=None, deliver_game=None):
        self.sender = sender
        self.deliver = deliver
        self.game_sender = game_sender
        self.deliver_game = deliver_game or deliver
        self.limit = asyncio.Semaphore(6)

    async def handle_MAIL(self, server, session, envelope, address, mail_options):
        if address.casefold() != self.sender.casefold():
            return "553 Sender address is not permitted"
        envelope.mail_from = address
        envelope.mail_options.extend(mail_options)
        return "250 OK"

    async def handle_RCPT(self, server, session, envelope, address, rcpt_options):
        # Supabase Auth submits one recipient per transactional email.
        if envelope.rcpt_tos:
            return "452 One recipient per authentication message"
        envelope.rcpt_tos.append(address)
        return "250 OK"

    async def handle_DATA(self, server, session, envelope):
        try:
            message, branded_sender = brand_message(envelope.original_content, self.sender, self.game_sender)
        except (ValueError, UnicodeError):
            return "554 Invalid sender header"
        options = [option for option in envelope.mail_options if option.upper() in {"SMTPUTF8", "BODY=8BITMIME"}]
        if self.limit.locked():
            return "451 Authentication mail queue is busy"
        async with self.limit:
            try:
                deliver = self.deliver_game if branded_sender is not None else self.deliver
                sender = branded_sender or envelope.mail_from
                await asyncio.to_thread(deliver, sender, envelope.rcpt_tos, message, options)
            except smtplib.SMTPRecipientsRefused as error:
                code = next(iter(error.recipients.values()))[0]
                LOG.warning("Upstream rejected a recipient with SMTP status %s", code)
                return "550 Recipient refused" if code >= 500 else "451 Temporary recipient refusal"
            except smtplib.SMTPDataError as error:
                LOG.warning("Upstream rejected a message with SMTP status %s", error.smtp_code)
                return "554 Message refused" if error.smtp_code >= 500 else "451 Temporary message refusal"
            except (OSError, smtplib.SMTPException) as error:
                LOG.warning("Upstream SMTP failed: %s", type(error).__name__)
                return "451 Authentication mail upstream is unavailable"
        return "250 OK"


def create_controller(host, port, username, password, sender, deliver, tls, game_sender=None, deliver_game=None):
    user_bytes, password_bytes = username.encode(), password.encode()

    def authenticate(server, session, envelope, mechanism, credentials):
        if isinstance(credentials, LoginPassword):
            matches_user = hmac.compare_digest(credentials.login, user_bytes)
            matches_password = hmac.compare_digest(credentials.password, password_bytes)
            if matches_user and matches_password:
                return AuthResult(success=True, auth_data=username)
        return AuthResult(success=False, handled=False)

    return Controller(Relay(sender, deliver, game_sender, deliver_game), hostname=host, port=port, data_size_limit=1024 * 1024,
                      tls_context=tls, require_starttls=True, authenticator=authenticate, auth_required=True,
                      enable_SMTPUTF8=True, timeout=30)


def main():
    logging.basicConfig(level=logging.WARNING)
    upstream = Upstream()
    game_sender = os.environ.get("GAME_EMAIL_SENDER")
    account_id = os.environ.get("GAME_CF_ACCOUNT_ID")
    token = os.environ.get("GAME_CF_API_TOKEN")
    game = None
    if game_sender or account_id or token:
        if not all((game_sender, account_id, token)):
            raise ValueError("Cloudflare game email requires a sender, account ID and API token")
        parts = Address(addr_spec=game_sender)
        if not parts.username or not parts.domain or not game_sender.isascii():
            raise ValueError("Expected a complete ASCII game sender address")
        game = CloudflareEmail(account_id, token)
    if sys.argv[1:] == ["check-upstream"]:
        with upstream.connect() as client:
            code, _ = client.noop()
            if code != 250:
                raise RuntimeError("SMTP upstream did not acknowledge NOOP")
        print("Shared SMTP upstream accepted TLS, credentials and NOOP")
        return

    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain("/tls/server.pem", "/tls/server-key.pem")
    listener = create_controller(os.environ["RELAY_BIND"], 1025, os.environ["RELAY_SMTP_USER"],
                                 os.environ["RELAY_SMTP_PASS"], os.environ["UPSTREAM_SMTP_SENDER"],
                                 upstream.send, tls, game_sender, game.send if game else None)
    stopping = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stopping.set())
    signal.signal(signal.SIGTERM, lambda *_: stopping.set())
    listener.start()
    try:
        stopping.wait()
    finally:
        listener.stop()


if __name__ == "__main__":
    main()
