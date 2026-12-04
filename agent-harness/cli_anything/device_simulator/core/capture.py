"""Export native screenshots and publish static preview bundles."""

from datetime import datetime, timezone
from pathlib import Path
from struct import unpack
from tempfile import TemporaryDirectory
from uuid import uuid4

from cli_anything.device_simulator import __version__
from cli_anything.device_simulator.utils.device_simulator_backend import Backend
from cli_anything.device_simulator.utils.preview_bundle import (
    artifact_record, build_cache_key, bundle_root, finalize_bundle,
    find_latest_manifest, fingerprint_data,
)

SOFTWARE = "device-simulator"
RECIPE = "viewport"


def png_dimensions(path: Path) -> dict[str, int]:
    with path.open("rb") as stream:
        header = stream.read(24)
    if len(header) != 24 or header[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR":
        raise RuntimeError("Device Preview did not produce a PNG.")
    width, height = unpack(">II", header[16:])
    if not width or not height:
        raise RuntimeError("Device Preview produced invalid PNG dimensions.")
    return {"width": width, "height": height}


def screenshot(backend: Backend, url: str, output: Path, overwrite: bool,
               **options) -> dict:
    output = output.expanduser().absolute()
    if not overwrite and (output.exists() or output.is_symlink()):
        raise RuntimeError(f"Output already exists: {output}. Use --overwrite to replace it.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as folder:
        staged = Path(folder) / "viewport.png"
        backend.preview(url, screenshot=staged, **options)
        dimensions = png_dimensions(staged)
        if overwrite:
            staged.replace(output)
        else:
            try:
                output.hardlink_to(staged)
            except FileExistsError as exc:
                raise RuntimeError(f"Output already exists: {output}.") from exc
    return {"output": str(output), "format": "png", **dimensions}


def capture(backend: Backend, url: str, root: Path | None, **options) -> dict:
    directory = bundle_root(SOFTWARE, RECIPE, root_dir=root)
    directory.mkdir(parents=True, exist_ok=True)
    fingerprint = fingerprint_data({"url": url, "options": options})
    cache_key = build_cache_key(SOFTWARE, RECIPE, "capture", fingerprint,
                                options, __version__)
    # Stage beside the recipe directory so latest only sees published bundles.
    with TemporaryDirectory(dir=directory.parent) as folder:
        staged = Path(folder)
        image = staged / "artifacts" / "viewport.png"
        image.parent.mkdir()
        backend.preview(url, screenshot=image, **options)
        dimensions = png_dimensions(image)
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        bundle_id = f"{timestamp}_{uuid4().hex[:8]}_{RECIPE}"
        artifact = artifact_record(folder, str(image), "viewport", "hero", "image",
                                   "WebKit viewport", **dimensions)
        manifest = finalize_bundle(
            folder, bundle_id, "capture", SOFTWARE, RECIPE,
            {"url": url, "fingerprint": fingerprint}, [artifact],
            {"headline": "WebKit viewport captured", "facts": dimensions},
            cache_key, {"entry_point": "cli-anything-device-simulator",
                        "harness_version": __version__, "backend": "Device Preview WebKit"},
            context=options,
        )
        published = directory / bundle_id
        staged.rename(published)
    return {**manifest, "_bundle_dir": str(published),
            "_manifest_path": str(published / "manifest.json"),
            "_summary_path": str(published / "summary.json")}


def latest(root: Path | None) -> dict:
    manifest = find_latest_manifest(SOFTWARE, recipe=RECIPE, root_dir=root)
    if manifest is None:
        raise RuntimeError("No viewport bundle found. Run preview capture first.")
    return manifest
