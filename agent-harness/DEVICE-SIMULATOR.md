# Device-Simulator harness

Device-Simulator is the repository for Device Preview, a Linux WebKit web
preview with Playwright iPhone profiles. The harness drives its Node CLI
through the JSON contract: every call passes `--json`, reads one JSON object
from stdout, and turns `{"error", "code"}` on stderr into a `BackendError`.

| Operation | Harness command | Backend |
| --- | --- | --- |
| Discover profiles | `device list [--details]` | `device-preview.mjs --json --list` |
| Open a window | `preview open URL` | `device-preview.mjs --json URL` |
| Export a PNG | `preview screenshot URL OUTPUT` | `device-preview.mjs --json --screenshot FILE URL` |
| Publish a bundle | `preview capture URL` | Same PNG export, published by the Bundle Store |
| Inspect existing capture | `preview latest` | Bundle Store lookup, no render |

Modules:

- `utils/device_simulator_backend.py`: `Backend` and `RenderOptions`. The only
  code that knows the Node CLI's flags.
- `utils/preview_bundle.py`: `BundleStore.publish` stages a bundle, lets a
  render callback fill it, and renames it into place. `BundleStore.latest`
  skips damaged or unpublished manifests.
- `core/capture.py`: screenshot export and the `viewport` recipe.
- `utils/repl_skin.py`: shell banner, prompt, and owner-only history.

Each render opens a fresh browser context. Bundle metadata records the
capture options and the device geometry Node reported. Page interaction is
available through the repository's stdio MCP server, which owns its browser
for the lifetime of the connection.

`skills/SKILL.md` ships in the package. `skills/cli-anything-device-simulator/SKILL.md`
at the repository root is a copy for skill installers; `test_core.py` fails if
they drift.
