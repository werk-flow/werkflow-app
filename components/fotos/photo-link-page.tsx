'use client';

import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { SectionError } from '@/components/ui/section-error';
import { Textarea } from '@/components/ui/textarea';
import { useClientRead } from '@/hooks/use-client-read';
import type { CustomerActions, CustomerBusiness, CustomerPhotoName } from '@/lib/photo-cases/customer-client';
import { readCustomerDraft, writeCustomerDraft, type CustomerDraft } from '@/lib/photo-cases/customer-draft';
import {
  CUSTOMER_TEXT_LIMITS,
  PHOTO_TOPIC_LABELS,
  PHOTO_TOPIC_QUESTIONS,
  PHOTO_TOPICS,
  type PhotoTopic,
} from '@/lib/photo-cases/customer-form';
import { describeOpenFailure } from '@/lib/photo-cases/customer-messages';
import { PHOTO_MOTIFS } from '@/lib/photo-cases/customer-motifs';
import { CodeForm } from './code-form';
import { FurtherRequest } from './further-request';
import { GasWarning, GuestFrame, StepActions, ThreeLinesSkeleton } from './guest-frame';
import { NothingMissing, Received } from './link-outcome';
import { GuidedPhoto } from './photo-step';
import { SendStep } from './send-step';
import { useCustomerPhotos } from './use-customer-photos';
import { useLinkToken } from './use-link-token';

const START_TITLE = 'Was ist bei Ihnen los?';
const BEGIN = 'Los geht’s';

/** The first screen while its link opens. The gas warning is part of the server's HTML and never waits. */
export function PhotoLinkLoading() {
  return (
    <GuestFrame title={START_TITLE} above={<GasWarning />} loading>
      <ThreeLinesSkeleton />
      <ButtonSkeleton size="form-submit">{BEGIN}</ButtonSkeleton>
    </GuestFrame>
  );
}

function StartStep({ businessName, onBegin }: { businessName: string; onBegin: () => void }) {
  return (
    <>
      <p className="text-sm">
        {businessName} möchte Ihr Anliegen kennen, bevor jemand zu Ihnen fährt. Dafür genügen Fotos und kurze
        Angaben.
      </p>
      <Button size="form-submit" className="md:self-start" onClick={onBegin}>
        {BEGIN}
      </Button>
    </>
  );
}

type Go = (step: CustomerDraft['step'], changes?: Partial<CustomerDraft>) => void;

function TopicStep({ draft, go }: { draft: CustomerDraft; go: Go }) {
  return (
    <div className="grid gap-2">
      {PHOTO_TOPICS.map((option) => (
        <Button
          key={option}
          size="choice"
          variant={option === draft.topic ? 'selected' : 'outline'}
          // Another topic asks other questions; the customer's own sentence stays.
          onClick={() =>
            go('photos', { topic: option, photo: 0, answers: option === draft.topic ? draft.answers : {} })
          }
        >
          {PHOTO_TOPIC_LABELS[option]}
        </Button>
      ))}
      <Button variant="ghost" size="form-submit" onClick={() => go('start')}>
        Zurück
      </Button>
    </div>
  );
}

function QuestionsStep({
  topic,
  draft: { answers, text },
  change,
  go,
}: {
  topic: PhotoTopic;
  draft: CustomerDraft;
  change: (changes: Partial<CustomerDraft>) => void;
  go: Go;
}) {
  return (
    <div className="space-y-5">
      {PHOTO_TOPIC_QUESTIONS[topic].map((question) => (
        <Field key={question.id} density="form" label={question.label}>
          <RadioGroup
            stacked="phone"
            options={question.options}
            value={answers[question.id] ?? ''}
            onChange={(value) => change({ answers: { ...answers, [question.id]: value } })}
          />
        </Field>
      ))}
      <Field
        density="form"
        label="Beschreiben Sie es kurz"
        description="Ein Satz genügt. Mit dem Mikrofon auf Ihrer Tastatur können Sie ihn auch sprechen."
      >
        <Textarea
          value={text}
          maxLength={CUSTOMER_TEXT_LIMITS.text}
          onChange={(event) => change({ text: event.target.value })}
        />
      </Field>
      <StepActions>
        <Button size="form-submit" onClick={() => go('contact')}>
          {text.trim() || Object.keys(answers).length > 0 ? 'Weiter' : 'Trotzdem weiter'}
        </Button>
        <Button
          variant="ghost"
          size="form-submit"
          onClick={() => go('photos', { photo: PHOTO_MOTIFS[topic].length - 1 })}
        >
          Zurück
        </Button>
      </StepActions>
    </div>
  );
}

