'use client';

import { Confirm, Field, Form, useAction } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { CHOOSABLE_ROLES, ROLES } from '@/lib/labels';

const RESIGN = 'This changes a signed project, so everyone must sign again.';

export function Team({ project, members, isLead, onChange }) {
  const base = `/projects/${project._id}`;
  const action = useAction();
  const isDraft = project.status === 'draft';
  const editable = isLead && project.status !== 'completed';

  // Drafts change members directly; after that it is an amendment.
  const remove = (member) =>
    action.run(async () => {
      if (isDraft) {
        await api(`${base}/members/${member.userId}`, { method: 'DELETE' });
      } else {
        await api(`${base}/amend`, {
          method: 'POST',
          body: { removeMemberIds: [member.userId] },
        });
      }
      await onChange();
    }, `${member.name} removed`);

  async function add({ email, projectRole, mustSign }) {
    const member = { email, projectRole, mustSign: mustSign === 'on' };
    if (isDraft) await api(`${base}/members`, { method: 'POST', body: member });
    else {
      await api(`${base}/amend`, { method: 'POST', body: { upsertMembers: [member] } });
    }
    await onChange();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>People on this project</CardTitle>
        {editable && !isDraft && <CardDescription>{RESIGN}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-2">
          {members.map((m) => {
            const button = (
              <Button
                variant="outline"
                size="sm"
                disabled={action.busy}
                onClick={isDraft ? () => remove(m) : undefined}
              >
                Remove
              </Button>
            );
            return (
              <li
                key={m.userId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3"
              >
                <div>
                  <p className="font-medium">{m.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {ROLES[m.projectRole].label}: {ROLES[m.projectRole].help}
                    {m.mustSign && ' · must sign'}
                  </p>
                </div>
                {editable &&
                  (isDraft ? (
                    button
                  ) : (
                    <Confirm
                      trigger={button}
                      title={`Remove ${m.name}?`}
                      description={RESIGN}
                      confirmLabel="Remove"
                      onConfirm={() => remove(m)}
                    />
                  ))}
              </li>
            );
          })}
        </ul>
        {editable && (
          <div className="rounded-lg border bg-slate-50 p-4">
            <h3 className="mb-3 font-medium">Add someone</h3>
            <Form
              onSubmit={add}
              submitLabel={isDraft ? 'Add person' : 'Add and ask everyone to sign again'}
              success="Person added"
              reset
            >
              <Field
                label="Their email"
                name="email"
                type="email"
                hint="They need to have created an account already."
                required
              />
              <Field
                label="Role"
                name="projectRole"
                defaultValue="member"
                options={CHOOSABLE_ROLES.map((value) => [
                  value,
                  `${ROLES[value].label}: ${ROLES[value].help}`,
                ])}
              />
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="mustSign" /> This person must sign the project
              </label>
            </Form>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
