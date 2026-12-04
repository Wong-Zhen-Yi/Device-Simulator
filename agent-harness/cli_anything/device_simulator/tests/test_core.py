import json
from pathlib import Path
import subprocess

import pytest

from cli_anything.device_simulator.core import capture
from cli_anything.device_simulator.utils.device_simulator_backend import (
    Backend, BackendError, RenderOptions, resolve_entry,
)
from cli_anything.device_simulator.utils.preview_bundle import BundleStore

REPO = Path(__file__).resolve().parents[4]


def make_backend(tmp_path, monkeypatch):
    (tmp_path / "device-preview.mjs").touch()
    monkeypatch.setattr("shutil.which", lambda name: "/example/node")
    return Backend(tmp_path)


def test_explicit_source(tmp_path):
    with pytest.raises(BackendError, match="checkout not found") as error:
        resolve_entry(tmp_path)
    assert error.value.code == "CHECKOUT_NOT_FOUND"
    entry = tmp_path / "device-preview.mjs"
    entry.touch()
    assert resolve_entry(tmp_path) == entry


def test_native_arguments_request_json(tmp_path, monkeypatch):
    backend = make_backend(tmp_path, monkeypatch)
    output = Path("/example/output with spaces.png")
    reply = {"output": str(output), "format": "png", "width": 2202, "height": 1029}

    def run(args, **kwargs):
        assert args == [
            "/example/node", str(backend.entry), "--json",
            "--appearance", "dark", "--reduced-motion", "reduce",
            "--device", "iPhone 15", "--landscape", "--locale", "de-DE",
            "--timezone", "Europe/Berlin", "--screenshot", str(output),
            "--retina", "--full-page", "--", "http://127.0.0.1:8000",
        ]
        assert kwargs["timeout"] == 90
        return subprocess.CompletedProcess(args, 0, json.dumps(reply) + "\n", "")

    monkeypatch.setattr("subprocess.run", run)
    options = RenderOptions("iPhone 15", True, "dark", "reduce", "de-DE", "Europe/Berlin")
    assert backend.screenshot("http://127.0.0.1:8000", output, options,
                              retina=True, full_page=True) == reply


def test_open_waits_without_timeout(tmp_path, monkeypatch):
    backend = make_backend(tmp_path, monkeypatch)

    def run(args, **kwargs):
        assert kwargs["timeout"] is None
        assert "--screenshot" not in args
        return subprocess.CompletedProcess(args, 0, '{"status": "closed"}', "")

    monkeypatch.setattr("subprocess.run", run)
    assert backend.open("https://example.com", RenderOptions()) == {"status": "closed"}


def test_native_failure_keeps_error_code(tmp_path, monkeypatch):
    backend = make_backend(tmp_path, monkeypatch)
    stderr = json.dumps({"error": 'Unknown iPhone profile "Pixel 7".', "code": "UNKNOWN_DEVICE"})
    monkeypatch.setattr("subprocess.run", lambda *args, **kw:
                        subprocess.CompletedProcess(args, 1, "", stderr + "\n"))
    with pytest.raises(BackendError, match="Unknown iPhone profile") as error:
        backend.list_devices()
    assert error.value.code == "UNKNOWN_DEVICE"


def test_native_failure_without_json(tmp_path, monkeypatch):
    backend = make_backend(tmp_path, monkeypatch)
    monkeypatch.setattr("subprocess.run", lambda *args, **kw:
                        subprocess.CompletedProcess(args, 1, "", "node crashed\n"))
    with pytest.raises(BackendError, match="node crashed") as error:
        backend.list_devices()
    assert error.value.code == "ERROR"


@pytest.mark.parametrize("stdout", ["Saved file.png", "[1, 2]", ""])
def test_rejects_output_that_is_not_a_json_object(tmp_path, monkeypatch, stdout):
    backend = make_backend(tmp_path, monkeypatch)
    monkeypatch.setattr("subprocess.run", lambda *args, **kw:
                        subprocess.CompletedProcess(args, 0, stdout, ""))
    with pytest.raises(BackendError) as error:
        backend.list_devices()
    assert error.value.code == "BAD_OUTPUT"


class FakeBackend:
    def __init__(self, fail=False):
        self.fail = fail

    def screenshot(self, url, output, options, *, retina=False, full_page=False):
        if self.fail:
            raise BackendError("render failed", "NAVIGATION_FAILED")
        output.write_bytes(b"\x89PNG fake")
        return {"output": str(output), "format": "png", "width": 393, "height": 659,
                "device": "iPhone 15", "label": "iPhone 15", "cutout": "dynamic-island"}


