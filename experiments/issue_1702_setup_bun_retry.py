"""Exercise the real setup-bun entrypoint against one failed asset request."""

import io
import os
from pathlib import Path
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from tempfile import TemporaryDirectory
from threading import Thread
from zipfile import ZipFile, ZipInfo


def tiny_bun_archive():
    buffer = io.BytesIO()
    executable = ZipInfo("bun-linux-x64/bun")
    executable.create_system = 3
    executable.external_attr = 0o100755 << 16
    with ZipFile(buffer, "w") as archive:
        archive.writestr(executable, "#!/bin/sh\necho 1.4.2\n")
    return buffer.getvalue()


class AssetHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.server.requests += 1
        if self.server.requests == 1:
            self.send_error(403)
            return
        self.send_response(200)
        self.send_header("Content-Length", str(len(self.server.archive)))
        self.end_headers()
        self.wfile.write(self.server.archive)


def main(node, action):
    with TemporaryDirectory(prefix="setup-bun-retry-") as temporary:
        workspace = Path(temporary)
        (workspace / ".bun-version").write_text("1.4.2\n")
        environment = {"PATH": os.defpath, "HOME": temporary, "RUNNER_TEMP": temporary}
        for name in ("GITHUB_OUTPUT", "GITHUB_PATH", "GITHUB_STATE"):
            file = workspace / name
            file.touch()
            environment[name] = str(file)

        with HTTPServer(("127.0.0.1", 0), AssetHandler) as server:
            server.requests = 0
            server.archive = tiny_bun_archive()
            thread = Thread(target=server.serve_forever)
            thread.start()
            environment.update({
                "INPUT_BUN-VERSION-FILE": ".bun-version",
                "INPUT_BUN-DOWNLOAD-URL": f"http://127.0.0.1:{server.server_port}/bun-linux-x64.zip",
                "INPUT_NO-CACHE": "true",
            })

            def setup_bun():
                return subprocess.run(
                    [node, action], cwd=workspace, env=environment,
                    text=True, capture_output=True, timeout=20,
                )

            try:
                first = setup_bun()
                assert first.returncode == 1 and "Unexpected HTTP response: 403" in first.stdout, first
                assert server.requests == 1, server.requests
                assert "bun-path" not in (workspace / "GITHUB_OUTPUT").read_text()
                print("First setup failed with HTTP 403 after one request and emitted no executable path.")

                second = setup_bun()
                assert second.returncode == 0 and server.requests == 2, second
                executable = workspace / ".bun" / "bin" / "bun"
                version = subprocess.check_output([executable, "--version"], text=True, timeout=5).strip()
                assert version == "1.4.2", version
                print(f"One fresh setup request installed the pinned fixture executable ({version}).")
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(f"usage: {sys.argv[0]} <node> <setup-bun dist/setup/index.js>")
    main(*(str(Path(argument).resolve()) for argument in sys.argv[1:]))
