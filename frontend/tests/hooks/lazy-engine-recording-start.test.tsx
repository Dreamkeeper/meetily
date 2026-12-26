import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import React, { useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const startRecording = mock(async (_mic: string | null, _system: string | null, _title: string) => {});
const invoke = mock(async (command: string) => { throw new Error('Unexpected frontend model request: ' + command); });
const clear = () => {}, title = (_: string) => {}, active = (_: boolean) => {}, status = (_: unknown) => {};
const selectedDevices = { micDevice: 'mock mic', systemDevice: 'mock system' };
mock.module('@tauri-apps/api/core', () => ({ invoke }));
mock.module('../../src/contexts/TranscriptContext', () => ({ useTranscripts: () => ({ clearTranscripts: clear, setMeetingTitle: title }) }));
mock.module('../../src/components/Sidebar/SidebarProvider', () => ({ useSidebar: () => ({ setIsMeetingActive: active }) }));
mock.module('../../src/contexts/ConfigContext', () => ({ useConfig: () => ({ selectedDevices }) }));
mock.module('../../src/contexts/RecordingStateContext', () => ({ useRecordingState: () => ({ setStatus: status }), RecordingStatus: { STARTING: 'starting', RECORDING: 'recording', ERROR: 'error' } }));
mock.module('../../src/services/recordingService', () => ({ recordingService: { startRecordingWithDevices: startRecording } }));
mock.module('../../src/lib/analytics', () => ({ default: { trackButtonClick: () => {} } }));
mock.module('../../src/lib/recordingNotification', () => ({ showRecordingNotification: async () => {} }));
mock.module('sonner', () => ({ toast: { error: () => {} } }));
const { useRecordingStart } = await import('../../src/hooks/useRecordingStart');
let result: ReturnType<typeof useRecordingStart>;
let recording = false;
let renderer: ReactTestRenderer | undefined;
let storage: Map<string,string>;
let listeners: Map<string, (...args: any[]) => any>;
let windowBefore = globalThis.window;
let storageBefore = globalThis.sessionStorage;
function Probe() {
  const [value, setValue] = useState(false);
  recording = value;
  result = useRecordingStart(value, setValue);
  return null;
}
beforeEach(() => {
  startRecording.mockClear();
  invoke.mockClear();
  storage = new Map();
  listeners = new Map();
  globalThis.window = {
    addEventListener: (name: string, callback: any) => listeners.set(name, callback),
    removeEventListener: (name: string) => listeners.delete(name),
  } as any;
  globalThis.sessionStorage = {
    getItem: (name: string) => storage.get(name) ?? null,
    removeItem: (name: string) => storage.delete(name),
  } as any;
});
afterEach(async () => {
  if(renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  globalThis.window = windowBefore;
  globalThis.sessionStorage = storageBefore;
});
async function render() {
  await act(async () => { renderer = create(<Probe />); });
}
describe('actual frontend recording entrypoint delegates readiness to backend', () => {
  test('manual click starts recording without frontend engine checks', async () => {
    await render();
    await act(async () => { await result.handleRecordingStart(); });
    expect(startRecording).toHaveBeenCalledTimes(1);
    expect(startRecording.mock.calls[0].slice(0,2)).toEqual(['mock mic','mock system']);
    expect(recording).toBeTrue();
    expect(invoke).not.toHaveBeenCalled();
  });
  test('sidebar auto-start uses explicit title without frontend engine checks', async () => {
    storage.set('autoStartRecording','true');
    storage.set('autoStartMeetingName','Synthetic meeting');
    await render();
    expect(startRecording).toHaveBeenCalledTimes(1);
    expect(startRecording.mock.calls[0][2]).toBe('Synthetic meeting');
    expect(recording).toBeTrue();
    expect(invoke).not.toHaveBeenCalled();
  });
  test('sidebar event starts same recording path', async () => {
    await render();
    await act(async () => { await listeners.get('start-recording-from-sidebar')!(); });
    expect(startRecording).toHaveBeenCalledTimes(1);
    expect(recording).toBeTrue();
    expect(invoke).not.toHaveBeenCalled();
  });
});