def test_capture_publishes_bundle_from_backend_result(tmp_path):
    manifest = capture.capture(FakeBackend(), "http://example.test", tmp_path,
                               RenderOptions(appearance="dark"))
    bundle = Path(manifest["_bundle_dir"])
    artifact, = manifest["artifacts"]
    assert artifact == {"media_type": "image/png", "artifact_id": "viewport", "role": "hero",
                        "kind": "image", "label": "iPhone 15", "width": 393, "height": 659,
                        "path": "artifacts/viewport.png", "bytes": 9}
    assert manifest["source"]["url"] == "http://example.test"
    assert manifest["context"]["appearance"] == "dark"
    summary = json.loads((bundle / "summary.json").read_text())
    assert summary["device"]["cutout"] == "dynamic-island"
    assert json.loads((bundle / "manifest.json").read_text())["bundle_id"] == manifest["bundle_id"]
    assert capture.latest(tmp_path) == manifest


def test_failed_render_publishes_nothing(tmp_path):
    with pytest.raises(BackendError, match="render failed"):
        capture.capture(FakeBackend(fail=True), "http://example.test", tmp_path, RenderOptions())
    recipe_parent = tmp_path / "device-simulator"
    assert [path.name for path in recipe_parent.iterdir()] == ["viewport"]
    assert list((recipe_parent / "viewport").iterdir()) == []
    with pytest.raises(RuntimeError, match="No viewport bundle"):
        capture.latest(tmp_path)


def _write_manifest(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), encoding="utf-8")


GOOD = {"software": "device-simulator", "recipe": "viewport", "status": "ok"}


def _store_with_newest(tmp_path, newest):
    store = BundleStore("device-simulator", "viewport", tmp_path)
    _write_manifest(store.directory / "a-old" / "manifest.json", GOOD)
    _write_manifest(store.directory / "z-new" / "manifest.json", newest)
    return store


@pytest.mark.parametrize("bad", [None, [], "text", 3])
def test_latest_skips_non_object_manifest(tmp_path, bad):
    manifest = _store_with_newest(tmp_path, bad).latest()
    assert manifest["_bundle_dir"].endswith("a-old")


@pytest.mark.parametrize("summary_path", [None, 3, ["x"], "../../escape.json", "/etc/passwd"])
def test_latest_skips_bad_summary_path(tmp_path, summary_path):
    manifest = _store_with_newest(tmp_path, {**GOOD, "summary_path": summary_path}).latest()
    assert manifest["_bundle_dir"].endswith("a-old")


@pytest.mark.parametrize("field,value", [("status", "failed"), ("recipe", "other"),
                                         ("software", "other")])
def test_latest_skips_unpublished_or_foreign_manifest(tmp_path, field, value):
    manifest = _store_with_newest(tmp_path, {**GOOD, field: value}).latest()
    assert manifest["_bundle_dir"].endswith("a-old")


def test_packaged_skill_matches_repository_skill():
    packaged = REPO / "agent-harness" / "cli_anything" / "device_simulator" / "skills" / "SKILL.md"
    published = REPO / "skills" / "cli-anything-device-simulator" / "SKILL.md"
    if not published.is_file():
        pytest.skip("installed outside the checkout")
    assert packaged.read_text() == published.read_text(), (
        "Edit agent-harness/.../skills/SKILL.md, then copy it to skills/cli-anything-device-simulator/")


def test_history_is_owner_only(tmp_path, monkeypatch):
    import os
    import stat

    from cli_anything.device_simulator.utils.repl_skin import ReplSkin

    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    old_umask = os.umask(0o022)
    try:
        skin = ReplSkin("device-simulator")
    finally:
        os.umask(old_umask)
    history = Path(skin.history_file)

    assert stat.S_IMODE(history.parent.stat().st_mode) == 0o700
    assert history.exists()
    assert stat.S_IMODE(history.stat().st_mode) == 0o600


def test_history_tightens_existing_permissions(tmp_path, monkeypatch):
    import stat

    from cli_anything.device_simulator.utils.repl_skin import ReplSkin

    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    hist_dir = tmp_path / ".cli-anything-device_simulator"
    hist_dir.mkdir(mode=0o755)
    (hist_dir / "history").write_text("old\n")
    (hist_dir / "history").chmod(0o644)

    skin = ReplSkin("device-simulator")

    assert Path(skin.history_file).parent == hist_dir
    assert (hist_dir / "history").read_text() == "old\n"
    assert stat.S_IMODE(hist_dir.stat().st_mode) == 0o700
    assert stat.S_IMODE(Path(skin.history_file).stat().st_mode) == 0o600


def test_explicit_history_file_is_owner_only(tmp_path):
    import os
    import stat

    from cli_anything.device_simulator.utils.repl_skin import ReplSkin

    history = tmp_path / "custom-history"
    old_umask = os.umask(0o022)
    try:
        skin = ReplSkin("device-simulator", history_file=str(history))
    finally:
        os.umask(old_umask)

    assert skin.history_file == str(history)
    assert stat.S_IMODE(history.stat().st_mode) == 0o600
