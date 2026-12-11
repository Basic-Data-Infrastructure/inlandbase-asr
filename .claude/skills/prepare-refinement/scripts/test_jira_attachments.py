"""Credential-free tests for jira_attachments.py.

Run from the repository root:

    python3 -m unittest discover -s .claude/skills/prepare-refinement/scripts -p 'test_*.py'
"""
from __future__ import annotations

import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.request import Request

sys.path.insert(0, str(Path(__file__).parent))

import jira_attachments  # noqa: E402


class FakeResponse:
    def __init__(self, body: bytes, headers: dict[str, str] | None = None, status: int = 200):
        self.body = body
        self.headers = headers or {}
        self.status = status

    def read(self, size: int = -1) -> bytes:
        if size < 0:
            size = len(self.body)
        result, self.body = self.body[:size], self.body[size:]
        return result

    def getcode(self) -> int:
        return self.status

    def close(self) -> None:
        pass

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()


class FakeOpener:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests: list[Request] = []

    def open(self, request: Request, timeout: int):
        self.requests.append(request)
        if not self.responses:
            raise AssertionError("unexpected HTTP request")
        return self.responses.pop(0)


def issue_response(*attachments: dict) -> FakeResponse:
    return FakeResponse(json.dumps({"fields": {"attachment": list(attachments)}}).encode())


def attachment(attachment_id="12", filename="layout.png", size=4, mime_type="image/png"):
    return {"id": attachment_id, "filename": filename, "size": size, "mimeType": mime_type}


def client_with(opener: FakeOpener) -> jira_attachments.JiraAttachmentClient:
    return jira_attachments.JiraAttachmentClient("person@example.org", "test-token", opener)


class FakeEstimateModule:
    """Stands in for jira-set-estimate.py's acli login lookup."""

    def __init__(self, site="topsectorlogistiek.atlassian.net", fail=False):
        self.site, self.fail, self.calls = site, fail, 0

    def resolve_acli(self, explicit):
        return "acli-comp"

    def get_credentials(self, acli_cmd):
        self.calls += 1
        if self.fail:
            print("FAILED: could not find Jira credentials")
            raise SystemExit(1)
        return self.site, "acli@example.org", "acli-token"


NO_ENV_CREDENTIALS = {"JIRA_EMAIL": "", "JIRA_API_TOKEN": ""}


