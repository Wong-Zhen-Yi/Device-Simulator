"""Export native screenshots and publish static preview bundles."""

from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from cli_anything.device_simulator import __version__
from cli_anything.device_simulator.utils.device_simulator_backend import Backend, RenderOptions
from cli_anything.device_simulator.utils.preview_bundle import BundleStore

SOFTWARE = "device-simulator"
RECIPE = "viewport"
GENERATOR = {"entry_point": "cli-anything-device-simulator",
             "harness_version": __version__, "backend": "Device Preview WebKit"}

# Device geometry reported by the Node CLI that is worth keeping in a bundle.
DEVICE_FIELDS = ("device", "label", "viewport", "screen", "deviceScaleFactor",
                 "cutout", "safeArea")


def screenshot(backend: Backend, url: str, output: Path, overwrite: bool,
               options: RenderOptions, *, retina: bool = False,
               full_page: bool = False) -> dict[str, Any]:
    output = output.expanduser().absolute()
    if not overwrite and (output.exists() or output.is_symlink()):
        raise RuntimeError(f"Output already exists: {output}. Use --overwrite to replace it.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as folder:
        staged = Path(folder) / "viewport.png"
        result = backend.screenshot(url, staged, options, retina=retina, full_page=full_page)
        if overwrite:
            staged.replace(output)
        else:
            try:
                output.hardlink_to(staged)
            except FileExistsError as exc:
                raise RuntimeError(f"Output already exists: {output}.") from exc
    return {**result, "output": str(output)}


def capture(backend: Backend, url: str, root: Path | None, options: RenderOptions, *,
            retina: bool = False, full_page: bool = False) -> dict[str, Any]:
    def render(artifacts: Path):
        image = artifacts / "viewport.png"
        result = backend.screenshot(url, image, options, retina=retina, full_page=full_page)
        size = {"width": result["width"], "height": result["height"]}
        artifact = {"file": image, "artifact_id": "viewport", "role": "hero", "kind": "image",
                    "label": result.get("label") or "WebKit viewport", **size}
        device = {key: result[key] for key in DEVICE_FIELDS if key in result}
        return [artifact], {"headline": "WebKit viewport captured", "facts": size,
                            "device": device}

    context = {**options.as_dict(), "retina": retina, "full_page": full_page}
    return BundleStore(SOFTWARE, RECIPE, root).publish(
        source={"url": url}, options=context, generator=GENERATOR, render=render)


def latest(root: Path | None) -> dict[str, Any]:
    manifest = BundleStore(SOFTWARE, RECIPE, root).latest()
    if manifest is None:
        raise RuntimeError("No viewport bundle found. Run preview capture first.")
    return manifest
