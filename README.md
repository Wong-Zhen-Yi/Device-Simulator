# Device Preview

Device Preview opens a web UI in a local Linux browser window with an iPhone viewport, pixel density, and user agent. It uses Playwright’s Linux WebKit build. Use the desktop pointer and keyboard to interact with the page. Native iOS apps, system gestures, and iOS-only APIs require a separate iOS testing environment.

## Setup

With Node.js 22 or newer, run:

```sh
npm ci
npx playwright install webkit
```

If Playwright reports missing system libraries on a supported Linux distribution, run `npx playwright install-deps webkit`.

## Preview a mobile UI

Start your web project's development server, then pass its URL to Device Preview. Localhost works directly.

```sh
npm run preview -- http://localhost:5173
npm run preview -- http://localhost:5173/checkout --device "iPhone SE" --landscape --appearance dark
npm run preview -- --list
```

Close the preview window to end the session. Each run starts with a fresh browser session. Use `--screenshot preview.png` to capture the viewport without opening a window.

## Verify

Run `npm test` after setup. The tests exercise the CLI and the MCP server against a local page in WebKit.

## Use from an AI agent (MCP)

`mcp-server.mjs` is a stdio MCP server, so Claude Code, Codex, and any other MCP client can drive a preview. It keeps one preview open at a time. Headless is the default. Pass `visible: true` to `preview_open` to open a window you can watch.

| Tool | Purpose |
| --- | --- |
| `device_list` | List iPhone profiles (pass `details: true` for screen, cutout, and safe-area geometry) |
| `preview_open` | Open a URL with `device`, `landscape`, `appearance`, `reducedMotion`, `locale`, `timezone`, `visible`, and `headers` (sent only to that URL's origin, e.g. an auth token) |
| `preview_configure` | Live-update the open iPhone (`landscape`, `appearance`, `reducedMotion` in place, or switch `device`/`locale`/`timezone`) |
| `preview_wait_for` | Wait until `text` or a `selector` is visible (`timeout` seconds, default 10), then return a snapshot |
| `preview_snapshot` | URL, title, accessibility tree, recent console messages, failed requests, and dialogs |
| `preview_screenshot` | Viewport PNG in CSS pixels by default (`scale: "device"` for retina, `fullPage: true` for full document) |
| `preview_tap` | Tap a Playwright selector, or `x`/`y` coordinates |
| `preview_type` | Fill a selector, or type into the focused element |
| `preview_scroll` | Scroll the page or a selector by `dx`/`dy` |
| `preview_press` | Press a key such as `Enter` or `PageDown` |
| `preview_navigate` | Load another URL |
| `preview_evaluate` | Run a JavaScript expression in the page |
| `preview_close` | Close the browser |

`npm run mcp` starts it by hand. To register it, use an absolute path to this checkout:

```sh
# Claude Code
claude mcp add device-preview -- node /path/to/Device-Simulator/mcp-server.mjs

# Codex
codex mcp add device-preview -- node /path/to/Device-Simulator/mcp-server.mjs
```

For Codex, you can instead add it to `~/.codex/config.toml`:

```toml
[mcp_servers.device-preview]
command = "node"
args = ["/path/to/Device-Simulator/mcp-server.mjs"]
```

Claude Code picks up the bundled `.mcp.json` when you start it from this directory. Scrolling is programmatic, and the server cannot perform touch swipe gestures. `preview_tap` and `preview_type` wait up to 5 seconds for a visible match, then fail with a hint to call `preview_snapshot`. Every tool declares a title and MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) so clients can auto-approve read-only calls such as `preview_snapshot`. `device_list` also returns `structuredContent` that matches its `outputSchema`.
