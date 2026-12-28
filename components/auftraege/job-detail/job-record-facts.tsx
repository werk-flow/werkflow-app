import { formatSiteAddress } from '@/lib/clients/types';
import { KeyRound, MapPin, Phone, UserRound } from 'lucide-react';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import { CLIENT_TYPE_LABELS, type JobWithDetails } from '@/lib/jobs/types';
import { phoneHref } from '@/lib/ui/contact-links';

function phoneLine(phone: string) {
  return (
    <p className="flex items-start gap-2">
      <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <TextLink href={phoneHref(phone)}>{phone}</TextLink>
    </p>
  );
}

export function JobRelations({
  job: { client, contact, site },
  onClient,
}: {
  job: JobWithDetails;
  onClient: () => void;
}) {
  return (
    <>
      <Section
        title="Kunde"
        density="fact"
        state={{
          kind: 'ready',
          content: (
            <div className="space-y-1 text-action wrap-anywhere">
              {client ? (
                <>
                  <TextLink href={`/kunden/${client.id}`} className="press-link text-base font-semibold">
                    {client.name}
                  </TextLink>
                  <p className="text-muted-foreground">{CLIENT_TYPE_LABELS[client.clientType]}</p>
                  {client.email && <p>{client.email}</p>}
                  {client.phone && client.phone !== contact?.phone && phoneLine(client.phone)}
                </>
              ) : (
                <Button type="button" variant="outline" onClick={onClient}>
                  Kein Kunde zugewiesen
                </Button>
              )}
              {contact && (
                <>
                  <p className="flex items-start gap-2">
                    <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span>
                      {contact.name}
                      {contact.role ? ' (' + contact.role + ')' : ''}
                    </span>
                  </p>
                  {contact.phone && phoneLine(contact.phone)}
                </>
              )}
            </div>
          ),
        }}
      />
      {site && (
        <Section
          title="Einsatzort"
          density="fact"
          state={{
            kind: 'ready',
            content: (
              <div className="space-y-1 text-action wrap-anywhere">
                <p>{site.name}</p>
                {formatSiteAddress(site) && (
                  <p className="flex items-start gap-2">
                    <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    {formatSiteAddress(site)}
                  </p>
                )}
                {site.accessNotes && (
                  <p className="flex items-start gap-2">
                    <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    Zugang: {site.accessNotes}
                  </p>
                )}
              </div>
            ),
          }}
        />
      )}
    </>
  );
}

export function JobProjectFact({
  project,
  onProject,
}: {
  project: JobWithDetails['project'];
  onProject: () => void;
}) {
  return (
    <Section
      title="Projekt"
      density="fact"
      state={{
        kind: 'ready',
        content: (
          <div className="space-y-1 text-action wrap-anywhere">
            {project?.projectNumber ? (
              <>
                <TextLink
                  href={`/auftraege/projekt/${encodeURIComponent(project.projectNumber)}`}
                  className="press-link font-semibold"
                >
                  {project.name}
                </TextLink>
                <p className="text-muted-foreground">{project.projectNumber}</p>
              </>
            ) : (
              <Button type="button" variant="outline" onClick={onProject}>
                Keinem Projekt zugeordnet
              </Button>
            )}
          </div>
        ),
      }}
    />
  );
}
