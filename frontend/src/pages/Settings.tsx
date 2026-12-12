import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { api, type Settings, type SystemStatus } from '../api';
import PageTitle from '../components/PageTitle';
import { offsetLabel, REMINDER_CHOICES } from '../format';
import { useData, useStore } from '../store';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card><CardHeader><CardTitle>{title}</CardTitle></CardHeader><CardContent className="space-y-4">{children}</CardContent></Card>
);

const Toggle = ({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-center justify-between gap-4 text-sm">
    <span>{label}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
    <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
  </label>
);

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="grid gap-1.5 text-sm font-medium">{label}{children}</label>
);

export default function SettingsPage() {
  const { settings, saveSettings, notify, version } = useStore();
  const devices = useData<string[]>('/voice/devices', []);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [autoStart, setAutoStart] = useState<boolean | null>(null);
  const [fallback, setFallback] = useState<boolean | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    api<SystemStatus>('/system/status').then(setStatus).catch(() => setStatus(null));
  }, [version, tick]);
  useEffect(() => {
    api<{ installed: boolean }>('/system/fallback').then((r) => setFallback(r.installed)).catch(() => {});
    window.cally?.getAutoStart().then(setAutoStart);
  }, []);
  const downloading = !!status?.model_status && !/ready|Failed/.test(status.model_status);
  useEffect(() => {
    if (!downloading) return;
    const timer = setInterval(() => setTick((t) => t + 1), 2000);
    return () => clearInterval(timer);
  }, [downloading]);

  if (!settings) return <p className="text-muted-foreground">Loading…</p>;
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => saveSettings({ [key]: value });
  const text = (key: 'user_name' | 'wake_phrases' | 'llm_model' | 'llm_base_url') => (
    <Input key={settings[key]} defaultValue={settings[key]}
      onBlur={(e) => e.target.value !== settings[key] && set(key, e.target.value)} />
  );
  const slider = (key: 'silence_timeout' | 'speech_speed' | 'speech_volume', min: number, max: number, step: number) => (
    <Slider key={settings[key]} min={min} max={max} step={step} defaultValue={[settings[key]]}
      onValueCommit={([value]) => set(key, value)} aria-label={key.replace('_', ' ')} />
  );
  const post = (path: string, message: string) =>
    api(path, 'POST').then(() => { notify(message); setTick((t) => t + 1); }).catch((e) => notify(e.message, 'error'));
  const ready = status && Object.values(status.models).every(Boolean);
  const zones = (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone');

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle title="Settings" />

      <Section title="Profile and calendar">
        <Field label="Your name">{text('user_name')}</Field>
        <Field label="Timezone">
          <NativeSelect className="w-full" value={settings.timezone} onChange={(e) => set('timezone', e.target.value)}>
            {[...new Set([settings.timezone, 'Asia/Kolkata', ...zones])].map((z) => <NativeSelectOption key={z}>{z}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Default meeting length">
            <NativeSelect className="w-full" value={settings.default_event_duration} onChange={(e) => set('default_event_duration', Number(e.target.value))}>
              {[15, 30, 45, 60, 90, 120].map((m) => <NativeSelectOption key={m} value={m}>{m} minutes</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field label="Default reminder">
            <NativeSelect className="w-full" value={settings.default_reminder} onChange={(e) => set('default_reminder', Number(e.target.value))}>
              {[0, ...REMINDER_CHOICES].map((m) => <NativeSelectOption key={m} value={m}>{offsetLabel(m)}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
        </div>
      </Section>

      <Section title="Voice input">
        <Toggle label="Microphone" hint="Off releases the microphone completely." checked={settings.microphone_enabled} onChange={(v) => set('microphone_enabled', v)} />
        <Toggle label="“Hey Buddy” wake word" hint="Processed on this PC. Works while Buddy is in the tray, not after you quit it." checked={settings.wake_word_enabled} onChange={(v) => set('wake_word_enabled', v)} />
        <Toggle label="Wake on the name alone" hint="Start a sentence with “Buddy”. Turn off if it wakes by accident." checked={settings.wake_on_name} onChange={(v) => set('wake_on_name', v)} />
        <Field label="Extra wake phrases (comma separated, English words)">{text('wake_phrases')}</Field>
        <Toggle label="Review what I said before running it" checked={settings.review_transcript} onChange={(v) => set('review_transcript', v)} />
        <Field label="Input device">
          <NativeSelect className="w-full" value={settings.input_device} onChange={(e) => set('input_device', e.target.value)}>
            <NativeSelectOption value="">Windows default</NativeSelectOption>
            {devices.map((d) => <NativeSelectOption key={d}>{d}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
        <Field label={`Stop listening after ${settings.silence_timeout.toFixed(1)} s of silence`}>{slider('silence_timeout', 0.6, 5, 0.1)}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Recognition model">
            <NativeSelect className="w-full" value={settings.stt_model} onChange={(e) => set('stt_model', e.target.value)}>
              <NativeSelectOption value="tiny.en">tiny.en (fastest)</NativeSelectOption><NativeSelectOption value="base.en">base.en</NativeSelectOption>
              <NativeSelectOption value="small">small (Hindi and English)</NativeSelectOption><NativeSelectOption value="small.en">small.en (English only)</NativeSelectOption><NativeSelectOption value="medium.en">medium.en (slow, accurate)</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field label="Recognition runs on">
            <NativeSelect className="w-full" value={settings.stt_device} onChange={(e) => set('stt_device', e.target.value)}>
              <NativeSelectOption value="cpu">CPU (recommended)</NativeSelectOption><NativeSelectOption value="cuda">NVIDIA GPU</NativeSelectOption>
            </NativeSelect>
          </Field>
        </div>
        {window.cally && <Button variant="outline" onClick={() => window.cally!.openMicSettings()}>Windows microphone permissions</Button>}
      </Section>

      <Section title="Spoken responses">
        <Toggle label="Speak responses and reminders" checked={settings.voice_enabled} onChange={(v) => set('voice_enabled', v)} />
        <Field label="Voice">
          <NativeSelect className="w-full" value={settings.voice_name} onChange={(e) => set('voice_name', e.target.value)}>
            {(status?.voices ?? [settings.voice_name]).map((v) => <NativeSelectOption key={v}>{v}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
        <Field label={`Speed ${settings.speech_speed.toFixed(2)}×`}>{slider('speech_speed', 0.5, 2, 0.05)}</Field>
        <Field label={`Volume ${Math.round(settings.speech_volume * 100)}%`}>{slider('speech_volume', 0, 1, 0.05)}</Field>
        <Button variant="outline" onClick={() => post('/voice/test', 'Playing a sample.')}>Test voice</Button>
      </Section>

      <Section title="Speech models">
        <p className="text-sm text-muted-foreground">
          {ready ? 'All offline speech models are installed.'
            : status?.model_status || 'Some speech models are missing (the chosen voice or recognition model).'}
        </p>
        {!ready && <Button disabled={downloading} onClick={() => post('/system/models', 'Download started.')}>Download models</Button>}
      </Section>

      <Section title="Language model">
        <p className={`text-sm ${status?.llm.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{status?.llm.detail ?? 'Checking…'}</p>
        <Field label="Provider">
          <NativeSelect className="w-full" value={settings.llm_provider} onChange={(e) => set('llm_provider', e.target.value)}>
            <NativeSelectOption value="ollama">Ollama (local)</NativeSelectOption>
            <NativeSelectOption value="openai_compatible">OpenAI-compatible cloud API</NativeSelectOption>
          </NativeSelect>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Model">{text('llm_model')}</Field>
          <Field label="Base URL">{text('llm_base_url')}</Field>
        </div>
        {settings.llm_provider !== 'ollama' && (
          <p className="text-xs text-destructive">Your requests will be sent to this provider. Put CALLY_LLM_API_KEY in {status?.data_dir}\.env and restart.</p>
        )}
      </Section>

      <Section title="Background and data">
        {status && !status.notifications && (
          <p className="text-sm text-destructive">Windows notifications are off, so reminders open as pop-up windows.
            {window.cally && <Button variant="link" className="h-auto px-1 py-0" onClick={() => window.cally!.openNotificationSettings()}>Open notification settings</Button>}
          </p>
        )}
        {autoStart !== null && <Toggle label="Start with Windows (in the tray)" checked={autoStart}
          onChange={(v) => window.cally!.setAutoStart(v).then(setAutoStart)} />}
        {fallback !== null && <Toggle label="Remind me even when Buddy is closed"
          hint="Adds a Windows scheduled task that checks every minute while you are signed in. Notifications only, no speech."
          checked={fallback} onChange={(v) => api<{ installed: boolean }>(`/system/fallback?enabled=${v}`, 'POST')
            .then((r) => setFallback(r.installed)).catch((e) => notify(e.message, 'error'))} />}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => post('/system/backup', 'Backup created.')}>Back up now</Button>
          <Button variant="destructive" onClick={() => api('/conversations', 'DELETE')
            .then(() => notify('Conversation history deleted.')).catch((e) => notify(e.message, 'error'))}>
            Delete conversation history
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Data folder: {status?.data_dir}</p>
      </Section>
    </div>
  );
}
