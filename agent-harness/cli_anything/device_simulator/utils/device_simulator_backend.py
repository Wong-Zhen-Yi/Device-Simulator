"""Invoke the Device Preview checkout through its native Node CLI."""

from pathlib import Path
import shutil
import subprocess


def resolve_entry(source: Path | None) -> Path:
    if source is not None:
        candidates = (source,)
    else:
        candidates = (Path.cwd(), *Path.cwd().parents, Path(__file__).resolve().parents[4])
    for candidate in candidates:
        entry = candidate.expanduser().resolve() / "device-preview.mjs"
        if entry.is_file():
            return entry
    raise RuntimeError(
        "Device Preview checkout not found. Set --source or DEVICE_SIMULATOR_ROOT "
        "to the directory containing device-preview.mjs."
    )


class Backend:
    def __init__(self, source: Path | None):
        self.entry = resolve_entry(source)
        self.node = shutil.which("node")
        if self.node is None:
            raise RuntimeError("Install Node.js 22 or newer and put node on PATH.")

    def run(self, arguments: list[str], timeout: int | None = 90) -> str:
        try:
            result = subprocess.run(
                [self.node, str(self.entry), *arguments],
                capture_output=True, text=True, timeout=timeout, check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError(f"Device Preview timed out after {timeout}s.") from exc
        except OSError as exc:
            raise RuntimeError(f"Could not start Device Preview: {exc}") from exc
        if result.returncode:
            message = result.stderr.strip() or f"Device Preview exited with code {result.returncode}."
            raise RuntimeError(message)
        return result.stdout.strip()

    def list_devices(self) -> list[str]:
        return self.run(["--list"]).splitlines()

    def preview(self, url: str, device: str | None, landscape: bool, appearance: str,
                screenshot: Path | None = None) -> str:
        arguments = ["--appearance", appearance]
        if device is not None:
            arguments.extend(["--device", device])
        if landscape:
            arguments.append("--landscape")
        if screenshot is not None:
            arguments.extend(["--screenshot", str(screenshot)])
        return self.run([*arguments, "--", url], timeout=90 if screenshot else None)
