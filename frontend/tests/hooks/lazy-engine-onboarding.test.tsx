import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

let savedStatus: any;
let calls: { name: string; args?: unknown }[];
let firstLaunch = false;
let testPlatform = 'windows';
const invoke = mock(async (name: string, args?: unknown): Promise<any> => {
  calls.push({ name, args });
  switch (name) {
    case 'get_onboarding_status': return savedStatus;
    case 'check_first_launch': return firstLaunch;
    case 'check_default_legacy_database': return null;
    case 'initialize_fresh_database': return undefined;
    case 'save_onboarding_status_cmd': return undefined;
    case 'builtin_ai_get_recommended_model': return 'qwen3.5:2b';
    case 'complete_onboarding': return undefined;
    default: throw new Error('Unexpected request during setup: ' + name);
  }
});
mock.module('@tauri-apps/api/core', () => ({ invoke }));
mock.module('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));
mock.module('@tauri-apps/plugin-os', () => ({ platform: () => testPlatform }));
mock.module('sonner', () => ({ toast: { error: () => {}, warning: () => {}, info: () => {} } }));
const { OnboardingProvider, useOnboarding } = await import('../../src/contexts/OnboardingContext');
const { OnboardingFlow } = await import('../../src/components/onboarding/OnboardingFlow');
const { DownloadProgressStep } = await import('../../src/components/onboarding/steps/DownloadProgressStep');
let renderer: ReactTestRenderer | undefined;
let completeCount: number;
let step: number;
function Probe() {
  step = useOnboarding().currentStep;
  return null;
}
beforeEach(() => {
  calls = [];
  savedStatus = null;
  firstLaunch = false;
  completeCount = 0;
  testPlatform = 'windows';
});
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
});
async function renderFlow() {
  await act(async () => {
    renderer = create(<OnboardingProvider><Probe /><OnboardingFlow onComplete={() => completeCount++} /></OnboardingProvider>);
  });
}
async function click(text: string) {
  const button = renderer!.root.findAllByType('button').find(b => b.children.includes(text));
  expect(button).toBeTruthy();
  await act(async () => { await button!.props.onClick(); });
}
function expectNoEngineCalls() {
  expect(calls.map(c => c.name).filter(n => /download|_init$|_is_model_ready|_has_available_models|_get_available_models/.test(n))).toEqual([]);
}
describe('lazy engine onboarding actual React entrypoint', () => {
  test('fresh Windows onboarding completes without either model or download', async () => {
    firstLaunch = true;
    await renderFlow();
    await click('Get Started');
    await click('Continue');
    expect(step).toBe(3);
    expectNoEngineCalls();
    await click('Start using Meetily');
    expect(completeCount).toBe(1);
    expect(calls.find(c => c.name === 'complete_onboarding')?.args).toEqual({ model: 'qwen3.5:2b' });
    expect(calls.some(c => c.name === 'initialize_fresh_database')).toBeTrue();
    expectNoEngineCalls();
  });
  test('legacy interrupted download step resumes without starting a download', async () => {
    savedStatus = { completed: false, current_step: 3, model_status: { parakeet: 'downloading', summary: 'not_downloaded', selected_summary_model: 'qwen3.5:4b' } };
    await renderFlow();
    await click('Start using Meetily');
    expect(calls.find(c => c.name === 'complete_onboarding')?.args).toEqual({ model: 'qwen3.5:4b' });
    expect(completeCount).toBe(1);
    expectNoEngineCalls();
  });
  test('legacy Windows step 4 is recoverable', async () => {
    savedStatus = { completed: false, current_step: 4, model_status: { parakeet: 'not_downloaded', summary: 'not_downloaded' } };
    await renderFlow();
    await click('Start using Meetily');
    expect(completeCount).toBe(1);
    expectNoEngineCalls();
  });
  test('macOS moves to permissions before completion and does not download', async () => {
    await act(async () => { renderer = create(<OnboardingProvider><Probe /><DownloadProgressStep isMac onComplete={() => completeCount++} /></OnboardingProvider>); });
    await click('Continue to permissions');
    expect(step).toBe(4);
    expect(completeCount).toBe(0);
    expect(calls.some(c => c.name === 'complete_onboarding')).toBeFalse();
    expectNoEngineCalls();
  });
});
