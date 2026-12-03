// Read-only smoke test of a running WebView2 instance on a temporary local CDP
// port. Check the rendered app, not just native-process liveness. No clicks,
// navigation, recording commands, or foreground activation are performed.
import { writeFile } from 'node:fs/promises';

const port = Number(process.argv[2]);
const screenshot = process.argv[3];
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('Usage: node scripts/verify_packaged_frontend.mjs <local-cdp-port> [screenshot.png]');
}
const targets = await fetch(`http://127.0.0.1:${port}/json/list`, {
  signal: AbortSignal.timeout(5000),
}).then(r => r.json());
const pages = targets.filter(t => t.type === 'page');
if (pages.length !== 1) throw new Error(`Expected one Meetily page; found ${pages.length}`);
const page = pages[0];
const endpoint = new URL(page.webSocketDebuggerUrl);
if (!['127.0.0.1', 'localhost'].includes(endpoint.hostname)) {
  throw new Error('The debugger must be on this machine');
}
const socket = new WebSocket(endpoint);
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Debugger connection timed out')), 15000);
  socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
  socket.addEventListener('error', error => { clearTimeout(timer); reject(error); }, { once: true });
});
let next = 0;
const pending = new Map();
socket.addEventListener('message', event => {
  const response = JSON.parse(event.data);
  const request = pending.get(response.id);
  if (!request) return;
  pending.delete(response.id);
  clearTimeout(request.timer);
  if (response.error) request.reject(new Error(JSON.stringify(response.error)));
  else request.resolve(response.result);
});
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timed out: ${method}`));
    }, 15000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
try {
  await call('Runtime.enable');
  let state;
  const deadline = Date.now() + 30000;
  do {
    const result = await call('Runtime.evaluate', {
      expression: `(() => {
        const text = document.body?.innerText || '';
        const labels = Array.from(document.querySelectorAll('[title],[aria-label]'))
          .map(element => (element.getAttribute('title') || '') + ' ' + (element.getAttribute('aria-label') || ''));
        return {
          url: location.href,
          readyState: document.readyState,
          tauriBridge: !!window.__TAURI_INTERNALS__,
          buttonCount: document.querySelectorAll('button').length,
          hydratedButtonCount: Array.from(document.querySelectorAll('button')).filter(button =>
            Object.keys(button).some(key => key.startsWith('__reactProps$') &&
              typeof button[key]?.onClick === 'function')).length,
          startRecordingControl: /start recording/i.test(text) || !!document.querySelector('button .lucide-mic'),
          settingsControl: /settings/i.test(text) || labels.some(label => /settings/i.test(label)) ||
            !!document.querySelector('button .lucide-settings'),
          browserErrorPage: /ERR_CONNECTION_REFUSED|can't reach this page|localhost refused to connect/i.test(text)
        };
      })()`,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error('Page inspection threw an exception');
    state = result.result.value;
    if (state.readyState === 'complete' && state.startRecordingControl && state.settingsControl &&
        state.hydratedButtonCount > 0) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  } while (Date.now() < deadline);
  const url = new URL(state.url);
  if (url.hostname !== 'tauri.localhost' || state.browserErrorPage || !state.tauriBridge ||
      state.readyState !== 'complete' || !state.startRecordingControl || !state.settingsControl ||
      state.buttonCount === 0 || state.hydratedButtonCount === 0) {
    throw new Error(`Packaged frontend failed: ${JSON.stringify(state)}`);
  }
  const native = await call('Runtime.evaluate', {
    expression: "window.__TAURI_INTERNALS__.invoke('is_recording')",
    awaitPromise: true,
    returnByValue: true,
  });
  if (native.exceptionDetails || typeof native.result.value !== 'boolean') {
    throw new Error('The rendered frontend could not query native recording state');
  }
  if (screenshot) {
    const capture = await call('Page.captureScreenshot', { format: 'png' });
    await writeFile(screenshot, Buffer.from(capture.data, 'base64'));
  }
  console.log(JSON.stringify({ passed: true, ...state, nativeRecordingState: native.result.value,
    screenshot: screenshot || null }, null, 2));
} finally {
  socket.close();
  for (const request of pending.values()) clearTimeout(request.timer);
}
