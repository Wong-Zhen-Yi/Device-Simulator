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

Run `npm test` after setup. The tests exercise the CLI and render a local page in WebKit.
