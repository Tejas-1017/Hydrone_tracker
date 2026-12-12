import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, token, type CalEvent, type Reply, type Settings } from './api';
import { nowIn } from './format';

export type VoiceState = 'idle' | 'listening' | 'processing' | 'speaking';
export interface Voice {
  state: VoiceState; microphone_enabled: boolean; wake_active: boolean;
  mic_error: string | null; wake_error: string | null;
}
export interface Line { who: 'you' | 'cally'; text: string; options?: string[] }
export type NoticeKind = 'info' | 'error' | 'reminder';
export type Draft = Partial<CalEvent>;

interface Store {
  settings: Settings | null;
  version: number;
  connected: boolean;
  voice: Voice;
  level: number;
  lines: Line[];
  review: string | null;
  flash: { id: number; text: string } | null;
  editor: Draft | null;
  openEditor: (draft: Draft | null) => void;
  refresh: () => void;
  notify: (text: string, kind?: NoticeKind) => void;
  send: (text: string, method?: 'text' | 'voice') => Promise<void>;
  setReview: (text: string | null) => void;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  today: () => string;
}

const Context = createContext<Store>(null!);
export const useStore = () => useContext(Context);

const IDLE: Voice = { state: 'idle', microphone_enabled: true, wake_active: false, mic_error: null, wake_error: null };

export function StoreProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [version, setVersion] = useState(0);
  const [connected, setConnected] = useState(false);
  const [voice, setVoice] = useState<Voice>(IDLE);
  const [level, setLevel] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [review, setReview] = useState<string | null>(null);
  const [editor, openEditor] = useState<Draft | null>(null);
  const [flash, setFlash] = useState<Store['flash']>(null);

  const notify = useCallback((text: string, kind: NoticeKind = 'info') => {
    // Reminders stay on screen until dismissed.
    if (kind === 'error') toast.error(text);
    else if (kind === 'reminder') toast(text, { duration: Infinity, closeButton: true });
    else toast(text);
  }, []);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    api<Settings>('/settings').then(setSettings).catch((e) => notify(e.message, 'error'));
  }, [version, notify]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings?.theme !== 'light');
  }, [settings?.theme]);

  useEffect(() => {
    let socket: WebSocket;
    let timer: number;
    let closed = false;
    const connect = () => {
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${scheme}://${location.host}/ws${location.hash.startsWith('#/overlay') ? '?view=overlay' : ''}`, ['cally', token || 'none']);
      socket.onopen = () => { setConnected(true); refresh(); };
      socket.onclose = () => {
        setConnected(false);
        if (!closed) timer = window.setTimeout(connect, 2000);
      };
      socket.onmessage = (raw) => {
        const m = JSON.parse(raw.data);
        if (m.type === 'voice_state') { setVoice(m); if (m.state !== 'listening') setLevel(0); }
        else if (m.type === 'level') setLevel(m.value);
        else if (m.type === 'wake') { if (!location.hash.startsWith('#/overlay')) location.hash = '#/assistant'; }
        else if (m.type === 'transcript') {
          if (m.review) setReview(m.text);
          else setLines((l) => [...l, { who: 'you', text: m.text }]);
        } else if (m.type === 'response') setLines((l) => [...l, { who: 'cally', text: m.text, options: m.options }]);
        else if (m.type === 'data_changed') refresh();
        else if (m.type === 'reminder') { notify(`${m.title} · ${m.body}`, 'reminder'); refresh(); }
        else if (m.type === 'notice' || m.type === 'error') {
          setFlash({ id: Date.now(), text: m.message });
          notify(m.message, m.type === 'error' ? 'error' : 'info');
        }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); socket.close(); };
  }, [notify, refresh]);

  const send = useCallback(async (text: string, method: 'text' | 'voice' = 'text') => {
    setReview(null);
    setLines((l) => [...l, { who: 'you', text }]);
    try {
      // A reviewed voice transcript continues the voice conversation and gets a spoken answer.
      const reply = await api<Reply>('/assistant/message', 'POST', {
        text, input_method: method, session_id: method === 'voice' ? 'voice' : 'ui', speak: method === 'voice',
      });
      setLines((l) => [...l, { who: 'cally', text: reply.text, options: reply.options }]);
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  }, [notify]);

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    try {
      setSettings(await api<Settings>('/settings', 'PATCH', patch));
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  }, [notify]);

  const today = useCallback(() => nowIn(settings?.timezone ?? 'Asia/Kolkata').slice(0, 10), [settings?.timezone]);

  return (
    <Context.Provider value={{
      settings, version, connected, voice, level, lines, review, flash, editor, openEditor, refresh,
      notify, send, setReview, saveSettings, today,
    }}>
      {children}
    </Context.Provider>
  );
}

/** Fetch that re-runs whenever calendar data changes anywhere (UI, voice or scheduler). */
export function useData<T>(path: string, initial: T): T {
  const { version, notify } = useStore();
  const [data, setData] = useState<T>(initial);
  useEffect(() => {
    let live = true;
    api<T>(path).then((d) => live && setData(d)).catch((e) => live && notify(e.message, 'error'));
    return () => { live = false; };
  }, [path, version, notify]);
  return data;
}
