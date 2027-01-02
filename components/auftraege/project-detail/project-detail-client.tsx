import { NO_CLIENT } from '../job-detail/job-record-labels';
import { CLIENT_TYPE_LABELS, type Client } from '@/lib/jobs/types';

/**
 * The project's customer for an assigned employee. Without a link: the customer's page is the office's
 * (`canDoOfficeWork`) and sends everyone else away, and the office gets another project page by the same rule.
 */
export function ProjectDetailClient({ client }: { client: Client | null }) {
  if (!client) return <p className="text-muted-foreground">{NO_CLIENT}</p>;
  return (
    <div className="space-y-1 text-action wrap-anywhere">
      <p className="text-base font-semibold">{client.name}</p>
      <p className="text-muted-foreground">{CLIENT_TYPE_LABELS[client.clientType]}</p>
      {client.email && <p>E-Mail: {client.email}</p>}
      {client.phone && <p>Telefon: {client.phone}</p>}
    </div>
  );
}
