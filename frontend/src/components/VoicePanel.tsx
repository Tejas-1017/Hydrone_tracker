import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, Mic, MicOff, Square, Volume2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { api } from '../api';
import { useStore } from '../store';

const LABEL = { idle: 'Idle', listening: 'Listening…', processing: 'Thinking…', speaking: 'Speaking…' };
const SHAPE = [0.4, 0.7, 0.5, 0.9, 0.6, 1, 0.75, 1, 0.6, 0.9, 0.5, 0.7, 0.4, 0.8, 0.5, 0.9, 0.6];

export default function VoicePanel() {
  const { voice, level, lines, review, send, setReview, notify, settings } = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const micOn = settings?.microphone_enabled ?? true;
  const off = !micOn && voice.state === 'idle';
  const active = voice.state === 'listening' || voice.state === 'processing';

  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }); }, [lines.length]);

  const call = (path: string) => api(path, 'POST').catch((e) => notify(e.message, 'error'));
  const say = async (value: string, method: 'text' | 'voice' = 'text') => {
    setBusy(true);
    await send(value, method);
    setBusy(false);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    say(text.trim());
    setText('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="min-h-24 flex-1 space-y-3 overflow-auto" aria-live="polite">
        {lines.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
            <p className="font-medium">What would you like to schedule?</p>
            <p className="text-sm text-muted-foreground">
              Say “Hey Buddy”, press the microphone, or type.<br />Try “Schedule a meeting with Rahul tomorrow at 3 PM”.
            </p>
          </div>
        )}
        {lines.map((line, i) => (
          <div key={i} className={`flex flex-col gap-2 ${line.who === 'you' ? 'items-end' : 'items-start'}`}>
            <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${line.who === 'you' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
              {line.text}
            </div>
            {line.who === 'you' && (
              <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setText(line.text)}>Edit and resend</button>
            )}
            {i === lines.length - 1 && !!line.options?.length && (
              <div className="flex flex-wrap gap-2">
                {line.options.map((option, n) => (
                  <Button key={option} size="sm" variant="outline" onClick={() => say(option.includes(' at ') ? String(n + 1) : option)}>{option}</Button>
                ))}
              </div>
            )}
          </div>
        ))}
        {lines.length > 0 && <div ref={end} />}
      </div>

      {review !== null && (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-sm text-muted-foreground">I heard this. Correct it if needed, then run it.</p>
          <div className="flex gap-2">
            <Input value={review} onChange={(e) => setReview(e.target.value)} aria-label="Recognised speech" />
            <Button onClick={() => say(review, 'voice')}>Run</Button>
            <Button variant="outline" onClick={() => setReview(null)}>Discard</Button>
          </div>
        </div>
      )}

      {voice.mic_error && (
        <p className="text-sm text-destructive">{voice.mic_error}{' '}
          {window.cally && <button className="underline" onClick={() => window.cally!.openMicSettings()}>Open microphone settings</button>}
        </p>
      )}
      {voice.wake_error && <p className="text-sm text-destructive">{voice.wake_error}</p>}

      <div className="space-y-3 rounded-xl border p-3">
        <div className="flex items-center gap-3">
          <Button size="icon-lg" className="rounded-full" variant={voice.state === 'listening' ? 'destructive' : 'default'} disabled={!micOn}
            onClick={() => call(active ? '/voice/cancel' : '/voice/listen')}
            aria-label={active ? 'Cancel listening' : 'Start listening'}>
            {off ? <MicOff /> : voice.state === 'processing' ? <Spinner /> : voice.state === 'speaking' ? <Volume2 /> : voice.state === 'listening' ? <X /> : <Mic />}
          </Button>
          <span className="w-32 text-sm text-muted-foreground" role="status">{off ? 'Microphone is off' : LABEL[voice.state]}</span>
          <div className="flex h-8 flex-1 items-center justify-center gap-[3px]" aria-hidden>
            {SHAPE.map((s, i) => (
              <span key={i} className={`w-[3px] rounded-full transition-[height] duration-75 ${voice.state === 'idle' ? 'bg-border' : 'bg-foreground'} ${voice.state === 'speaking' ? 'animate-pulse' : ''}`}
                style={{ height: voice.state === 'listening' ? `${12 + level * s * 88}%` : voice.state === 'speaking' ? `${s * 55}%` : '12%' }} />
            ))}
          </div>
          {voice.state === 'speaking' && <Button size="sm" variant="outline" onClick={() => call('/voice/stop-speaking')}><Square /> Stop</Button>}
        </div>
        <form onSubmit={submit}>
          <InputGroup>
            <InputGroupInput value={text} onChange={(e) => setText(e.target.value)} maxLength={2000}
              placeholder="Type a request…" aria-label="Message to Buddy" />
            <InputGroupAddon align="inline-end">
              <InputGroupButton type="submit" size="icon-xs" variant="default" disabled={busy || !text.trim()} aria-label="Send">
                {busy ? <Spinner /> : <ArrowUp />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </form>
      </div>
    </div>
  );
}
