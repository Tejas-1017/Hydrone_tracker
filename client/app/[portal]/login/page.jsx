'use client';

import { usePortalRouter } from '@/components/link';
import { useState } from 'react';
import NextLink from 'next/link';
import { useParams } from 'next/navigation';
import { Field, Form, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { api } from '@/lib/api';
import { PORTALS } from '@/lib/portal';
import { cn } from '@/lib/utils';

// Set only by `npm run demo`.
const DEMO_PASSWORD = process.env.NEXT_PUBLIC_DEMO_PASSWORD;
const DEMO_EMAIL = { boss: 'boss@demo.test', employee: 'member@demo.test' };

export default function Login() {
  const router = usePortalRouter();
  const { portal } = useParams();
  const { data: options } = useLoad(() => api('/auth/options'), []);
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const registering = mode === 'register';
  // The boss section offers sign-up only while no boss exists yet.
  const canRegister =
    options?.signup && (portal === 'boss' ? options.needsBoss : !options.needsBoss);
  const other = portal === 'boss' ? 'employee' : 'boss';

  async function signIn(path, body) {
    await api(`/auth/${path}`, { method: 'POST', body });
    router.replace(`/${portal}`);
  }

  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-12">
      <div
        className={cn(
          'rounded-xl p-5 text-center text-white',
          portal === 'boss' ? 'bg-indigo-950' : 'bg-emerald-900',
        )}
      >
        <h1 className="text-2xl font-bold">{PORTALS[portal].name} sign-in</h1>
        <p className="text-sm opacity-80">{PORTALS[portal].help}</p>
      </div>
      {DEMO_PASSWORD && (
        <Button
          variant="outline"
          className="w-full"
          onClick={() =>
            signIn('login', {
              email: DEMO_EMAIL[portal],
              password: DEMO_PASSWORD,
            }).catch((err) => setError(err.message))
          }
        >
          Use the sample {PORTALS[portal].name.toLowerCase()}
        </Button>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Card>
        <CardHeader>
          <CardTitle>{registering ? 'Create an account' : 'Sign in'}</CardTitle>
          {options?.needsBoss && (
            <CardDescription>
              {portal === 'boss'
                ? 'No boss yet: the first account created here becomes the boss.'
                : 'The boss account must be created first, in the Boss section.'}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          <Form
            key={mode}
            onSubmit={(body) => signIn(mode, body)}
            submitLabel={registering ? 'Create account' : 'Sign in'}
          >
            {registering && <Field label="Your name" name="name" required />}
            <Field label="Email" name="email" type="email" required />
            <Field
              label="Password"
              name="password"
              type="password"
              minLength={registering ? 8 : 1}
              hint={registering ? 'At least 8 characters' : undefined}
              required
            />
          </Form>
          {(canRegister || registering) && (
            <Button
              variant="link"
              className="px-0"
              onClick={() => setMode(registering ? 'login' : 'register')}
            >
              {registering ? 'I already have an account' : 'New here? Create an account'}
            </Button>
          )}
        </CardContent>
      </Card>
      <p className="text-center text-sm">
        <NextLink className="text-primary hover:underline" href={`/${other}/login`}>
          Go to the {PORTALS[other].name} sign-in
        </NextLink>
      </p>
    </main>
  );
}
