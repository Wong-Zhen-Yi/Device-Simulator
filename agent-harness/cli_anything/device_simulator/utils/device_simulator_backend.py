"""Run the Device Preview checkout's Node CLI and read its JSON results.

Every call passes ``--json``, so the Node CLI prints exactly one JSON object
on stdout, or ``{"error", "code"}`` on stderr when it fails. The harness never
scrapes human-readable text or re-reads the files Node wrote.
"""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import shutil
import subprocess
from typing import Any

SCREENSHOT_TIMEOUT = 90


class BackendError(RuntimeError):
    """A Device Preview failure, carrying the Node CLI's error code."""

    def __init__(self, message: str, code: str = "ERROR"):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class RenderOptions:
    """Device emulation settings shared by open, screenshot, and capture."""

    device: str | None = None
    landscape: bool = False
    appearance: str = "light"
    reduced_motion: str = "no-preference"
    locale: str | None = None
    timezone: str | None = None

    def arguments(self) -> list[str]:
        arguments = ["--appearance", self.appearance, "--reduced-motion", self.reduced_motion]
        if self.device is not None:
            arguments += ["--device", self.device]
        if self.landscape:
            arguments.append("--landscape")
        if self.locale is not None:
            arguments += ["--locale", self.locale]
        if self.timezone is not None:
            arguments += ["--timezone", self.timezone]
        return arguments

    def as_dict(self) -> dict[str, Any]:
        return {key: value for key, value in self.__dict__.items() if value is not None}


def resolve_entry(source: Path | None) -> Path:
    if source is not None:
        candidates = (source,)
    else:
        candidates = (Path.cwd(), *Path.cwd().parents, Path(__file__).resolve().parents[4])
    for candidate in candidates:
        entry = candidate.expanduser().resolve() / "device-preview.mjs"
        if entry.is_file():
            return entry
    raise BackendError(
        "Device Preview checkout not found. Set --source or DEVICE_SIMULATOR_ROOT "
        "to the directory containing device-preview.mjs.",
        "CHECKOUT_NOT_FOUND",
    )


class Backend:
    def __init__(self, source: Path | None):
        self.entry = resolve_entry(source)
        self.node = shutil.which("node")
        if self.node is None:
            raise BackendError("Install Node.js 22 or newer and put node on PATH.", "NODE_NOT_FOUND")

    def run(self, arguments: list[str], timeout: int | None = SCREENSHOT_TIMEOUT) -> dict[str, Any]:
        try:
            result = subprocess.run(
                [self.node, str(self.entry), "--json", *arguments],
                capture_output=True, text=True, timeout=timeout, check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise BackendError(f"Device Preview timed out after {timeout}s.", "TIMEOUT") from exc
        except OSError as exc:
            raise BackendError(f"Could not start Device Preview: {exc}", "SPAWN_FAILED") from exc
        if result.returncode:
            raise _failure(result)
        try:
            payload = json.loads(result.stdout)
        except ValueError as exc:
            raise BackendError("Device Preview returned output that is not JSON.",
                               "BAD_OUTPUT") from exc
        if not isinstance(payload, dict):
            raise BackendError("Device Preview returned output that is not a JSON object.",
                               "BAD_OUTPUT")
        return payload

    def list_devices(self) -> list[dict[str, Any]]:
        """Return the hardware spec of every iPhone profile."""
        return self.run(["--list"])["devices"]

    def open(self, url: str, options: RenderOptions) -> dict[str, Any]:
        """Open a desktop window and block until the user closes it."""
        return self.run([*options.arguments(), "--", url], timeout=None)

    def screenshot(self, url: str, output: Path, options: RenderOptions, *,
                   retina: bool = False, full_page: bool = False) -> dict[str, Any]:
        """Render headlessly to ``output``; returns PNG size and device geometry."""
        arguments = [*options.arguments(), "--screenshot", str(output)]
        if retina:
            arguments.append("--retina")
        if full_page:
            arguments.append("--full-page")
        return self.run([*arguments, "--", url])


def _failure(result: subprocess.CompletedProcess) -> BackendError:
    stderr = result.stderr.strip()
    try:
        payload = json.loads(stderr.splitlines()[-1])
    except (ValueError, IndexError):
        payload = None
    if isinstance(payload, dict) and isinstance(payload.get("error"), str):
        return BackendError(payload["error"], str(payload.get("code") or "ERROR"))
    return BackendError(stderr or f"Device Preview exited with code {result.returncode}.")
