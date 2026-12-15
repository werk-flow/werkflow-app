import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatusPill } from '@/components/shared/status-pill';

describe('StatusPill', () => {
  test('refuses a foreign state, a colour, a variant and a class at the typecheck', () => {
    const refused = [
      // @ts-expect-error A request's state is no job state.
      <StatusPill key="state" domain="job" state="offen">
        Offen
      </StatusPill>,
      // @ts-expect-error A pill takes no colour.
      <StatusPill key="color" domain="job" state="fertig" color="success">
        Fertig
      </StatusPill>,
      // @ts-expect-error A pill takes no variant.
      <StatusPill key="variant" domain="job" state="fertig" variant="success">
        Fertig
      </StatusPill>,
      // @ts-expect-error A pill takes no class.
      <StatusPill key="class" domain="job" state="fertig" className="bg-success-soft">
        Fertig
      </StatusPill>,
    ];
    expect(refused).toHaveLength(4);
  });

  test('a truncated pill keeps its whole word in the tooltip', () => {
    const pill = renderToStaticMarkup(
      <StatusPill domain="project" state="in_bearbeitung" truncate>
        In Bearbeitung · automatisch
      </StatusPill>,
    );
    expect(pill).toContain('title="In Bearbeitung · automatisch"');
  });
});
