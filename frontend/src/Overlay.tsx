import { useEffect, useRef, useState } from 'react';
import { Mic, Volume2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { api } from './api';
import { useStore } from './store';

const LABEL = { idle: 'Done', listening: 'Listening…', processing: 'Thinking…', speaking: 'Speaking…' };
const SHAPE = [0.5, 0.8, 0.6, 1, 0.7, 0.9, 0.5];
const LINGER_MS = 5000;

/** The small bar shown at the bottom of the screen while Buddy is being spoken to. */
export default function Overlay() {
  const { voice, level, lines, review, flash } = useStore();
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false); // closed by hand; stays closed until this exchange ends
  const first = useRef(0); // index of the first line of the current exchange
  const shownFlash = useRef(flash?.id);
  const busy = voice.state !== 'idle';

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }, []);

  useEffect(() => {
    const fresh = flash?.id !== shownFlash.current;
    if (dismissed) {
      setVisible(false);
      if (!busy && review === null) setDismissed(false);
      return;
    }
    if (busy || review !== null) {
      if (!visible) first.current = lines.length;
      setVisible(true);
      return;
    }
    if (fresh) shownFlash.current = flash?.id;
    if (!visible) return;
    const timer = setTimeout(() => setVisible(false), LINGER_MS);
    return () => clearTimeout(timer);
  }, [busy, review, lines.length, flash, visible, dismissed]);

  useEffect(() => { window.cally?.setOverlayVisible(visible); }, [visible]);

  const current = lines.slice(first.current);
  const you = [...current].reverse().find((l) => l.who === 'you')?.text;
  const cally = [...current].reverse().find((l) => l.who === 'cally')?.text;
  const close = () => {
    if (busy) api('/voice/cancel', 'POST').catch(() => {});
    setDismissed(true);
  };

  return (
    <div className="flex h-screen items-end p-2">
      <div className="w-full rounded-2xl border bg-popover p-3 text-popover-foreground shadow-lg" role="dialog" aria-label="Buddy">
        <div className="flex items-center gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
            {voice.state === 'processing' ? <Spinner /> : voice.state === 'speaking' ? <Volume2 className="size-4" /> : <Mic className="size-4" />}
          </div>
          <span className="text-sm font-medium" role="status">{LABEL[voice.state]}</span>
          <div className="flex h-6 flex-1 items-center gap-[3px]" aria-hidden>
            {voice.state === 'listening' && SHAPE.map((s, i) => (
              <span key={i} className="w-[3px] rounded-full bg-foreground transition-[height] duration-75" style={{ height: `${15 + level * s * 85}%` }} />
            ))}
          </div>
          <Button variant="ghost" size="icon-sm" onClick={close} aria-label="Close"><X /></Button>
        </div>
        <div className="mt-2 space-y-1 text-sm empty:hidden">
          {you && <p className="line-clamp-2 text-muted-foreground">“{you}”</p>}
          {cally && <p className="line-clamp-4">{cally}</p>}
          {!cally && !busy && flash && <p className="text-muted-foreground">{flash.text}</p>}
          {!you && voice.state === 'listening' && <p className="text-muted-foreground">Go ahead, I’m listening.</p>}
          {review !== null && <Button size="sm" onClick={() => window.cally?.openAssistant()}>Check what I heard</Button>}
        </div>
      </div>
    </div>
  );
}
