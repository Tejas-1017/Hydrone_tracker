'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const TONES = {
  good: 'bg-emerald-100 text-emerald-800',
  warn: 'bg-amber-100 text-amber-900',
  bad: 'bg-red-100 text-red-800',
  info: 'bg-blue-100 text-blue-800',
  neutral: 'bg-slate-100 text-slate-700',
};

export function Status({ label, tone = 'neutral' }) {
  return (
    <Badge variant="secondary" className={TONES[tone]}>
      {label}
    </Badge>
  );
}

/** A labelled input, textarea or (with `options`) dropdown. */
export function Field({ label, hint, multiline, options, ...props }) {
  const id = useId();
  let control;
  if (options) {
    control = (
      <Select {...props}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([value, text]) => (
            <SelectItem key={value} value={value}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else {
    const Control = multiline ? Textarea : Input;
    control = <Control id={id} {...props} />;
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {control}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>That did not work</AlertTitle>
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  );
}

/** A form that shows server errors, blocks double submits and confirms success. */
export function Form({ onSubmit, submitLabel, success, children, reset = false }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function handle(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
      if (success) toast.success(success);
      if (reset) form.reset();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={handle} className="space-y-4">
      {children}
      <ErrorNote error={error} />
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : submitLabel}
      </Button>
    </form>
  );
}

/** Runs a button action; failures appear as a message at the bottom. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (fn, success) => {
    setBusy(true);
    try {
      await fn();
      if (success) toast.success(success);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

/** A button that explains what will happen and asks before doing it. */
export function Confirm({ trigger, title, description, confirmLabel, onConfirm }) {
  return (
    <Dialog>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Go back</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button onClick={onConfirm}>{confirmLabel}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A row of numbered stages showing where something is. */
export function Steps({ steps, current }) {
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2">
      {steps.map((step, i) => (
        <li
          key={step}
          aria-current={i === current ? 'step' : undefined}
          className="flex items-center gap-2 text-sm"
        >
          <span
            className={cn(
              'flex size-6 items-center justify-center rounded-full border text-xs font-semibold',
              i < current && 'border-emerald-600 bg-emerald-600 text-white',
              i === current && 'border-primary bg-primary text-primary-foreground',
              i > current && 'text-muted-foreground',
            )}
          >
            {i < current ? <Check className="size-3.5" aria-label="done" /> : i + 1}
          </span>
          <span className={i === current ? 'font-semibold' : 'text-muted-foreground'}>
            {step}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function NextStep({ children, action }) {
  return (
    <Alert className="border-blue-200 bg-blue-50">
      <AlertTitle>What happens now</AlertTitle>
      <AlertDescription className="text-slate-700">
        <p>{children}</p>
        {action && <div className="mt-3">{action}</div>}
      </AlertDescription>
    </Alert>
  );
}

export function Loading({ error }) {
  if (error) return <ErrorNote error={error} />;
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

export function useLoad(loader, deps) {
  const [state, setState] = useState({ data: null, error: '' });
  // The caller lists the dependencies of `loader`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps);
  const reload = useCallback(
    () =>
      load()
        .then((data) => setState({ data, error: '' }))
        .catch((err) => setState({ data: null, error: err.message })),
    [load],
  );
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload };
}

export const splitLines = (text) =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