function CustomerSteps({
  token,
  business,
  stored,
  actions,
}: {
  token: string;
  business: CustomerBusiness;
  stored: readonly CustomerPhotoName[];
  actions: CustomerActions;
}) {
  const [draft, setDraft] = useState(() => readCustomerDraft(token));
  const [moved, setMoved] = useState(false);
  const [sent, setSent] = useState<{ repeated: boolean } | null>(null);
  const { photos, unsettled } = useCustomerPhotos(token, stored, draft.unsettled, actions);
  const change = (changes: Partial<CustomerDraft>) => setDraft((current) => ({ ...current, ...changes }));
  useEffect(
    () => writeCustomerDraft(token, sent ? null : { ...draft, unsettled }),
    [token, draft, unsettled, sent],
  );
  const go: Go = (step, changes = {}) => {
    setMoved(true);
    change({ ...changes, step });
  };

  if (sent) return <Received business={business} moved repeated={sent.repeated} />;
  const { step, topic } = draft;
  if (step === 'start')
    return (
      <GuestFrame title={START_TITLE} above={<GasWarning />} business={business} moved={moved}>
        <StartStep businessName={business.name} onBegin={() => go('topic')} />
      </GuestFrame>
    );
  if (step === 'topic' || topic === null)
    return (
      <GuestFrame title="Worum geht es?" business={business} moved={moved}>
        <TopicStep draft={draft} go={go} />
      </GuestFrame>
    );
  if (step === 'photos')
    return (
      <GuidedPhoto
        topic={topic}
        index={Math.min(draft.photo, PHOTO_MOTIFS[topic].length - 1)}
        photos={photos}
        business={business}
        moved={moved}
        onShow={(photo) => go('photos', { photo })}
        onBack={() => go('topic')}
        onDone={() => go('questions')}
      />
    );
  if (step === 'questions')
    return (
      <GuestFrame title={PHOTO_TOPIC_LABELS[topic]} business={business} moved={moved}>
        <QuestionsStep topic={topic} draft={draft} change={change} go={go} />
      </GuestFrame>
    );
  return (
    <GuestFrame title="Wo sind Sie zu erreichen?" business={business} moved={moved}>
      <SendStep
        token={token}
        topic={topic}
        draft={draft}
        photos={photos}
        send={actions.send}
        onChange={change}
        onShowPhoto={(photo) => go('photos', { photo })}
        onBack={() => go('questions')}
        onSent={setSent}
      />
    </GuestFrame>
  );
}

function OpenedLink({ token, actions }: { token: string; actions: CustomerActions }) {
  // Keep the first sending's step on return from „Datenschutz“. A further request can be taken back meanwhile.
  const opened = useRef<(Awaited<ReturnType<CustomerActions['open']>> & { draft: CustomerDraft }) | null>(
    null,
  );
  const { data, failure } = useClientRead({
    read: async (signal) => {
      if (opened.current) return opened.current;
      const answer = await actions.open(token, signal);
      if (!answer.success) return answer;
      const result = { ...answer, draft: readCustomerDraft(token) };
      if (answer.link.state !== 'asked') opened.current = result;
      return result;
    },
    deps: [token],
    failureMessage: describeOpenFailure,
  });
  const link = data?.link;
  // Everything was sent, perhaps from another tab: what this one still holds goes too, and the page says so. An entry
  // begins with its topic, and going back to the first screen keeps it; a further sending has a text or a photo.
  const draft = data?.draft;
  const held =
    !!draft &&
    (draft.topic !== null || draft.text !== '' || draft.hasFurtherPhoto || draft.unsettled.length > 0);
  const received = link?.state === 'received';
  useEffect(() => {
    if (received) writeCustomerDraft(token, null);
  }, [received, token]);
  if (failure && !link)
    return (
      <GuestFrame title={START_TITLE} above={<GasWarning />}>
        <SectionError failure={failure} />
      </GuestFrame>
    );
  if (!link) return <PhotoLinkLoading />;
  if (link.state === 'invalid')
    return (
      <GuestFrame title="Dieser Link gilt nicht mehr" above={<GasWarning />}>
        <p className="text-sm">
          Vielleicht ist er abgelaufen oder nicht vollständig angekommen. Rufen Sie Ihren Betrieb an, dann
          bekommen Sie einen neuen Link oder einen Code.
        </p>
        <CodeForm redeem={actions.redeem} />
      </GuestFrame>
    );
  if (link.state === 'received') return <Received business={link.business} repeated={held} />;
  if (link.state === 'withdrawn')
    return <NothingMissing business={link.business} unsent={draft?.text ?? ''} />;
  return link.state === 'asked' ? (
    <>
      {failure && <SectionError failure={failure} />}
      <FurtherRequest
        key={link.request.id}
        token={token}
        business={link.business}
        request={link.request}
        stored={link.photos}
        actions={actions}
      />
    </>
  ) : (
    <CustomerSteps token={token} business={link.business} stored={link.photos} actions={actions} />
  );
}

/** The page behind a photo link: what the link or a code opens, the steps, and the confirmation. */
export function PhotoLinkPage({ actions }: { actions: CustomerActions }) {
  const token = useLinkToken();
  if (token === null) return <PhotoLinkLoading />;
  if (token) return <OpenedLink key={token} token={token} actions={actions} />;
  return (
    <GuestFrame title="Geben Sie Ihren Code ein" above={<GasWarning />}>
      <CodeForm redeem={actions.redeem} />
    </GuestFrame>
  );
}
