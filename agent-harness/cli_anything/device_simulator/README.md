# CLI-Anything for Device-Simulator

List iPhone profiles and capture web pages with Device Preview's Playwright
WebKit backend. Device profiles simulate mobile web viewports, touch settings,
and user agents on Linux. Native iOS apps require a separate environment.

## Install

From the Device-Simulator checkout, with Node.js 22+ and Python 3.10+:

```sh
npm ci
npx playwright install webkit
python3 -m venv /tmp/device-preview-venv
. /tmp/device-preview-venv/bin/activate
pip install -e ./agent-harness pytest
export DEVICE_SIMULATOR_ROOT="$PWD"
```

See the repository README for WebKit system dependencies. The Python package
uses the Node checkout at runtime. Set `--source` or
`DEVICE_SIMULATOR_ROOT` when using a wheel outside the checkout.

## Use

```sh
cli-anything-device-simulator --json device list --details
cli-anything-device-simulator preview open http://127.0.0.1:5173
cli-anything-device-simulator --json preview screenshot http://127.0.0.1:5173 /tmp/device.png --landscape
cli-anything-device-simulator --json preview screenshot http://127.0.0.1:5173 /tmp/retina.png --retina --reduced-motion reduce
cli-anything-device-simulator --json preview recipes
cli-anything-device-simulator --json preview capture http://127.0.0.1:5173 --appearance dark --root /tmp/device-bundles
cli-anything-device-simulator --json preview latest --root /tmp/device-bundles
cli-hub previews inspect /path/from/result/_bundle_dir
```

The JSON flag precedes the subcommand. Failures return a nonzero exit status
and, in JSON mode, an `{"error", "code"}` object on stderr. PNG export requires `--overwrite`
to replace an existing file. The preview bundle commands publish fresh static PNGs
and their metadata. `latest` reads an existing bundle without contacting the
page. The default bundle root is `~/.cli-anything/previews`. URLs, capture settings,
and screenshots are stored in each bundle. Use `cli-hub previews inspect` to
inspect an already published bundle. This harness supports static captures.
Use the repository's MCP server for stateful page interaction.

Run the command without arguments for a shell, then enter subcommands such as
`device list` or `preview recipes`. Use `help` or a subcommand's `--help` for
syntax, and `exit` to leave. Each preview invocation uses a fresh browser context.

## Verify

```sh
CLI_ANYTHING_FORCE_INSTALLED=1 python -m pytest -v --tb=no agent-harness/cli_anything/device_simulator/tests
```

Tests use a loopback HTTP fixture and temporary output files.
