import { parseArgs } from 'node:util';
import { defaultDevice, deviceProfiles, openPreview } from './lib/preview.mjs';

const help = `Usage: npm run preview -- <http-or-https-url> [options]

  --device <name>        iPhone profile (default: ${defaultDevice})
  --landscape            Open in landscape orientation
  --appearance <mode>    light or dark (default: light)
  --screenshot <file>    Save a PNG and exit without opening a window
  --list                 List available iPhone profiles
  --help                 Show usage`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      device: { type: 'string', default: defaultDevice },
      landscape: { type: 'boolean' },
      appearance: { type: 'string', default: 'light' },
      screenshot: { type: 'string' },
      list: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help || process.argv.length === 2) {
    console.log(help);
    return;
  }
  if (values.list) {
    console.log(deviceProfiles.join('\n'));
    return;
  }
  if (positionals.length !== 1) {
    throw new Error('Provide one HTTP or HTTPS URL, such as http://localhost:5173.');
  }

  const preview = await openPreview({
    url: positionals[0],
    device: values.device,
    landscape: values.landscape,
    appearance: values.appearance,
    headless: Boolean(values.screenshot),
  });
  try {
    if (values.screenshot) {
      await preview.screenshot(values.screenshot);
      console.log(`Saved ${values.screenshot} (${preview.label}).`);
      return;
    }
    const { width, height } = preview.viewport;
    console.log(`${preview.label} · ${width} × ${height}. Close the window to exit.`);
    await preview.closed;
  } finally {
    await preview.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
