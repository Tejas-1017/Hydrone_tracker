import { Link } from 'react-router';
import { api } from '../api/client.js';
import { Badge, Card, ErrorText, formatDateTime, useLoad } from './ui.jsx';

export default function Meetings({ projectId }) {
  const { data, error } = useLoad(
    () => api(`/projects/${projectId}/meetings`),
    [projectId],
  );
  return (
    <Card title="Weekly meetings">
      <ErrorText error={error} />
      {data?.meetings.length === 0 && (
        <p className="text-sm">No meetings fall before the deadline.</p>
      )}
      <ul className="divide-y divide-gray-100 text-sm">
        {data?.meetings.map((m) => (
          <li key={m._id} className="flex justify-between gap-2 py-2">
            <Link
              className="text-blue-700 underline"
              to={`/projects/${projectId}/meetings/${m._id}`}
            >
              Week {m.weekNumber} — {formatDateTime(m.scheduledAt)}
            </Link>
            <Badge value={m.status} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
