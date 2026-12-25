import { Fragment, type ReactNode } from 'react';

import { MetadataSection } from '@/components/shared/metadata-section';
import type { ScrubbedProblemReportContext } from '@/lib/problem-reports/schemas';

// The device capture of a report, on its page and with its original.

/** A token the scrubber removed because it may name a record. */
const REMOVED = 'bei der Bereinigung entfernt';

const DEVICE_LABELS: Record<string, string> = {
  ios: 'iPhone oder iPad',
  android: 'Android',
  windows: 'Windows',
  macos: 'Mac',
  linux: 'Linux',
  andere: 'anderes Gerät',
};
const BROWSER_LABELS: Record<string, string> = {
  chrome: 'Chrome',
  safari: 'Safari',
  firefox: 'Firefox',
  edge: 'Edge',
  samsung: 'Samsung Internet',
  andere: 'anderer Browser',
};

/** A route that breaks after a slash, so a narrow column keeps its parts whole. */
function RoutePath({ template }: { template: string }) {
  return template.split('/').map((part, index) => (
    <Fragment key={index}>
      {index > 0 && '/'}
      {index > 1 && <wbr />}
      {part}
    </Fragment>
  ));
}

const LABELS = ['Seite', 'Gerät', 'App-Version', 'Verbindung', 'Letzte Schritte', 'Fehler'] as const;
type ContextValues = Record<(typeof LABELS)[number], ReactNode>;

function contextValues(context: ScrubbedProblemReportContext): ContextValues {
  const { platform, browser, viewport } = context.device;
  return {
    Seite: <RoutePath template={context.routeTemplate} />,
    Gerät: `${DEVICE_LABELS[platform]}, ${BROWSER_LABELS[browser]}, ${viewport.width} × ${viewport.height}`,
    'App-Version': context.appVersion ?? <span className="text-muted-foreground">{REMOVED}</span>,
    Verbindung: context.offline ? 'offline' : 'online',
    'Letzte Schritte':
      context.recentActions.length === 0 ? (
        'keine aufgezeichnet'
      ) : (
        <ol>
          {context.recentActions.map((action, index) => (
            <li key={index}>
              {index + 1}. {action.controlLabel ? `„${action.controlLabel}“ auf ` : ''}
              <RoutePath template={action.routeTemplate} />
            </li>
          ))}
        </ol>
      ),
    Fehler:
      context.clientErrors.length === 0 ? (
        'keine aufgezeichnet'
      ) : (
        <ul>
          {context.clientErrors.map((clientError, index) => (
            <li key={index}>
              {[clientError.name, clientError.code, clientError.digest].filter(Boolean).join(' · ') ||
                REMOVED}{' '}
              auf <RoutePath template={clientError.routeTemplate} />
            </li>
          ))}
        </ul>
      ),
  };
}

/**
 * What the reporter's device captured: the original capture, or the scrubbed
 * one, where the app version and an error's name may be removed.
 */
export function ReportContext({ context }: { context: ScrubbedProblemReportContext | null }) {
  if (!context)
    return (
      <p className="text-action text-muted-foreground">
        Telefonisch aufgenommen: Zu dieser Meldung gibt es keine Angaben vom Gerät.
      </p>
    );
  const values = contextValues(context);
  return (
    <MetadataSection
      variant="compact"
      isEditable={false}
      fields={LABELS.map((label) => ({ label, value: values[label] }))}
    />
  );
}

/** The same facts while the report loads. */
export function ReportContextSkeleton() {
  return (
    <MetadataSection
      variant="compact"
      loading
      isEditable={false}
      fields={LABELS.map((label) => ({ label, value: null }))}
    />
  );
}
