#!/usr/bin/env python3
"""List and download Jira attachments for manual inspection.

Credentials come from JIRA_EMAIL and JIRA_API_TOKEN when both are set, otherwise from
the acli login that jira-set-estimate.py resolves (ACLI=acli-comp; on macOS the token
sits in the keychain). Downloads are kept in a
marked temporary workspace until the cleanup command removes that workspace.
"""
from __future__ import annotations

import argparse
import base64
import contextlib
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile
import uuid
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

JIRA_BASE_URL = "https://topsectorlogistiek.atlassian.net"
DEFAULT_MAX_BYTES = 25_000_000
MAX_METADATA_BYTES = 10_000_000
READ_TIMEOUT_SECONDS = 30
WORKSPACE_PREFIX = "jira-attachments-"
WORKSPACE_MARKER = ".jira-attachment-workspace"
ISSUE_KEY_RE = re.compile(r"[A-Za-z][A-Za-z0-9_]*-\d+\Z")
ATTACHMENT_ID_RE = re.compile(r"\d+\Z")
READABLE_EXTENSIONS = {
    ".bmp", ".csv", ".docx", ".gif", ".jpeg", ".jpg", ".json", ".md",
    ".pdf", ".png", ".pptx", ".text", ".tif", ".tiff", ".txt", ".webp",
    ".xlsx",
}
READABLE_CONTENT_TYPES = {
    "application/json", "application/octet-stream", "application/pdf", "application/zip",
    "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/x-zip-compressed", "binary/octet-stream", "image/bmp", "image/gif",
    "image/jpeg", "image/png", "image/tiff", "image/webp", "image/x-ms-bmp", "image/x-tiff",
    "text/csv", "text/markdown", "text/plain",
}
SENSITIVE_HEADERS = {"authorization", "proxy-authorization", "cookie", "set-cookie"}


class AttachmentError(Exception):
    """An expected failure that can be reported without exposing credentials."""


class HttpsRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Allow HTTPS redirects, but never send credentials to another host."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urlsplit(newurl)
        origin = urllib.parse.urlsplit(req.full_url)
        if target.scheme.lower() != "https" or not target.hostname or target.username or target.password:
            raise AttachmentError("Jira returned a redirect that is not a safe HTTPS URL")

        try:
            cross_origin = (target.hostname.lower(), target.port) != ((origin.hostname or "").lower(), origin.port)
        except ValueError:
            raise AttachmentError("Jira returned a redirect that is not a safe HTTPS URL") from None
        copied_headers: dict[str, str] = {}
        for source in (req.headers, req.unredirected_hdrs):
            for name, value in source.items():
                if name.lower() == "host":
                    continue
                if cross_origin and name.lower() in SENSITIVE_HEADERS:
                    continue
                copied_headers[name] = value

        return urllib.request.Request(newurl, headers=copied_headers, method="GET")


