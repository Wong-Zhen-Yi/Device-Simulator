# Device-Simulator harness

Device-Simulator is the repository for Device Preview, a Linux WebKit web
preview with Playwright iPhone profiles. Its native CLI supplies profile
discovery, a desktop preview window, and a CSS-pixel PNG export.

| Operation | Harness command | Backend |
| --- | --- | --- |
| Discover profiles | `device list` | `device-preview.mjs --list` |
| Open a window | `preview open URL` | `device-preview.mjs URL` |
| Export a PNG | `preview screenshot URL OUTPUT` | `device-preview.mjs --screenshot FILE URL` |
| Publish a bundle | `preview capture URL` | Same native PNG export plus bundle metadata |
| Inspect existing capture | `preview latest` | Read published bundle metadata |

Each render opens a fresh browser context. The REPL keeps the CLI's source
checkout and output settings for its commands. The backend has no project file
or undo history, so the harness has no project session to save. Bundle metadata
records capture options. A mutable URL always receives a fresh render.

Page interaction is available through the repository's stdio MCP server, which
owns its browser for the lifetime of the connection. The harness wraps the
native CLI and provides one-shot captures. The package requires an installed
Node.js checkout of Device Preview and uses its renderer directly.
