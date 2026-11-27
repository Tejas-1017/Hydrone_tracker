import { useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/auth.js';
import { Card, Field, Form } from '../components/ui.jsx';

export default function Login() {
  const { setUser } = useAuth();
  const [mode, setMode] = useState('login');
  const registering = mode === 'register';

  async function submit(body) {
    const { user } = await api(`/auth/${mode}`, { method: 'POST', body });
    setUser(user);
  }

  return (
    <main className="mx-auto mt-16 max-w-sm p-4">
      <Card title={registering ? 'Create an account' : 'Sign in'}>
        <Form
          key={mode}
          onSubmit={submit}
          submitLabel={registering ? 'Register' : 'Sign in'}
        >
          {registering && <Field label="Name" name="name" required />}
          <Field label="Email" name="email" type="email" required />
          <Field
            label="Password"
            name="password"
            type="password"
            minLength={registering ? 8 : 1}
            required
          />
        </Form>
        <button
          type="button"
          className="mt-3 text-sm text-blue-700 underline"
          onClick={() => setMode(registering ? 'login' : 'register')}
        >
          {registering ? 'I already have an account' : 'Create an account'}
        </button>
      </Card>
    </main>
  );
}
