"""Probe node-gyp's header download diagnostics with bounded loopback responses.

Run with the path to node-gyp 12.4.0's bin/node-gyp.js. This only exercises
header installation, with no external requests or compilation.
"""

import argparse
import os
from pathlib import Path
import socketserver
import subprocess
import tempfile
from threading import Thread


RESPONSES = {
    'empty': b'Content-Length: 0\r\n\r\n',
    'short': b'Content-Length: 12\r\n\r\n\x1f\x8b',
    'invalid-gzip': b'Content-Length: 3\r\n\r\nbad',
    'unfinished-chunked': b'Transfer-Encoding: chunked\r\n\r\n2\r\n\x1f\x8b\r\n',
}


def probe(node, node_gyp, response):
    requests = []

    class HeaderResponse(socketserver.StreamRequestHandler):
        def handle(self):
            self.connection.settimeout(2)
            requests.append(self.rfile.readline(512).decode('ascii').strip())
            for _ in range(32):
                if self.rfile.readline(512) in (b'\r\n', b''):
                    break
            self.wfile.write(b'HTTP/1.1 200 OK\r\nConnection: close\r\n' + response)

    with socketserver.TCPServer(('127.0.0.1', 0), HeaderResponse) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()
        base = f'http://127.0.0.1:{server.server_address[1]}'
        try:
            with tempfile.TemporaryDirectory(prefix='node-gyp-response-') as work:
                result = subprocess.run(
                    [node, node_gyp, 'install', '--target=22.23.5',
                     f'--dist-url={base}', f'--devdir={work}',
                     '--loglevel=verbose', '--noproxy=*'],
                    cwd=work,
                    env={'PATH': os.environ['PATH'], 'HOME': work, 'TMPDIR': work},
                    text=True, capture_output=True, timeout=15, check=False,
                )
        finally:
            server.shutdown()
            thread.join()
    assert requests and all('/node-v22.23.5-headers.tar.gz ' in req for req in requests)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('node_gyp', type=lambda value: str(Path(value).resolve(strict=True)))
    parser.add_argument('--node', default='node')
    args = parser.parse_args()
    for label, response in RESPONSES.items():
        result = probe(args.node, args.node_gyp, response)
        print(f'{label} exit={result.returncode}\n{result.stdout}{result.stderr}')


if __name__ == '__main__':
    main()