def _load_estimate_module() -> Any:
    script = Path(__file__).with_name("jira-set-estimate.py")
    spec = importlib.util.spec_from_file_location("jira_set_estimate", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _acli_credentials() -> tuple[str, str]:
    """Reuse jira-set-estimate.py's acli login lookup, so ACLI=acli-comp works here too."""
    missing = AttachmentError(
        "no Jira credentials: set JIRA_EMAIL and JIRA_API_TOKEN, or log in with acli-comp "
        "where acli keeps its token in the OS keychain (macOS); acli on Linux encrypts it "
        "in its own config, which this helper cannot read"
    )
    try:
        module = _load_estimate_module()
        # its die() writes a verdict line to stdout; keep stdout for this helper's JSON
        with contextlib.redirect_stdout(sys.stderr):
            module.ACLI = module.resolve_acli(None)
            site, email, api_token = module.get_credentials(module.ACLI)
    except (SystemExit, OSError, AttributeError, ImportError):
        raise missing from None
    expected = urllib.parse.urlsplit(JIRA_BASE_URL).hostname
    found = re.sub(r"^https?://", "", str(site).strip(), flags=re.I).rstrip("/").lower()
    if found != expected:
        raise AttachmentError(f"the acli login is for {found}, not {expected}; set ACLI=acli-comp")
    return email, api_token


def validate_issue_key(issue_key: str) -> str:
    if not ISSUE_KEY_RE.fullmatch(issue_key):
        raise AttachmentError("issue key must look like PROJECT-123")
    return issue_key


def validate_attachment_id(attachment_id: str) -> str:
    if not ATTACHMENT_ID_RE.fullmatch(str(attachment_id)):
        raise AttachmentError("attachment ID must contain digits only")
    return str(attachment_id)


def _response_status(response: Any) -> int:
    status = getattr(response, "status", None)
    if status is None:
        status = response.getcode()
    return int(status)


def _response_content_type(response: Any) -> str:
    headers = getattr(response, "headers", {})
    return str(headers.get("Content-Type", "")).split(";", 1)[0].strip().lower()


def _safe_filename_suffix(filename: str) -> str:
    basename = filename.replace("\\", "/").rsplit("/", 1)[-1]
    return Path(basename).suffix.lower()


def _is_html(data: bytes) -> bool:
    prefix = data[:1024].lower()
    return any(marker in prefix for marker in (b"<!doctype html", b"<html", b"<head", b"<body", b"<form"))


def _parse_max_bytes(value: str) -> int:
    try:
        limit = int(value)
    except (TypeError, ValueError):
        raise AttachmentError("maximum download size must be a positive number of bytes") from None
    if limit <= 0:
        raise AttachmentError("maximum download size must be a positive number of bytes")
    return limit


def _default_max_bytes() -> int:
    configured = os.environ.get("JIRA_ATTACHMENT_MAX_BYTES", str(DEFAULT_MAX_BYTES))
    return _parse_max_bytes(configured)


class JiraAttachmentClient:
    def __init__(self, email: str, api_token: str, opener: Any | None = None):
        if not email or not api_token:
            raise AttachmentError(
                "JIRA_EMAIL and JIRA_API_TOKEN are required; configure them securely, then retry"
            )
        self.opener = opener or urllib.request.build_opener(HttpsRedirectHandler())
        encoded = base64.b64encode(f"{email}:{api_token}".encode("utf-8")).decode("ascii")
        self._authorization = f"Basic {encoded}"

    @classmethod
    def from_environment(cls, opener: Any | None = None) -> JiraAttachmentClient:
        email, api_token = os.environ.get("JIRA_EMAIL", ""), os.environ.get("JIRA_API_TOKEN", "")
        if not (email and api_token):
            email, api_token = _acli_credentials()
        return cls(email, api_token, opener)

    def _open(self, url: str, accept: str):
        request = urllib.request.Request(url, headers={"Accept": accept}, method="GET")
        request.add_unredirected_header("Authorization", self._authorization)
        try:
            response = self.opener.open(request, timeout=READ_TIMEOUT_SECONDS)
        except urllib.error.HTTPError as error:
            raise AttachmentError(f"Jira returned HTTP {error.code}") from None
        except (urllib.error.URLError, TimeoutError, OSError):
            raise AttachmentError("could not reach Jira; check network access and issue permissions") from None

        if not 200 <= _response_status(response) < 300:
            response.close()
            raise AttachmentError(f"Jira returned HTTP {_response_status(response)}")
        return response

    def list_attachments(self, issue_key: str) -> list[dict[str, Any]]:
        issue_key = validate_issue_key(issue_key)
        url = f"{JIRA_BASE_URL}/rest/api/3/issue/{urllib.parse.quote(issue_key, safe='-')}?fields=attachment"
        with self._open(url, "application/json") as response:
            payload = response.read(MAX_METADATA_BYTES + 1)
        if len(payload) > MAX_METADATA_BYTES:
            raise AttachmentError("Jira attachment metadata exceeded the response size limit")
        try:
            issue = json.loads(payload)
            attachments = issue["fields"]["attachment"]
        except (json.JSONDecodeError, KeyError, TypeError):
            raise AttachmentError("Jira returned invalid attachment metadata") from None
        if not isinstance(attachments, list):
            raise AttachmentError("Jira returned invalid attachment metadata")

        result = []
        for attachment in attachments:
            try:
                attachment_id = validate_attachment_id(attachment["id"])
                filename = attachment["filename"]
                size = attachment["size"]
                mime_type = attachment.get("mimeType", "")
                if not isinstance(filename, str) or not filename or type(size) is not int or size < 0:
                    raise AttachmentError("Jira returned invalid attachment metadata")
                if not isinstance(mime_type, str):
                    mime_type = ""
            except (AttachmentError, KeyError, TypeError):
                raise AttachmentError("Jira returned invalid attachment metadata") from None
            result.append({
                "id": attachment_id,
                "filename": filename,
                "size": size,
                "mime_type": mime_type,
            })
        return result

    def download_attachment(self, issue_key: str, attachment_id: str, max_bytes: int) -> dict[str, Any]:
        issue_key = validate_issue_key(issue_key)
        attachment_id = validate_attachment_id(attachment_id)
        max_bytes = _parse_max_bytes(str(max_bytes))
        attachments = self.list_attachments(issue_key)
        attachment = next((item for item in attachments if item["id"] == attachment_id), None)
        if attachment is None:
            raise AttachmentError("attachment ID is not listed on this issue")
        if attachment["size"] > max_bytes:
            raise AttachmentError(
                f"attachment is {attachment['size']} bytes; configured limit is {max_bytes} bytes"
            )

        suffix = _safe_filename_suffix(attachment["filename"])
        if suffix not in READABLE_EXTENSIONS:
            raise AttachmentError("attachment format is not supported for local inspection")

        workspace = _create_workspace()
        target = workspace / f"attachment-{attachment_id}{suffix}"
        url = f"{JIRA_BASE_URL}/rest/api/3/attachment/content/{attachment_id}"
        try:
            with self._open(url, "*/*") as response:
                content_type = _response_content_type(response)
                if content_type == "text/html":
                    raise AttachmentError("Jira returned an HTML page instead of attachment content")
                if content_type and content_type not in READABLE_CONTENT_TYPES:
                    raise AttachmentError("attachment content type is not supported for local inspection")
                content_length = getattr(response, "headers", {}).get("Content-Length")
                if content_length:
                    try:
                        if int(content_length) > max_bytes:
                            raise AttachmentError(
                                f"attachment exceeds the configured {max_bytes}-byte limit"
                            )
                    except ValueError:
                        raise AttachmentError("Jira returned an invalid content length") from None
                size = _write_bounded(response, target, max_bytes)
            if size == 0:
                raise AttachmentError("attachment is empty")
            with target.open("rb") as downloaded:
                if _is_html(downloaded.read(1024)):
                    raise AttachmentError("Jira returned an HTML page instead of attachment content")
        except Exception:
            try:
                cleanup_workspace(str(workspace))
            except AttachmentError:
                pass
            raise

        return {
            "status": "downloaded",
            "issue": issue_key,
            "attachment_id": attachment_id,
            "filename": attachment["filename"],
            "size": size,
            "path": str(target),
            "workspace": str(workspace),
            "content_type": content_type,
        }


def _write_bounded(response: Any, target: Path, max_bytes: int) -> int:
    total = 0
    try:
        with target.open("xb") as output:
            while True:
                try:
                    chunk = response.read(min(64 * 1024, max_bytes - total + 1))
                except OSError:
                    raise AttachmentError("could not read attachment content") from None
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise AttachmentError(f"attachment exceeds the configured {max_bytes}-byte limit")
                output.write(chunk)
    except OSError:
        raise AttachmentError("could not write the temporary attachment") from None
    return total


def _create_workspace() -> Path:
    workspace = Path(tempfile.mkdtemp(prefix=WORKSPACE_PREFIX))
    try:
        (workspace / WORKSPACE_MARKER).write_text(str(uuid.uuid4()), encoding="ascii")
    except OSError:
        shutil.rmtree(workspace, ignore_errors=True)
        raise AttachmentError("could not create the temporary attachment workspace") from None
    return workspace


def cleanup_workspace(workspace_path: str) -> None:
    candidate = Path(workspace_path).expanduser()
    if candidate.is_symlink():
        raise AttachmentError("refusing to clean up a symbolic link")
    try:
        resolved = candidate.resolve(strict=True)
        temp_root = Path(tempfile.gettempdir()).resolve(strict=True)
    except OSError:
        raise AttachmentError("temporary attachment workspace does not exist") from None
    if resolved.parent != temp_root or not resolved.name.startswith(WORKSPACE_PREFIX):
        raise AttachmentError("refusing to remove a path outside a Jira attachment workspace")
    marker = resolved / WORKSPACE_MARKER
    if marker.is_symlink() or not marker.is_file():
        raise AttachmentError("refusing to remove a directory without a Jira attachment marker")
    try:
        shutil.rmtree(resolved)
    except OSError:
        raise AttachmentError("could not remove the temporary attachment workspace") from None


def _write_json(value: Any) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=2))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Inspect Jira attachments without retaining repository copies.")
    commands = parser.add_subparsers(dest="command", required=True)
    listing = commands.add_parser("list", help="list attachment metadata for one or more issues")
    listing.add_argument("issue_keys", nargs="+", metavar="ISSUE-KEY")
    download = commands.add_parser("download", help="download one selected attachment to a temporary workspace")
    download.add_argument("issue_key", metavar="ISSUE-KEY")
    download.add_argument("attachment_id", metavar="ATTACHMENT-ID")
    download.add_argument("--max-bytes", type=int, default=None, help="maximum bytes (default: 25,000,000; JIRA_ATTACHMENT_MAX_BYTES can override)")
    cleanup = commands.add_parser("cleanup", help="remove a workspace created by this helper")
    cleanup.add_argument("workspace")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        if args.command == "cleanup":
            cleanup_workspace(args.workspace)
            _write_json({"status": "cleaned", "workspace": args.workspace})
            return 0

        client = JiraAttachmentClient.from_environment()
        if args.command == "list":
            results = []
            failed = False
            for issue_key in args.issue_keys:
                try:
                    results.append({"issue": validate_issue_key(issue_key), "attachments": client.list_attachments(issue_key)})
                except AttachmentError as error:
                    failed = True
                    results.append({"issue": issue_key, "error": str(error)})
            _write_json(results)
            return 1 if failed else 0

        max_bytes = args.max_bytes if args.max_bytes is not None else _default_max_bytes()
        result = client.download_attachment(args.issue_key, args.attachment_id, max_bytes)
        _write_json(result)
        return 0
    except AttachmentError as error:
        print(f"attachment error: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
