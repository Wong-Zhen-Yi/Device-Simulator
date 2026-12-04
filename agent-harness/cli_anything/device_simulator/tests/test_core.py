from pathlib import Path
import struct
import subprocess

import pytest

from cli_anything.device_simulator.core.capture import png_dimensions
from cli_anything.device_simulator.utils.device_simulator_backend import Backend, resolve_entry


def test_explicit_source(tmp_path):
    with pytest.raises(RuntimeError, match="checkout not found"):
        resolve_entry(tmp_path)
    entry = tmp_path / "device-preview.mjs"
    entry.touch()
    assert resolve_entry(tmp_path) == entry


def test_native_arguments(tmp_path, monkeypatch):
    (tmp_path / "device-preview.mjs").touch()
    monkeypatch.setattr("shutil.which", lambda name: "/example/node")
    backend = Backend(tmp_path)
    output = Path("/example/output with spaces.png")

    def run(args, **kwargs):
        assert args == [
            "/example/node", str(backend.entry), "--appearance", "dark",
            "--device", "iPhone 15", "--landscape", "--screenshot",
            str(output), "--", "http://127.0.0.1:8000",
        ]
        assert kwargs["timeout"] == 90
        return subprocess.CompletedProcess(args, 0, "saved\n", "")

    monkeypatch.setattr("subprocess.run", run)
    assert backend.preview("http://127.0.0.1:8000", "iPhone 15", True, "dark", output) == "saved"


def test_native_failure(tmp_path, monkeypatch):
    (tmp_path / "device-preview.mjs").touch()
    monkeypatch.setattr("shutil.which", lambda name: "/example/node")
    monkeypatch.setattr("subprocess.run", lambda *args, **kw:
                        subprocess.CompletedProcess(args, 1, "", "backend error\n"))
    with pytest.raises(RuntimeError, match="backend error"):
        Backend(tmp_path).list_devices()


@pytest.mark.parametrize("width,height", [(393, 659), (0, 659)])
def test_png_header(tmp_path, width, height):
    path = tmp_path / "frame.png"
    path.write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR" + struct.pack(">II", width, height))
    if width:
        assert png_dimensions(path) == {"width": width, "height": height}
    else:
        with pytest.raises(RuntimeError, match="dimensions"):
            png_dimensions(path)


def test_non_png(tmp_path):
    path = tmp_path / "frame.png"
    path.write_text("bad file")
    with pytest.raises(RuntimeError, match="did not produce a PNG"):
        png_dimensions(path)


def _write_manifest(path, payload):
    import json

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), encoding="utf-8")


@pytest.mark.parametrize("bad", [None, [], "text", 3])
def test_latest_skips_non_object_manifest(tmp_path, bad):
    from cli_anything.device_simulator.utils.preview_bundle import find_latest_manifest

    root = tmp_path / "previews" / "device-simulator"
    _write_manifest(root / "a-old" / "manifest.json", {"software": "device-simulator", "status": "ok"})
    _write_manifest(root / "z-new" / "manifest.json", bad)

    manifest = find_latest_manifest("device-simulator", root_dir=str(tmp_path / "previews"))

    assert manifest is not None
    assert manifest["_bundle_dir"] == str((root / "a-old").resolve())


@pytest.mark.parametrize("bad", [None, [], "text", 3])
def test_cached_skips_non_object_manifest(tmp_path, bad):
    from cli_anything.device_simulator.utils.preview_bundle import bundle_root, find_cached_manifest

    root = bundle_root("device-simulator", "capture", root_dir=str(tmp_path))
    _write_manifest(root / "b1" / "manifest.json", bad)

    assert find_cached_manifest("device-simulator", "capture", "screenshot", "key", root_dir=str(tmp_path)) is None


@pytest.mark.parametrize("summary_path", [None, 3, ["x"], "../../escape.json", "/etc/passwd"])
def test_latest_skips_bad_summary_path(tmp_path, summary_path):
    from cli_anything.device_simulator.utils.preview_bundle import find_latest_manifest

    root = tmp_path / "previews" / "device-simulator"
    good = {"software": "device-simulator", "status": "ok"}
    _write_manifest(root / "a-old" / "manifest.json", good)
    _write_manifest(root / "z-new" / "manifest.json", {**good, "summary_path": summary_path})

    manifest = find_latest_manifest("device-simulator", root_dir=str(tmp_path / "previews"))

    assert manifest is not None
    assert manifest["_bundle_dir"] == str((root / "a-old").resolve())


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
