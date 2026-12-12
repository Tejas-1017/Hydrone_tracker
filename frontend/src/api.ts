export interface Reminder {
  id: number; event_id: number; offset_minutes: number; remind_at: string;
  status: string; delivered_at: string | null; acknowledged: boolean;
}
export interface CalEvent {
  id: number; title: string; description: string; date: string; start_time: string; end_time: string;
  start_at: string; end_at: string; participants: string[]; location: string; meeting_link: string;
  status: 'scheduled' | 'completed' | 'cancelled'; reminders: Reminder[];
  created_at: string; updated_at: string; skipped_reminders?: number[];
}
export interface Settings {
  user_name: string; wake_word_enabled: boolean; microphone_enabled: boolean; voice_enabled: boolean;
  review_transcript: boolean; wake_on_name: boolean; wake_phrases: string; speech_speed: number; speech_volume: number; voice_name: string;
  input_device: string; silence_timeout: number; default_reminder: number; default_event_duration: number;
  timezone: string; theme: 'dark' | 'light'; llm_provider: string; llm_base_url: string; llm_model: string;
  stt_model: string; stt_device: string;
}
export interface Reply {
  text: string; expects_reply: boolean; action: string; event_ids: number[]; options: string[];
}
export interface SystemStatus {
  version: string; notifications: boolean; llm: { ok: boolean; detail: string }; models: { wake: boolean; tts: boolean; stt: boolean };
  model_status: string; voices: string[]; data_dir: string;
}

declare global {
  interface Window {
    cally?: {
      token: string;
      getAutoStart: () => Promise<boolean>;
      setAutoStart: (on: boolean) => Promise<boolean>;
      openMicSettings: () => void;
      openNotificationSettings: () => void;
      setOverlayVisible: (visible: boolean) => void;
      openAssistant: () => void;
      onNavigate: (cb: (path: string) => void) => () => void;
    };
  }
}

function readToken(): string {
  if (window.cally?.token) return window.cally.token;
  // Browser development: open http://127.0.0.1:5173/#token=... once.
  const match = window.location.hash.match(/token=([^&]+)/);
  if (match) {
    sessionStorage.setItem('cally-token', match[1]);
    history.replaceState(null, '', window.location.pathname);
  }
  return sessionStorage.getItem('cally-token') ?? '';
}
export const token = readToken();

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Buddy service is not reachable.', 0);
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null))?.detail;
    const message = Array.isArray(detail)
      ? detail.map((d) => `${d.loc?.at(-1)}: ${d.msg}`).join('; ')
      : detail ?? `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return response.json() as Promise<T>;
}