class CredentialsAndMetadata(unittest.TestCase):
    def test_missing_credentials_fail_without_an_http_request(self):
        with patch.dict(os.environ, NO_ENV_CREDENTIALS), \
                patch.object(jira_attachments, "_load_estimate_module", return_value=FakeEstimateModule(fail=True)):
            with self.assertRaisesRegex(jira_attachments.AttachmentError, "JIRA_EMAIL and JIRA_API_TOKEN"):
                jira_attachments.JiraAttachmentClient.from_environment()

    def test_failed_acli_lookup_keeps_stdout_free_for_json(self):
        with patch.dict(os.environ, NO_ENV_CREDENTIALS), \
                patch.object(jira_attachments, "_load_estimate_module", return_value=FakeEstimateModule(fail=True)), \
                patch("sys.stdout", new_callable=io.StringIO) as stdout, \
                patch("sys.stderr", new_callable=io.StringIO):
            with self.assertRaises(jira_attachments.AttachmentError):
                jira_attachments.JiraAttachmentClient.from_environment()
        self.assertEqual("", stdout.getvalue())

    def test_without_environment_credentials_the_acli_login_is_used(self):
        estimate = FakeEstimateModule(site="https://topsectorlogistiek.atlassian.net/")
        opener = FakeOpener(issue_response())
        with patch.dict(os.environ, NO_ENV_CREDENTIALS), \
                patch.object(jira_attachments, "_load_estimate_module", return_value=estimate):
            jira_attachments.JiraAttachmentClient.from_environment(opener).list_attachments("COMP-1891")
        self.assertEqual("Basic YWNsaUBleGFtcGxlLm9yZzphY2xpLXRva2Vu", opener.requests[0].get_header("Authorization"))

    def test_environment_credentials_win_over_the_acli_login(self):
        estimate = FakeEstimateModule()
        opener = FakeOpener(issue_response())
        with patch.dict(os.environ, {"JIRA_EMAIL": "person@example.org", "JIRA_API_TOKEN": "test-token"}), \
                patch.object(jira_attachments, "_load_estimate_module", return_value=estimate):
            jira_attachments.JiraAttachmentClient.from_environment(opener).list_attachments("COMP-1891")
        self.assertEqual(0, estimate.calls)
        self.assertEqual("Basic cGVyc29uQGV4YW1wbGUub3JnOnRlc3QtdG9rZW4=", opener.requests[0].get_header("Authorization"))

    def test_acli_login_for_another_site_is_refused(self):
        with patch.dict(os.environ, NO_ENV_CREDENTIALS), \
                patch.object(jira_attachments, "_load_estimate_module",
                             return_value=FakeEstimateModule(site="other.atlassian.net")):
            with self.assertRaisesRegex(jira_attachments.AttachmentError, "other.atlassian.net"):
                jira_attachments.JiraAttachmentClient.from_environment()

    def test_listing_uses_pinned_host_auth_and_only_attachment_metadata(self):
        opener = FakeOpener(issue_response(attachment()))
        found = client_with(opener).list_attachments("COMP-1891")

        self.assertEqual([{
            "id": "12", "filename": "layout.png", "size": 4, "mime_type": "image/png",
        }], found)
        request = opener.requests[0]
        self.assertEqual(
            "https://topsectorlogistiek.atlassian.net/rest/api/3/issue/COMP-1891?fields=attachment",
            request.full_url,
        )
        self.assertEqual("Basic cGVyc29uQGV4YW1wbGUub3JnOnRlc3QtdG9rZW4=", request.get_header("Authorization"))

    def test_invalid_issue_key_is_rejected_before_a_request(self):
        opener = FakeOpener()
        with self.assertRaisesRegex(jira_attachments.AttachmentError, "issue key"):
            client_with(opener).list_attachments("COMP-1/../other")
        self.assertEqual([], opener.requests)

    def test_malformed_attachment_metadata_is_reported(self):
        opener = FakeOpener(FakeResponse(b'{"fields": {"attachment": [{"id": "bad"}]}}'))
        with self.assertRaisesRegex(jira_attachments.AttachmentError, "invalid attachment metadata"):
            client_with(opener).list_attachments("COMP-1891")


