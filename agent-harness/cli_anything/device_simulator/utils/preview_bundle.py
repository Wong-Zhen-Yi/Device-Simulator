"""Publish and read CLI-Anything preview bundles (``preview-bundle/v1``).

A bundle is a directory holding ``manifest.json``, ``summary.json`` and the
artifacts it lists. ``BundleStore.publish`` builds the bundle in a staging
directory and renames it into place, so ``latest`` never sees a partial one.
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import mimetypes
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from typing import Any, Callable
from uuid import uuid4

PROTOCOL_VERSION = "preview-bundle/v1"
PUBLISHED_STATUSES = {"ok", "partial"}

# render(artifacts_dir) -> (artifacts, summary). Each artifact is a dict with
# a "file" Path inside artifacts_dir plus manifest fields such as artifact_id.
Render = Callable[[Path], tuple[list[dict[str, Any]], dict[str, Any]]]


def _slug(value: str) -> str:
    text = re.sub(r"[^a-z0-9]+", "-", (value or "preview").strip().lower()).strip("-")
    return text or "preview"


def fingerprint(data: Any) -> str:
    encoded = json.dumps(data, ensure_ascii=False, sort_keys=True,
                         separators=(",", ":"), default=str).encode("utf-8")
    return f"sha256:{hashlib.sha256(encoded).hexdigest()}"


def _write_json(path: Path, data: Any) -> None:
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False, default=str) + "\n",
                    encoding="utf-8")


def _now() -> datetime:
    return datetime.now(timezone.utc)


class BundleStore:
    """Bundles for one software and recipe under a storage root."""

    def __init__(self, software: str, recipe: str, root: str | Path | None = None):
        base = (Path(root).expanduser().resolve() if root
                else Path.home() / ".cli-anything" / "previews")
        self.software = software
        self.recipe = recipe
        self.directory = base / _slug(software) / _slug(recipe)

    def publish(self, *, source: dict[str, Any], options: dict[str, Any],
                generator: dict[str, Any], render: Render,
                bundle_kind: str = "capture") -> dict[str, Any]:
        """Render a fresh bundle and publish it atomically.

        Returns the manifest with ``_bundle_dir``, ``_manifest_path`` and
        ``_summary_path`` added. Nothing is published if ``render`` raises.
        """
        source_fingerprint = fingerprint({**source, "options": options})
        cache_key = fingerprint({
            "protocol_version": PROTOCOL_VERSION, "software": self.software,
            "recipe": self.recipe, "bundle_kind": bundle_kind,
            "source_fingerprint": source_fingerprint, "options": options,
            "harness_version": generator.get("harness_version", ""),
        })
        self.directory.mkdir(parents=True, exist_ok=True)
        # Stage beside the recipe directory so latest only sees published bundles.
        with TemporaryDirectory(dir=self.directory.parent) as folder:
            staged = Path(folder) / "bundle"
            artifacts_dir = staged / "artifacts"
            artifacts_dir.mkdir(parents=True)
            rendered, summary = render(artifacts_dir)
            created = _now()
            bundle_id = (f"{created.strftime('%Y%m%dT%H%M%S%fZ')}_{uuid4().hex[:8]}"
                         f"_{_slug(self.recipe)}")
            manifest = {
                "protocol_version": PROTOCOL_VERSION,
                "bundle_id": bundle_id,
                "bundle_kind": bundle_kind,
                "software": self.software,
                "recipe": self.recipe,
                "status": "ok",
                "created_at": created.isoformat().replace("+00:00", "Z"),
                "cache_key": cache_key,
                "generator": generator,
                "source": {**source, "fingerprint": source_fingerprint},
                "summary_path": "summary.json",
                "artifacts": [self._artifact_record(staged, item) for item in rendered],
            }
            if options:
                manifest["context"] = options
            _write_json(staged / "summary.json", summary)
            _write_json(staged / "manifest.json", manifest)
            published = self.directory / bundle_id
            staged.rename(published)
        return self._with_paths(manifest, published)

    def latest(self) -> dict[str, Any] | None:
        """Return the newest valid published manifest, skipping damaged ones."""
        if not self.directory.is_dir():
            return None
        for path in sorted(self.directory.glob("*/manifest.json"), reverse=True):
            manifest = self._load(path)
            if (manifest is not None
                    and manifest.get("software") == self.software
                    and manifest.get("recipe") == self.recipe
                    and manifest.get("status") in PUBLISHED_STATUSES):
                return self._with_paths(manifest, path.parent)
        return None

    @staticmethod
    def _artifact_record(bundle_dir: Path, item: dict[str, Any]) -> dict[str, Any]:
        fields = dict(item)
        file = Path(fields.pop("file")).resolve()
        record = {
            "media_type": mimetypes.guess_type(file.name)[0] or "application/octet-stream",
            **{key: value for key, value in fields.items() if value is not None},
            "path": file.relative_to(bundle_dir.resolve()).as_posix(),
            "bytes": file.stat().st_size,
        }
        return record

    @staticmethod
    def _load(path: Path) -> dict[str, Any] | None:
        try:
            manifest = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if not isinstance(manifest, dict):
            return None
        summary = manifest.get("summary_path", "summary.json")
        if not isinstance(summary, str):
            return None
        bundle_dir = path.parent.resolve()
        if not (bundle_dir / summary).resolve().is_relative_to(bundle_dir):
            return None
        return manifest

    @staticmethod
    def _with_paths(manifest: dict[str, Any], bundle_dir: Path) -> dict[str, Any]:
        bundle_dir = bundle_dir.resolve()
        return {**manifest,
                "_bundle_dir": str(bundle_dir),
                "_manifest_path": str(bundle_dir / "manifest.json"),
                "_summary_path": str(bundle_dir / manifest.get("summary_path", "summary.json"))}
