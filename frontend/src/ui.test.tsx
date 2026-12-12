import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import EventEditor from './components/EventEditor';
import { addDays, clockLabel, dayLabel, nowIn, offsetLabel } from './format';
import { StoreProvider } from './store';

const calls: { url: string; method: string; body: any }[] = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal('WebSocket', class { close() {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method!, body: init.body ? JSON.parse(init.body as string) : null });
    return { ok: true, json: async () => (url === '/api/settings' ? { default_reminder: 15, timezone: 'Asia/Kolkata' } : { id: 1, title: 'x' }) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('formats times, offsets and days', () => {
  expect(clockLabel('00:05')).toBe('12:05 AM');
  expect(clockLabel('15:00')).toBe('3:00 PM');
  expect(offsetLabel(1440)).toBe('1 day before');
  expect(offsetLabel(90)).toBe('1 hour 30 min before');
  expect(dayLabel('2026-03-11', '2026-03-10')).toBe('Tomorrow');
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(nowIn('Asia/Kolkata', new Date('2026-03-10T20:00:00Z'))).toBe('2026-03-11T01:30:00');
});

test('manual creation sends every field and two reminders', async () => {
  const close = vi.fn();
  render(<StoreProvider><EventEditor draft={{ date: '2026-03-11' }} onClose={close} /></StoreProvider>);
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fill('Title', 'Planning');
  fill('Start', '15:00');
  fill('Description', 'Roadmap');
  fill('Participants (comma separated)', 'Asha, Ravi');
  fireEvent.click(screen.getByText('1 hour before'));
  fireEvent.click(screen.getByText('10 min before'));
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(close).toHaveBeenCalled());
  const post = calls.find((c) => c.method === 'POST')!;
  expect(post.url).toBe('/api/events');
  expect(post.body).toMatchObject({ title: 'Planning', date: '2026-03-11', start_time: '15:00', end_time: null, participants: ['Asha', 'Ravi'] });
  expect(post.body.reminders).toEqual(expect.arrayContaining([60, 10]));
  expect(post.body.client_key).toBeTruthy();
});

test('deleting needs a second click', async () => {
  render(<StoreProvider><EventEditor draft={{ id: 7, title: 'Old', reminders: [] }} onClose={() => {}} /></StoreProvider>);
  fireEvent.click(screen.getByText('Delete'));
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  fireEvent.click(screen.getByText('Confirm delete'));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/events/7')).toBe(true));
});

test('the pop-up close button closes it and cancels, even while still listening', async () => {
  let socket: any;
  vi.stubGlobal('WebSocket', class {
    constructor() { socket = this; setTimeout(() => this.onopen?.(), 0); }
    onopen?: () => void; onmessage?: (e: { data: string }) => void; onclose?: () => void;
    close() {}
  });
  const visible: boolean[] = [];
  (window as any).cally = { token: 't', setOverlayVisible: (v: boolean) => visible.push(v), openAssistant() {} };
  const { default: Overlay } = await import('./Overlay');
  render(<StoreProvider><Overlay /></StoreProvider>);
  const send = (m: object) => act(() => socket.onmessage({ data: JSON.stringify(m) }));
  await waitFor(() => expect(socket).toBeTruthy());

  send({ type: 'voice_state', state: 'listening', wake_active: true });
  await waitFor(() => expect(visible.at(-1)).toBe(true));
  fireEvent.click(screen.getByLabelText('Close'));
  await waitFor(() => expect(visible.at(-1)).toBe(false));
  expect(calls.some((c) => c.url === '/api/voice/cancel' && c.method === 'POST')).toBe(true);

  send({ type: 'voice_state', state: 'listening', wake_active: true }); // the service has not caught up yet
  await new Promise((r) => setTimeout(r, 50));
  expect(visible.at(-1)).toBe(false);

  send({ type: 'voice_state', state: 'idle', wake_active: true });
  send({ type: 'voice_state', state: 'listening', wake_active: true }); // the next wake-up shows it again
  await waitFor(() => expect(visible.at(-1)).toBe(true));
  delete (window as any).cally;
});
