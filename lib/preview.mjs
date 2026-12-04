export {
  PreviewError,
  appearances,
  defaultDevice,
  deviceProfiles,
  listDeviceNames,
  listDeviceSpecs,
  normalizeOpenOptions,
  reducedMotionModes,
  resolveDeviceSpec,
  summarizeDeviceSpec,
  validateHeaders,
  validateTargetUrl,
} from './device-spec.mjs';
export { createPageDriver, formatSnapshotText } from './page-driver.mjs';
export { createPlaywrightRuntime, createSimulatorSession } from './simulator-session.mjs';

import { formatSnapshotText } from './page-driver.mjs';
import { createSimulatorSession } from './simulator-session.mjs';

/**
 * Convenience wrapper opening one Simulator Session for callers that want
 * a direct handle (e.g. one-shot scripts).
 */
export async function openPreview(options) {
  const session = createSimulatorSession();
  const opened = await session.open(options);
  return {
    label: opened.label,
    viewport: opened.viewport,
    spec: opened,
    closed: opened.closed,
    goto: (next) => session.goto(next),
    back: () => session.back(),
    forward: () => session.forward(),
    reload: () => session.reload(),
    configure: (changes) => session.configure(changes),
    tap: (target) => session.tap(target),
    type: (text, selector) => session.type(text, selector),
    waitFor: (target) => session.waitFor(target),
    scroll: (delta) => session.scroll(delta),
    press: (key) => session.press(key),
    evaluate: (expression) => session.evaluate(expression),
    snapshotData: () => session.snapshot(),
    async snapshot() {
      return formatSnapshotText(await session.snapshot());
    },
    screenshot: (optionsOrPath) => session.screenshot(optionsOrPath),
    close: () => session.close(),
  };
}
