'use client';

import { usePortalRouter } from '@/components/link';
import { ErrorNote, Field, Form } from '@/components/shared';
import { Card, CardContent } from '@/components/ui/card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function NewProject() {
  const router = usePortalRouter();
  const { user } = useAuth();
  if (user.globalRole !== 'admin' && !user.canCreateProjects && !user.canAssignWork) {
    return <ErrorNote error="You are not allowed to create projects. Ask an admin." />;
  }
  return (
    <>
      <div>
        <h1 className="text-3xl font-bold tracking-tight">New project</h1>
        <p className="text-muted-foreground">
          It starts as a draft. You add people and send it for signing next.
        </p>
      </div>
      <Card>
        <CardContent>
          <Form
            onSubmit={async (body) => {
              const { project } = await api('/projects', { method: 'POST', body });
              router.push(`/projects/${project._id}?tab=about`);
            }}
            submitLabel="Create draft"
          >
            <Field label="Project name" name="title" required />
            <Field
              label="What is the project about?"
              name="description"
              multiline
              rows={5}
              hint="This is the text everyone will sign."
              required
            />
            <Field
              label="Final deadline"
              name="deadline"
              type="date"
              hint="Meetings happen weekly until this date, so allow at least two weeks."
              required
            />
            <Field
              label="Time zone"
              name="timezone"
              defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone}
              required
            />
          </Form>
        </CardContent>
      </Card>
    </>
  );
}
