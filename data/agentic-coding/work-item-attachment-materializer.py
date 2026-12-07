"""Materialize one public GitHub attachment in the caller's shell."""
import hashlib
import http.client
import json
import os
import re
import signal
import struct
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as xml

MAX_BYTES = 2 * 1024 * 1024
MAX_TEXT = 4096
MAX_PIXELS = 12_000_000
PUBLIC_URL = re.compile(
    r"https://(?:github\.com/user-attachments/assets/"
    r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
    r"|user-images\.githubusercontent\.com/[0-9]+/[A-Za-z0-9_.-]+)"
)
REDIRECT_HOSTS = {
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-production-user-asset-6210df.s3.amazonaws.com",
}
SVG = "{http://www.w3.org/2000/svg}"


class Unavailable(Exception):
    pass


class PublicRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 3
    max_repeats = 1

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urlsplit(newurl)
        if target.scheme != "https" or (
            not PUBLIC_URL.fullmatch(newurl) and target.netloc not in REDIRECT_HOSTS
        ):
            raise Unavailable("AttachmentRedirectRefused")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url):
    if not PUBLIC_URL.fullmatch(url):
        raise Unavailable("AttachmentOriginUnsupported")
    opener = urllib.request.build_opener(PublicRedirect())
    try:
        # Use the public URL and no credential or user-provided request header.
        with opener.open(url, timeout=8) as response:
            media = response.headers.get_content_type()
            if media not in {"image/png", "image/svg+xml"}:
                raise Unavailable("AttachmentMediaUnsupported")
            size = response.headers.get("Content-Length")
            if size is not None and (not size.isdecimal() or int(size) > MAX_BYTES):
                raise Unavailable("AttachmentByteLimit")
            data = response.read(MAX_BYTES + 1)
    except http.client.IncompleteRead:
        raise Unavailable("AttachmentIncompleteDownload") from None
    except (OSError, ValueError, http.client.HTTPException):
        raise Unavailable("AttachmentDownloadFailed") from None
    if len(data) > MAX_BYTES:
        raise Unavailable("AttachmentByteLimit")
    if not data or (size is not None and int(size) != len(data)):
        raise Unavailable("AttachmentIncompleteDownload")
    return media, data


def svg_text(data):
    try:
        source = data.decode("utf-8-sig")
        # SVG is parsed as static XML. Do not resolve entities, load resources,
        # render markup, evaluate scripts, or infer diagram relationships.
        if re.search(r"<!\s*(?:DOCTYPE|ENTITY)", source):
            raise Unavailable("AttachmentSvgDeclarationRefused")
        root = xml.fromstring(source)
    except (UnicodeError, xml.ParseError):
        raise Unavailable("AttachmentMediaMismatch") from None
    if root.tag != SVG + "svg":
        raise Unavailable("AttachmentMediaMismatch")
    containers = {SVG + name for name in ("svg", "g", "a", "switch")}
    labels = {SVG + name for name in ("text", "title", "desc")}
    inline = {SVG + name for name in ("tspan", "a")}
    lines = []
    stack = [iter((root,))]
    while stack:
        node = next(stack[-1], None)
        if node is None:
            stack.pop()
            continue
        if node.tag in labels:
            parts = [node.text or ""]
            text_stack = [(iter(node), "")]
            while text_stack:
                children, tail = text_stack[-1]
                child = next(children, None)
                if child is None:
                    parts.append(tail)
                    text_stack.pop()
                elif child.tag in inline:
                    parts.append(child.text or "")
                    text_stack.append((iter(child), child.tail or ""))
                else:
                    parts.append(child.tail or "")
            lines.append("".join(parts))
        elif node.tag in containers:
            stack.append(iter(node))
    return "\n".join(line.strip() for line in lines if line.strip())


def png_text(data):
    if len(data) < 33 or data[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR":
        raise Unavailable("AttachmentMediaMismatch")
    width, height = struct.unpack(">II", data[16:24])
    if not (0 < width <= 8192 and 0 < height <= 8192 and width * height <= MAX_PIXELS):
        raise Unavailable("AttachmentPixelLimit")
    languages = os.environ.get("FORMAL_AI_ATTACHMENT_OCR_LANGUAGES", "eng")
    if not re.fullmatch(r"[a-z0-9_]+(?:\+[a-z0-9_]+){0,3}", languages):
        raise Unavailable("AttachmentOcrUnavailable")
    try:
        result = subprocess.run(
            ["tesseract", "stdin", "stdout", "-l", languages],
            input=data, capture_output=True, timeout=12, check=True,
            env={**os.environ, "OMP_THREAD_LIMIT": "1"},
        )
        return result.stdout.decode("utf-8")
    except (OSError, subprocess.SubprocessError, UnicodeError):
        raise Unavailable("AttachmentOcrUnavailable") from None


def materialize(url):
    media, data = fetch(url)
    receipt = {"mediaType": media, "byteLength": len(data), "sourceIdentity": hashlib.sha256(data).hexdigest()}
    try:
        text = png_text(data) if media == "image/png" else svg_text(data)
        text = text.replace("\r\n", "\n").strip()
        if not text:
            raise Unavailable("AttachmentNoObservedText")
        if len(text.encode("utf-8")) > MAX_TEXT:
            raise Unavailable("AttachmentTextLimit")
        if any(ord(char) < 32 and char not in "\n\t" for char in text):
            raise Unavailable("AttachmentTextInvalid")
    except Unavailable as error:
        # A download can be observed even if a supported extractor is unavailable.
        if str(error) not in {"AttachmentMediaMismatch", "AttachmentSvgDeclarationRefused", "AttachmentPixelLimit"}:
            return {**receipt, "status": "unavailable", "reason": str(error)}
        raise
    method = "ocr" if media == "image/png" else "svg-text"
    return {**receipt, "status": "observed", "extraction": {"method": method, "uncertain": method == "ocr", "text": text}}


def deadline(_signal, _frame):
    raise Unavailable("AttachmentDeadlineExceeded")


if __name__ == "__main__":
    url, identity = sys.argv[1:]
    signal.signal(signal.SIGALRM, deadline)
    signal.alarm(22)
    try:
        observation = materialize(url)
    except Unavailable as error:
        observation = {"status": "unavailable", "reason": str(error)}
    finally:
        signal.alarm(0)
    print("FORMAL_AI_ATTACHMENT_V1 " + json.dumps({
        "schema": "formal-ai-work-item-attachment/v1",
        "url": url,
        "requestIdentity": identity,
        **observation,
    }, ensure_ascii=False))
