---
name: cli-anything-device-simulator
description: List iPhone profiles, open mobile web previews, and capture WebKit viewport screenshots with the Device-Simulator checkout.
---

# CLI-Anything for Device-Simulator

This CLI drives Device Preview's Playwright WebKit backend with iPhone
profiles on Linux. Use it to inspect web pages in a mobile viewport.

## Setup

From the Device-Simulator checkout, use Node.js 22+ and Python 3.10+.

```sh
npm ci
npx playwright install webkit
python3 -m venv /tmp/device-preview-venv
. /tmp/device-preview-venv/bin/activate
pip install -e ./agent-harness
export DEVICE_SIMULATOR_ROOT="$PWD"
```

You can also set `--source /path/to/Device-Simulator` before the subcommand.
WebKit requires the Playwright system libraries documented by the checkout.

## Commands

| Command | Purpose |
| --- | --- |
| `device list` | Discover available iPhone profiles. Add `--details` for screen size, cutout, safe areas, and scale factor. |
| `preview open URL` | Open a desktop preview and wait for the window to close. |
| `preview screenshot URL OUTPUT` | Export a headless viewport PNG. Use `--overwrite` to replace a file. |
| `preview recipes` | List static preview recipes. |
| `preview capture URL` | Publish a fresh `viewport` bundle. |
| `preview latest` | Read the newest viewport bundle without contacting the page. |
| `repl` | Open the command shell. Invoking the CLI without a subcommand also opens it. |

Open, screenshot, and capture accept `--device NAME`, `--landscape`,
`--appearance light|dark`, `--reduced-motion no-preference|reduce`,
`--locale TAG`, and `--timezone ID`. Screenshot and capture also accept
`--retina` (device pixel ratio) and `--full-page`. Capture and latest take
`--root DIRECTORY` to override storage under `~/.cli-anything/previews`.

## Examples

```sh
cli-anything-device-simulator --json device list
cli-anything-device-simulator --json preview screenshot http://127.0.0.1:5173 /tmp/viewport.png --landscape
cli-anything-device-simulator --json preview capture http://127.0.0.1:5173 --appearance dark
cli-hub previews inspect /path/from/result/_bundle_dir
```

Put `--json` before the subcommand for structured output. Check the exit
status and read the JSON error object on stderr for failures; its `code`
field (such as `UNKNOWN_DEVICE` or `INVALID_INPUT`) says what went wrong.
Screenshot results include the PNG size and the device geometry. A published
bundle returns `_bundle_dir`, `_manifest_path`, and `_summary_path`. Artifact
paths are relative to `_bundle_dir`. The hero artifact contains the actual
WebKit viewport PNG. Use `cli-hub previews inspect` to read a published bundle.

Each invocation uses a fresh browser context. Bundles retain the target URL,
options, and screenshot. The harness supports static captures. Use the
checkout's stdio MCP server for stateful page interaction. Native iOS app
testing requires a separate environment.
