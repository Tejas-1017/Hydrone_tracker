import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ROLES } from '@/lib/labels';

const STAGES = [
  [
    'Write the project',
    'The lead writes what will be done, sets a deadline and adds people.',
  ],
  [
    'Everyone signs',
    'Required people sign. After the last signature the text is locked.',
  ],
  [
    'Weekly check-ins',
    'Before each meeting, members say what is done, blocked and next.',
  ],
  [
    'Progress report',
    'A draft is written 24 hours before the meeting. The lead checks it and publishes it.',
  ],
  [
    'Meeting and minutes',
    'The scribe or lead records what happened. Minutes are then locked.',
  ],
];

export default function Help() {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">A project from start to finish</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-4">
            {STAGES.map(([title, text], i) => (
              <li key={title} className="flex gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {i + 1}
                </span>
                <div>
                  <p className="font-medium">{title}</p>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-muted-foreground">
            Steps 3 to 5 repeat every week until the deadline. Changing a signed project
            means everyone signs again.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Who does what</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="space-y-2 text-sm">
            {Object.values(ROLES).map((role) => (
              <div key={role.label} className="flex gap-3">
                <dt className="w-24 shrink-0 font-semibold">{role.label}</dt>
                <dd>{role.help}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </>
  );
}
