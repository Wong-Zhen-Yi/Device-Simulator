---
name: device-preview
description: Check how a web page looks and behaves on an iPhone by driving the device-preview MCP server (WebKit with real iPhone viewport, DPR, safe areas, touch, dark mode, rotation). Use when asked to test, preview, screenshot, or debug a site or localhost app on mobile or iPhone, check a responsive layout, safe-area or notch handling, dark mode, or reduced motion, or to tap through a mobile flow.
---

# Device Preview

The `device-preview` MCP server keeps one simulated iPhone open at a time and
exposes `device_list` and `preview_*` tools. If those tools are missing, see
[Setup](#setup).

## Workflow

1. **Open.** `preview_open` with an `http(s)` URL (`localhost` works). It returns
   a snapshot, so you rarely need a separate `preview_snapshot` right after.
   - Default device is `iPhone 15`. Call `device_list` only when the user names
     a model or you need geometry (`details: true` gives safe areas and cutout).
   - Pass `appearance`, `landscape`, `reducedMotion`, `locale` or `timezone` up
     front if the task is about them.
   - Pass `visible: true` only when the user wants to watch a window.
   - Auth: put tokens in `headers`; they are sent only to the opened origin.
2. **Wait if the app renders late.** For SPAs and data loads, call
   `preview_wait_for` with the `text` or `selector` you expect. On timeout the
   error shows what is on screen instead. Read it before retrying.
3. **Read with snapshots, look with screenshots.** `preview_snapshot` gives the
   accessibility tree, console messages, failed requests and dialogs. It is
   cheaper and better for finding selectors. Use `preview_screenshot` when the
   question is visual (spacing, overflow, notch overlap, colours).
4. **Interact.**
   - `preview_tap` / `preview_type` take Playwright selectors:
     `role=button[name="Pay"]`, `text=Sign in`, `#email`. Build them from names
     in the snapshot. They fail after 5 s if nothing visible matches. When that
     happens, take a snapshot. A drawer or modal may be hiding the target with
     `aria-hidden`.
   - Tap by `x`/`y` only with coordinates from a default (`css`) screenshot.
   - `preview_scroll` returns the new position. If it did not move, the target
     is at its edge or not the scroll container; pass the container `selector`.
     Touch swipes are not supported.
   - After interacting, call `preview_snapshot` to confirm the result. Tap and
     type only return a short confirmation.
5. **Vary the device live.** `preview_configure` rotates and toggles appearance
   or reduced motion without losing page state. Changing `device`, `locale` or
   `timezone` reloads the page and loses state, so redo any setup steps.
6. **Close** with `preview_close` when done. It frees the browser.

## Checks worth running

- **Safe areas:** screenshot in portrait and landscape on a notch / Dynamic
  Island model and on `iPhone SE` (home button). The page exposes
  `--safe-area-inset-*` CSS variables you can read with `preview_evaluate`.
- **Dark mode:** `preview_configure { appearance: "dark" }`, then screenshot.
- **Overflow:** `preview_evaluate` with
  `document.documentElement.scrollWidth > innerWidth`.
- **Errors:** read the console and failed-request sections of every snapshot,
  and report them even if the user didn't ask.

## Cautions

- `preview_evaluate` runs arbitrary JS with page privileges. Use it to read
  state; do not mutate production data through it.
- Taps and typing hit the real backend of whatever URL is open. Don't submit
  payments, emails or destructive forms on non-local sites without asking.
- Only `http` and `https` URLs work: no `file://`, no native `.ipa` apps. This
  is WebKit with iPhone settings, not iOS Simulator.

## Setup

Requires Node 22+ and a checkout of Device-Simulator (`npm ci && npx playwright
install webkit`). Register the server with an absolute path:

```sh
claude mcp add device-preview -- node /path/to/Device-Simulator/mcp-server.mjs
codex mcp add device-preview -- node /path/to/Device-Simulator/mcp-server.mjs
agy mcp add device-preview -- node /path/to/Device-Simulator/mcp-server.mjs
```

Claude Code also picks up the checkout's `.mcp.json` when started inside it.
