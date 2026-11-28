'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Field, Form } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { api } from '@/lib/api';

// Set only by `npm run demo`.
const DEMO_PASSWORD = process.env.NEXT_PUBLIC_DEMO_PASSWORD;
const DEMO_ACCOUNTS = [
  ['boss', 'Boss', 'Assigns work and reviews it'],
  ['member', 'Employee', 'Estimates, signs and does the work'],
  ['lead', 'Project lead', 'Runs projects'],
  ['viewer', 'Viewer', 'Read only'],
  ['admin', 'Admin', 'Manages access'],
];

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const registering = mode === 'register';

  async function signIn(path, body) {
    await api(`/auth/${path}`, { method: 'POST', body });
    router.replace('/');
  }

  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-12">
      <div className="text-center">
        <h1 className="text-2xl font-bold">Project Tracker</h1>
        <p className="text-muted-foreground">
          Agree on a project, then follow it week by week.
        </p>
      </div>
      {DEMO_PASSWORD && (
        <Card>
          <CardHeader>
            <CardTitle>Try the demo</CardTitle>
            <CardDescription>One click signs you in as that person.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {DEMO_ACCOUNTS.map(([key, role, help]) => (
              <Button
                key={key}
                variant="outline"
                className="w-full justify-between"
                onClick={() =>
                  signIn('login', {
                    email: `${key}@demo.test`,
                    password: DEMO_PASSWORD,
                  }).catch((err) => setError(err.message))
                }
              >
                <span>{role}</span>
                <span className="text-muted-foreground">{help}</span>
              </Button>
            ))}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{registering ? 'Create an account' : 'Sign in'}</CardTitle>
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
          <Button
            variant="link"
            className="px-0"
            onClick={() => setMode(registering ? 'login' : 'register')}
          >
            {registering ? 'I already have an account' : 'New here? Create an account'}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
