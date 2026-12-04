from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from threading import Thread
import zlib

import pytest


SOURCE = Path(__file__).resolve().parents[4]


def _resolve_cli(name):
    installed = shutil.which(name)
    if installed:
        return [installed]
    if os.environ.get("CLI_ANYTHING_FORCE_INSTALLED") == "1":
        raise RuntimeError(f"{name} missing from PATH. Run pip install -e ./agent-harness.")
    return [sys.executable, "-m", "cli_anything.device_simulator"]


@pytest.fixture
def page():
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            requests.append((self.path, self.headers.get("User-Agent")))
            html = b"""<!doctype html>
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <style>
                @media (prefers-color-scheme: dark) {
                    body { background: #000 url('/dark') }
                }
              </style>
              <body>Device Preview fixture</body>"""
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            if self.path == "/":
                self.wfile.write(html)

        def log_message(self, *_args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/", requests
        finally:
            server.shutdown()
            thread.join()


def verify_png(path):
    data = path.read_bytes()
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    offset = 8
    chunks = []
    while offset < len(data):
        size = struct.unpack_from(">I", data, offset)[0]
        end = offset + 8 + size
        kind = data[offset + 4:offset + 8]
        assert zlib.crc32(data[offset + 4:end]) == struct.unpack_from(">I", data, end)[0]
        chunks.append(kind)
        offset = end + 4
    assert chunks[0] == b"IHDR" and chunks[-1] == b"IEND" and b"IDAT" in chunks
    print(f"WebKit PNG: {path} ({len(data):,} bytes)")
    return struct.unpack_from(">II", data, 16)


class TestCLISubprocess:
    CLI_BASE = _resolve_cli("cli-anything-device-simulator")

    def run_cli(self, *args, check=True, input=None, env=None):
        return subprocess.run(
            [*self.CLI_BASE, "--source", str(SOURCE), *args],
            check=check, text=True, capture_output=True, timeout=45, input=input, env=env,
        )

    def test_help(self):
        result = self.run_cli("--help")
        assert "preview" in result.stdout and "--json" in result.stdout

    def test_devices(self):
        result = self.run_cli("--json", "device", "list")
        assert "iPhone 15" in json.loads(result.stdout)["devices"]

    def test_invalid_target(self, tmp_path):
        output = tmp_path / "invalid.png"
        result = self.run_cli("--json", "preview", "screenshot", "file:///tmp/local",
                              str(output), check=False)
        assert result.returncode != 0
        assert "HTTP or HTTPS" in json.loads(result.stderr)["error"]
        assert not output.exists()

    def test_screenshot(self, tmp_path, page):
        url, requests = page
        output = tmp_path / "output with spaces.png"
        args = ("--json", "preview", "screenshot", url, str(output),
                "--device", "iPhone 15", "--landscape", "--appearance", "dark")
        result = json.loads(self.run_cli(*args).stdout)
        width, height = verify_png(output)
        assert width > height
        assert (result["output"], result["format"]) == (str(output), "png")
        assert (result["width"], result["height"]) == (width, height)
        assert (result["device"], result["label"]) == ("iPhone 15", "iPhone 15 landscape")
        assert result["cutout"] == "dynamic-island"
        assert any("iPhone" in agent for path, agent in requests if path == "/")
        assert any(path == "/dark" for path, _ in requests)
        original = output.read_bytes()
        assert self.run_cli(*args, check=False).returncode != 0
        assert output.read_bytes() == original
        output.write_bytes(b"old content")
        self.run_cli(*args, "--overwrite")
        assert verify_png(output) == (width, height)

    def test_retina_screenshot(self, tmp_path, page):
        url, _ = page
        output = tmp_path / "retina.png"
        result = json.loads(self.run_cli("--json", "preview", "screenshot", url, str(output),
                                         "--retina", "--reduced-motion", "reduce").stdout)
        scale = result["deviceScaleFactor"]
        assert verify_png(output) == (result["viewport"]["width"] * scale,
                                      result["viewport"]["height"] * scale)

    def test_device_details(self):
        result = self.run_cli("--json", "device", "list", "--details")
        specs = {spec["name"]: spec for spec in json.loads(result.stdout)["devices"]}
        assert specs["iPhone SE"]["cutout"] == "home-button"
        assert specs["iPhone 15"]["safeArea"]["top"] > 0

    def test_unknown_device_reports_code(self, tmp_path):
        result = self.run_cli("--json", "preview", "screenshot", "http://127.0.0.1:9",
                              str(tmp_path / "x.png"), "--device", "Pixel 7", check=False)
        assert result.returncode == 1
        assert json.loads(result.stderr)["code"] == "UNKNOWN_DEVICE"

    def test_bundle(self, tmp_path, page):
        url, requests = page
        capture = ("--json", "preview", "capture", url, "--root", str(tmp_path))
        latest = ("--json", "preview", "latest", "--root", str(tmp_path))
        assert self.run_cli(*latest, check=False).returncode != 0
        first = json.loads(self.run_cli(*capture).stdout)
        second = json.loads(self.run_cli(*capture).stdout)
        assert first["bundle_id"] != second["bundle_id"]
        assert second["protocol_version"] == "preview-bundle/v1"
        assert second["source"]["url"] == url
        artifact, = second["artifacts"]
        image = Path(second["_bundle_dir"]) / artifact["path"]
        assert artifact["role"] == "hero"
        assert verify_png(image) == (artifact["width"], artifact["height"])
        assert artifact["bytes"] == image.stat().st_size
        summary = json.loads(Path(second["_summary_path"]).read_text())
        assert summary["device"]["device"] == "iPhone 15"
        manifest = json.loads(Path(second["_manifest_path"]).read_text())
        assert manifest["bundle_id"] == second["bundle_id"]
        assert Path(second["_summary_path"]).is_file()
        request_count = len(requests)
        assert json.loads(self.run_cli(*latest).stdout) == second
        assert len(requests) == request_count

    def test_repl(self):
        result = self.run_cli("--json", input="device list\npreview recipes\nexit\n")
        devices, recipes = map(json.loads, result.stdout.splitlines())
        assert "iPhone 15" in devices["devices"]
        assert recipes["recipes"][0]["name"] == "viewport"
