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
  --json                    Print one JSON object on stdout, and errors as JSON on stderr
  --list                    List available iPhone profiles
  --help                    Show usage`;

// Decided before parsing so that argument errors are also reported as JSON.
const jsonMode = process.argv.includes('--json');

function emit(data, human) {
  console.log(jsonMode ? JSON.stringify(data) : human);
}

function readPngSize(buffer) {
  const isPng =
    buffer.length >= 24 &&
    buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    buffer.subarray(12, 16).toString('latin1') === 'IHDR';
  if (!isPng) {
    throw new Error('Device Preview did not produce a PNG.');
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function deviceFields(opened) {
  return {
    device: opened.name,
    label: opened.label,
    landscape: opened.landscape,
    appearance: opened.appearance,
    reducedMotion: opened.reducedMotion,
    viewport: opened.viewport,
    screen: opened.screen,
    deviceScaleFactor: opened.deviceScaleFactor,
    cutout: opened.cutout,
    safeArea: opened.safeArea,
  };
}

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
    emit({ devices: listDeviceSpecs() }, deviceProfiles.join('\n'));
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
      const scale = values.retina ? 'device' : 'css';
      const png = await session.screenshot({
        path: values.screenshot,
        scale,
        fullPage: values['full-page'],
      });
      emit(
        {
          output: values.screenshot,
          format: 'png',
          ...readPngSize(png),
          scale,
          fullPage: values['full-page'],
          ...deviceFields(opened),
        },
        `Saved ${values.screenshot} (${opened.label}).`,
      );
      return;
    }
    if (!jsonMode) {
      const { width, height } = opened.viewport;
      console.log(`${opened.label} · ${width} × ${height}. Close the window to exit.`);
    }
    await opened.closed;
    if (jsonMode) {
      emit({ status: 'closed', ...deviceFields(opened) });
    }
  } finally {
    await session.close();
  }
}

main().catch((error) => {
  console.error(
    jsonMode ? JSON.stringify({ error: error.message, code: error.code ?? 'ERROR' }) : error.message,
  );
  process.exitCode = 1;
});
