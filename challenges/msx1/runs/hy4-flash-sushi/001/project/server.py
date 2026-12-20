#!/usr/bin/env python3
"""Tiny static server for the MSX1 browser emulator.

It serves this directory over HTTP (needed because browsers block fetch()
from file://) and generates bios/index.json and rom/index.json dynamically
so newly added ROMs appear in the emulator's drop-downs.

    python3 server.py            # http://localhost:8000
    python3 server.py 8080
"""

from __future__ import annotations

import argparse
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class MSXHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        parts = self.path.split("?", 1)[0].strip("/").split("/")
        if len(parts) == 2 and parts[0] in ("bios", "rom") and parts[1] == "index.json":
            directory = ROOT / parts[0]
            files = {}
            if directory.is_dir():
                for path in sorted(directory.iterdir()):
                    if not path.is_file() or path.name == "index.json":
                        continue
                    if path.suffix.lower() not in (".rom", ".bin", ".mx1", ".msx"):
                        continue
                    files[path.name] = path.stat().st_size
            payload = json.dumps({"files": files}, indent=2).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        super().do_GET()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", nargs="?", type=int, default=8000)
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()

    handler = partial(MSXHandler)
    with ThreadingHTTPServer((args.host, args.port), handler) as server:
        print(f"MSX1 emulator: http://{args.host}:{args.port}/")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")


if __name__ == "__main__":
    main()
