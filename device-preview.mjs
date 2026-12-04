import { parseArgs } from 'node:util';
import {
  createSimulatorSession,
  defaultDevice,
  deviceProfiles,
  listDeviceSpecs,
} from './lib/preview.mjs';

const help = `Usage: npm run preview -- <http-or-https-url> [options]

  --device <name>           iPhone profile (default: ${defaultDevice})
  --landscape               Open in landscape orientation
  --appearance <mode>       light or dark (default: light)
  --reduced-motion <mode>   no-preference or reduce (default: no-preference)
  --locale <tag>            Override browser locale (e.g. en-US)
  --timezone <id>           Override timezone (e.g. America/Los_Angeles)
  --screenshot <file>       Save a PNG and exit without opening a window
  --full-page               Capture the full scrollable page with --screenshot
  --retina                  Capture at native device pixel ratio with --screenshot
  --json                    Emit JSON for --list or --screenshot
  --list                    List available iPhone profiles
  --help                    Show usage`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      device: { type: 'string', default: defaultDevice },
      landscape: { type: 'boolean', default: false },
      appearance: { type: 'string', default: 'light' },
      'reduced-motion': { type: 'string', default: 'no-preference' },
      locale: { type: 'string' },
      timezone: { type: 'string' },
      screenshot: { type: 'string' },
      'full-page': { type: 'boolean', default: false },
      retina: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      list: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help || process.argv.length === 2) {
    console.log(help);
    return;
  }
  if (values.list) {
    if (values.json) {
      console.log(JSON.stringify({ devices: listDeviceSpecs() }, null, 2));
    } else {
      console.log(deviceProfiles.join('\n'));
    }
    return;
  }
  if (positionals.length !== 1) {
    throw new Error('Provide one HTTP or HTTPS URL, such as http://localhost:5173.');
  }

  const session = createSimulatorSession();
  const opened = await session.open({
    url: positionals[0],
    device: values.device,
    landscape: values.landscape,
    appearance: values.appearance,
    reducedMotion: values['reduced-motion'],
    locale: values.locale,
    timezone: values.timezone,
    headless: Boolean(values.screenshot),
  });
  try {
    if (values.screenshot) {
      await session.screenshot({
        path: values.screenshot,
        scale: values.retina ? 'device' : 'css',
        fullPage: values['full-page'],
      });
      if (values.json) {
        console.log(
          JSON.stringify({
            output: values.screenshot,
            format: 'png',
            scale: values.retina ? 'device' : 'css',
            fullPage: values['full-page'],
            device: opened.name,
            label: opened.label,
            viewport: opened.viewport,
            screen: opened.screen,
            safeArea: opened.safeArea,
            cutout: opened.cutout,
          }),
        );
      } else {
        console.log(`Saved ${values.screenshot} (${opened.label}).`);
      }
      return;
    }
    const { width, height } = opened.viewport;
    console.log(`${opened.label} · ${width} × ${height}. Close the window to exit.`);
    await opened.closed;
  } finally {
    await session.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
