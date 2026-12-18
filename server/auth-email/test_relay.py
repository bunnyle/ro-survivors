import io
import json
import smtplib
import socket
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser

from relay import (
    CloudflareEmail, GAME_HEADER, GAME_SUBJECT, GAME_TEMPLATES, RESET_SUBJECT,
    SIGNUP_SUBJECT, brand_message, create_controller,
)

SENDER = "noreply@example.test"
GAME_SENDER = "noreply@ro.example.test"
RECIPIENT = "player@example.test"
OTP = "012345"


def message(subject, marked=False):
    item = EmailMessage(policy=policy.SMTP)
    item["From"] = f"xAI Dating <{SENDER}>"
    item["To"] = RECIPIENT
    item["Subject"] = subject
    item.set_content(f"Verification code {OTP}")
    marker = GAME_HEADER.decode() if marked else ""
    item.add_alternative(f"<html><head>{marker}</head><body>驗證碼 {OTP}</body></html>",
                         subtype="html", cte="quoted-printable")
    return item.as_bytes()


class MailRelayTest(unittest.TestCase):
    def test_same_subject_without_template_marker_keeps_xai_message(self):
        for subject in ("xAI Dating sign-in link", *GAME_TEMPLATES):
            raw = message(subject)
            self.assertEqual(brand_message(raw, SENDER, GAME_SENDER), (raw, None))

    def test_template_marker_and_subject_only_replace_from(self):
        original = message(GAME_SUBJECT, marked=True)
        branded, branded_sender = brand_message(original, SENDER)
        self.assertEqual(branded_sender, SENDER)
        self.assertEqual(branded, original.replace(
            f"From: xAI Dating <{SENDER}>".encode(), f"From: RO Survivors <{SENDER}>".encode(), 1
        ))
        parsed = BytesParser(policy=policy.default).parsebytes(branded)
        self.assertEqual(parsed["From"].addresses[0].display_name, "RO Survivors")
        self.assertEqual(parsed["From"].addresses[0].addr_spec, SENDER)
        self.assertIn(OTP, parsed.get_body(("html",)).get_content())

    def test_marker_under_another_subject_is_untouched(self):
        raw = message("xAI Dating sign-in link", marked=True)
        self.assertEqual(brand_message(raw, SENDER, GAME_SENDER), (raw, None))

    def check_game_template(self, filename, subject):
        template = Path(__file__).with_name(filename).read_text(encoding="utf-8")
        self.assertEqual(template.count("{{ .Token }}"), 1)
        html = template.replace("{{ .Token }}", OTP)
        self.assertIn(GAME_TEMPLATES[subject].decode(), html)
        self.assertIn(f"<title>{subject}</title>", html)
        self.assertNotIn("登入", html)
        original = BytesParser(policy=policy.SMTP).parsebytes(message(subject))
        original.get_body(("html",)).set_content(html, subtype="html", cte="quoted-printable")
        raw = original.as_bytes()
        branded, sender = brand_message(raw, SENDER, GAME_SENDER)
        self.assertEqual(sender, GAME_SENDER)
        parsed = BytesParser(policy=policy.default).parsebytes(branded)
        self.assertEqual(str(parsed["Subject"]), subject)
        self.assertIn(OTP, parsed.get_body(("html",)).get_content())
        for other in GAME_TEMPLATES.keys() - {subject}:
            original.replace_header("Subject", other)
            wrong_pair = original.as_bytes()
            self.assertEqual(brand_message(wrong_pair, SENDER, GAME_SENDER), (wrong_pair, None))
        wrong_marker = message(subject, marked=True)
        self.assertEqual(brand_message(wrong_marker, SENDER, GAME_SENDER), (wrong_marker, None))
        return html

    def test_password_reset_uses_the_game_address_only_with_its_own_subject_and_marker(self):
        self.assertEqual(RESET_SUBJECT, "RO Survivors 重設密碼驗證碼")
        html = self.check_game_template("ro-survivors-reset-code.html", RESET_SUBJECT)
        self.assertIn("重設密碼驗證碼", html)

    def test_signup_email_uses_registration_instructions_and_the_game_sender(self):
        self.assertEqual(SIGNUP_SUBJECT, "RO Survivors 註冊驗證碼")
        html = self.check_game_template("ro-survivors-signup-code.html", SIGNUP_SUBJECT)
        self.assertIn("註冊驗證碼</h1>", html)
        self.assertIn("驗證並註冊", html)
        self.assertNotIn("重設密碼", html)

    def test_branded_message_rejects_mismatched_from_address(self):
        raw = message(GAME_SUBJECT, marked=True).replace(SENDER.encode(), b"other@example.test", 1)
        with self.assertRaises(ValueError):
            brand_message(raw, SENDER)

    def test_cloudflare_sends_the_game_code_with_the_game_address(self):
        provider = CloudflareEmail("0123456789abcdef" * 2, "test-token")
        branded, sender = brand_message(message(GAME_SUBJECT, marked=True), SENDER, GAME_SENDER)
        reply = io.BytesIO(json.dumps({"success": True, "result": {"message_id": "test-id", "queued": [RECIPIENT]}}).encode())
        with patch.object(provider.opener, "open", return_value=reply) as request:
            provider.send(sender, [RECIPIENT], branded, [])
        outgoing = request.call_args.args[0]
        data = json.loads(outgoing.data)
        self.assertEqual(outgoing.host, "api.cloudflare.com")
        self.assertEqual(data["from"], {"address": GAME_SENDER, "name": "RO Survivors"})
        self.assertEqual(data["to"], RECIPIENT)
        self.assertEqual(data["subject"], GAME_SUBJECT)
        self.assertIn(OTP, data["html"])
        self.assertIn(OTP, data["text"])

    def test_cloudflare_rate_limit_is_retryable(self):
        provider = CloudflareEmail("0123456789abcdef" * 2, "test-token")
        branded, sender = brand_message(message(GAME_SUBJECT, marked=True), SENDER, GAME_SENDER)
        failure = HTTPError(provider.url, 429, "Rate limited", {}, None)
        with patch.object(provider.opener, "open", side_effect=failure):
            with self.assertRaises(smtplib.SMTPDataError) as error:
                provider.send(sender, [RECIPIENT], branded, [])
        self.assertEqual(error.exception.smtp_code, 451)

    def test_smtp_requires_auth_and_forwards_only_the_authorized_sender(self):
        delivered = []
        sent = threading.Event()

        def deliver(sender, recipients, raw, options):
            delivered.append(("shared", sender, recipients, raw))
            sent.set()

        def deliver_game(sender, recipients, raw, options):
            delivered.append(("game", sender, recipients, raw))
            sent.set()

        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
        with tempfile.TemporaryDirectory() as folder:
            key = Path(folder) / "key.pem"
            certificate = Path(folder) / "cert.pem"
            subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                            "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
                            "-keyout", key, "-out", certificate], check=True, capture_output=True)
            tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            tls.load_cert_chain(certificate, key)
            client_tls = ssl.create_default_context(cafile=certificate)
        controller = create_controller("127.0.0.1", port, "internal", "test-secret", SENDER,
                                       deliver, tls, GAME_SENDER, deliver_game)
        controller.start()
        self.addCleanup(controller.stop)
        xai = message("xAI Dating sign-in link")
        with smtplib.SMTP("127.0.0.1", port, timeout=5) as client:
            with self.assertRaises(smtplib.SMTPSenderRefused) as not_encrypted:
                client.sendmail(SENDER, [RECIPIENT], xai)
            self.assertEqual(not_encrypted.exception.smtp_code, 530)
            client.starttls(context=client_tls)
            with self.assertRaises(smtplib.SMTPSenderRefused):
                client.sendmail(SENDER, [RECIPIENT], xai)
            with self.assertRaises(smtplib.SMTPAuthenticationError):
                client.login("internal", "wrong-secret")

        with smtplib.SMTP("127.0.0.1", port, timeout=5) as client:
            client.starttls(context=client_tls)
            client.login("internal", "test-secret")
            with self.assertRaises(smtplib.SMTPSenderRefused):
                client.sendmail("other@example.test", [RECIPIENT], xai)
            client.sendmail(SENDER, [RECIPIENT], xai)
            client.sendmail(SENDER, [RECIPIENT], message(GAME_SUBJECT, marked=True))

        self.assertTrue(sent.wait(1))
        self.assertEqual(len(delivered), 2)
        self.assertEqual(delivered[0], ("shared", SENDER, [RECIPIENT], xai))
        self.assertEqual(delivered[1][:3], ("game", GAME_SENDER, [RECIPIENT]))
        self.assertIn(f"From: RO Survivors <{GAME_SENDER}>".encode(), delivered[1][3])


if __name__ == "__main__":
    unittest.main()
