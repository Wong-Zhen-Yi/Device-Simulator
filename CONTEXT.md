# Domain Context: Device-Simulator

Device-Simulator is an iPhone UI tester on Linux backed by Playwright WebKit. It emulates the device profiles, viewport geometry, safe-area insets, and live inspection controls that developers use in Apple's Xcode Simulator.

## Domain Glossary

- **Device Specification** (`lib/device-spec.mjs`): An immutable, validated description of an emulated iPhone profile. Combines Playwright's viewport, scale factor, touch settings, and user agent with Apple hardware metadata (orientation-aware screen size, cutout class: `home-button`, `notch`, or `dynamic-island`, and CSS safe-area insets) plus environment traits (`appearance`, `reducedMotion`, `locale`, `timezone`).
- **Browser Runtime** (seam in `lib/simulator-session.mjs`): The internal seam between `Simulator Session` and the underlying browser engine. Satisfied by the Playwright WebKit adapter in production and an in-memory fake runtime adapter in unit tests.
- **Simulator Session** (`lib/simulator-session.mjs`): The single serialized owner of an active emulated iPhone. Handles browser lifecycle, replacement, crash and window-close teardown, origin-scoped request headers, and live device reconfiguration (rotating portrait and landscape, toggling light and dark appearance or reduced motion in place, and switching device models).
- **Page Driver** (`lib/page-driver.mjs`): Unified interaction and waiting layer over a single page. Applies one consistent element-resolution timeout and typed error policy across `tap`, `type`, `scroll`, and `waitFor`.
- **Diagnostics** (`lib/page-driver.mjs`): Structured page inspection data captured per session: URL, title, HTTP status, current device summary, scroll offset, ARIA snapshot tree, capped console and `pageerror` entries, failed network requests (`4xx`/`5xx` and aborted requests), and auto-dismissed dialogs.
- **Preview Adapter** (`device-preview.mjs`, `mcp-server.mjs`): Thin transport-specific entrypoint translating CLI flags or MCP tool calls onto `Simulator Session` and formatting structured results or errors for its caller.
- **JSON Contract** (`device-preview.mjs --json`): The structured boundary other processes use. Success prints one JSON object on stdout (device geometry, and PNG size for screenshots); failure prints `{"error", "code"}` on stderr with a nonzero exit. The Python harness talks to Node only through this contract.
- **Bundle Store** (`agent-harness/.../utils/preview_bundle.py`): Publishes `preview-bundle/v1` directories (manifest, summary, artifacts) atomically by staging and renaming, and returns the newest valid bundle while skipping damaged manifests.