class DownloadAndCleanup(unittest.TestCase):
    def test_download_writes_to_temporary_workspace_and_cleanup_removes_it(self):
        opener = FakeOpener(issue_response(attachment()), FakeResponse(b"image"))
        result = client_with(opener).download_attachment("COMP-1891", "12", 25)
        path = Path(result["path"])
        workspace = Path(result["workspace"])
        try:
            self.assertEqual("downloaded", result["status"])
            self.assertEqual(b"image", path.read_bytes())
            self.assertEqual(".png", path.suffix)
            self.assertEqual("https://topsectorlogistiek.atlassian.net/rest/api/3/attachment/content/12", opener.requests[1].full_url)
        finally:
            jira_attachments.cleanup_workspace(str(workspace))
        self.assertFalse(workspace.exists())

    def test_declared_size_over_limit_is_rejected_before_content_request(self):
        opener = FakeOpener(issue_response(attachment(size=26)))
        with self.assertRaisesRegex(jira_attachments.AttachmentError, "configured limit is 25 bytes"):
            client_with(opener).download_attachment("COMP-1891", "12", 25)
        self.assertEqual(1, len(opener.requests))

    def test_stream_over_limit_is_rejected_and_workspace_is_removed(self):
        opener = FakeOpener(issue_response(attachment(size=2)), FakeResponse(b"abc"))
        created = jira_attachments._create_workspace
        workspaces = []

        def capture_workspace():
            workspace = created()
            workspaces.append(workspace)
            return workspace

        with patch.object(jira_attachments, "_create_workspace", side_effect=capture_workspace):
            with self.assertRaisesRegex(jira_attachments.AttachmentError, "exceeds the configured 2-byte limit"):
                client_with(opener).download_attachment("COMP-1891", "12", 2)
        self.assertFalse(workspaces[0].exists())

    def test_attachment_must_be_listed_on_the_selected_issue(self):
        opener = FakeOpener(issue_response(attachment("12")))
        with self.assertRaisesRegex(jira_attachments.AttachmentError, "not listed on this issue"):
            client_with(opener).download_attachment("COMP-1891", "13", 25)
        self.assertEqual(1, len(opener.requests))

    def test_unsupported_format_is_not_downloaded(self):
        opener = FakeOpener(issue_response(attachment(filename="installer.exe")))
        with self.assertRaisesRegex(jira_attachments.AttachmentError, "format is not supported"):
            client_with(opener).download_attachment("COMP-1891", "12", 25)
        self.assertEqual(1, len(opener.requests))

    def test_html_login_page_is_not_saved_as_evidence(self):
        opener = FakeOpener(
            issue_response(attachment()),
            FakeResponse(b"<html>login</html>", {"Content-Type": "text/html"}),
        )
        created = jira_attachments._create_workspace
        workspaces = []

        def capture_workspace():
            workspace = created()
            workspaces.append(workspace)
            return workspace

        with patch.object(jira_attachments, "_create_workspace", side_effect=capture_workspace):
            with self.assertRaisesRegex(jira_attachments.AttachmentError, "HTML page"):
                client_with(opener).download_attachment("COMP-1891", "12", 25)
        self.assertFalse(workspaces[0].exists())

    def test_unexpected_content_type_is_rejected_and_workspace_is_removed(self):
        opener = FakeOpener(
            issue_response(attachment()),
            FakeResponse(b"not an image", {"Content-Type": "application/x-executable"}),
        )
        created = jira_attachments._create_workspace
        workspaces = []

        def capture_workspace():
            workspace = created()
            workspaces.append(workspace)
            return workspace

        with patch.object(jira_attachments, "_create_workspace", side_effect=capture_workspace):
            with self.assertRaisesRegex(jira_attachments.AttachmentError, "content type is not supported"):
                client_with(opener).download_attachment("COMP-1891", "12", 25)
        self.assertFalse(workspaces[0].exists())

    def test_cleanup_refuses_unmarked_or_non_workspace_paths(self):
        with tempfile.TemporaryDirectory() as unrelated:
            with self.assertRaisesRegex(jira_attachments.AttachmentError, "outside a Jira attachment workspace"):
                jira_attachments.cleanup_workspace(unrelated)
            self.assertTrue(Path(unrelated).exists())


class RedirectSecurity(unittest.TestCase):
    def test_cross_host_https_redirect_does_not_forward_authorization(self):
        request = Request("https://topsectorlogistiek.atlassian.net/content")
        request.add_unredirected_header("Authorization", "Basic secret")
        redirect = jira_attachments.HttpsRedirectHandler().redirect_request(
            request, None, 302, "Found", {}, "https://cdn.example.org/file",
        )
        self.assertIsNone(redirect.get_header("Authorization"))

    def test_same_host_redirect_to_another_port_does_not_forward_authorization(self):
        request = Request("https://topsectorlogistiek.atlassian.net/content")
        request.add_unredirected_header("Authorization", "Basic secret")
        redirect = jira_attachments.HttpsRedirectHandler().redirect_request(
            request, None, 302, "Found", {}, "https://topsectorlogistiek.atlassian.net:8443/file",
        )
        self.assertIsNone(redirect.get_header("Authorization"))

    def test_same_host_https_redirect_preserves_authorization(self):
        request = Request("https://topsectorlogistiek.atlassian.net/content")
        request.add_unredirected_header("Authorization", "Basic secret")
        redirect = jira_attachments.HttpsRedirectHandler().redirect_request(
            request, None, 302, "Found", {}, "https://topsectorlogistiek.atlassian.net/file",
        )
        self.assertEqual("Basic secret", redirect.get_header("Authorization"))

    def test_http_or_credential_bearing_redirect_is_rejected(self):
        request = Request("https://topsectorlogistiek.atlassian.net/content")
        handler = jira_attachments.HttpsRedirectHandler()
        for target in (
            "http://cdn.example.org/file",
            "https://user:password@cdn.example.org/file",
        ):
            with self.subTest(target=target), self.assertRaises(jira_attachments.AttachmentError):
                handler.redirect_request(request, None, 302, "Found", {}, target)


if __name__ == "__main__":
    unittest.main()
