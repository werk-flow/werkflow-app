import { CANCEL_REVIEW, EXIT_CONFIRM } from '@/comparison-messages';
import { useRef, useState } from 'react';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCustomerView } from '@/components/worker-feedback';
import { CustomerAnswerForm } from '@/components/customer-answer';
import { FormScroll } from '@/components/ui/form-scroll';
import { CustomerReport } from '@/components/customer-report';
import { confirmDeletion } from '@/components/questions';
import { Button } from '@/components/ui/button';
import { SignaturePad, type PadHandle } from '@/components/ui/signature-pad';
import { Heading, Text } from '@/components/ui/text';
import type { Review } from '@/customer-decisions/decisions';
import { completeDrawing, type CustomerAnswer } from '@/customer-decisions/rules';
import {
  BACK,
  REVIEW_CHANGED,
  CLEAR,
  DECISION,
  decisionLine,
  DRAW,
  DRAW_FAILED,
  FINISHED,
  LEAVE,
  LEAVE_QUESTION,
  NO_INK,
  RETRY_SAVE,
  RETURN_PHONE,
  SAVE,
  SAVE_FAILED,
  SIGNED,
  TAKE,
} from '@/decision-messages';
import { SAVED_HERE } from '@/sending-messages';

type Step =
  | { kind: 'review' }
  | { kind: 'answer'; answer: CustomerAnswer; draw: boolean }
  | { kind: 'saved' };

/** The customer sees neither the worker's navigation nor the app's notices. */
export function CustomerReview({
  preview,
  unavailable = false,
  back,
  close,
}: {
  preview: Review;
  unavailable?: boolean;
  back: () => void;
  close: () => void;
}) {
  useCustomerView(preview.current);
  const [step, setStep] = useState<Step>({ kind: 'review' });
  const fresh = 'revisionNumber' in preview.draft;
  const dirty = useRef(false);
  const working = useRef(false);
  const leave = async () => {
    if (working.current) return;
    if (unavailable || step.kind === 'saved') return close();
    working.current = true;
    if (
      !dirty.current ||
      (await confirmDeletion(fresh ? { ...LEAVE_QUESTION, message: EXIT_CONFIRM } : LEAVE_QUESTION))
    )
      back();
    working.current = false;
  };
  return (
    <Modal presentationStyle="fullScreen" onRequestClose={() => void leave()}>
      <View accessibilityViewIsModal className="bg-background" style={styles.full}>
        <SafeAreaView style={styles.full}>
          {unavailable || step.kind === 'saved' ? (
            <ScrollView contentContainerStyle={styles.content}>
              <Heading size="section">{step.kind === 'saved' ? SAVED_HERE : REVIEW_CHANGED}</Heading>
              <Text>{RETURN_PHONE}</Text>
              <Button label={FINISHED} onPress={close} />
            </ScrollView>
          ) : step.kind === 'review' ? (
            <FormScroll keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
              <CustomerReport draft={preview.draft} />
              <Heading size="section">{DECISION}</Heading>
              <CustomerAnswerForm
                preview={preview}
                changed={() => {
                  dirty.current = true;
                }}
                proceed={(answer, draw) => {
                  dirty.current = true;
                  setStep({ kind: 'answer', answer, draw });
                }}
              />
              <Button variant="quiet" label={fresh ? CANCEL_REVIEW : LEAVE} onPress={() => void leave()} />
            </FormScroll>
          ) : (
            <SaveAnswer
              preview={preview}
              answer={step.answer}
              draw={step.draw}
              working={working}
              leave={() => void leave()}
              saved={() => setStep({ kind: 'saved' })}
            />
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function SaveAnswer({
  preview,
  answer,
  draw,
  working,
  leave,
  saved,
}: {
  preview: Review;
  answer: CustomerAnswer;
  draw: boolean;
  working: { current: boolean };
  leave: () => void;
  saved: () => void;
}) {
  const pad = useRef<PadHandle>(null);
  const [sheet, setSheet] = useState(0);
  const [ink, setInk] = useState(false);
  const [png, setPng] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const captured = useRef<ReturnType<Review['capture']>>(null);
  const ready = !draw || png !== null;
  const { name, role, relationship } = answer.signer;

  const run = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    const fail = (message: string) => {
      setFailure(message);
      AccessibilityInfo.announceForAccessibility(message);
    };
    try {
      if (!ready) {
        const drawing = await pad.current?.finish();
        const image = drawing && completeDrawing(drawing, 'remove');
        if (!image) return fail(DRAW_FAILED);
        setPng(image);
        setFailure(null);
        return;
      }
      captured.current ??= preview.capture(answer, png);
      if (!captured.current) return fail(REVIEW_CHANGED);
      if ((await captured.current.save()) !== 'on_device') return fail(SAVE_FAILED);
      saved();
      AccessibilityInfo.announceForAccessibility(SAVED_HERE);
    } catch {
      fail(ready ? SAVE_FAILED : DRAW_FAILED);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const clear = () => {
    if (working.current || captured.current) return;
    setInk(false);
    setPng(null);
    setFailure(null);
    setSheet((value) => value + 1);
  };

  return (
    <>
      {draw && <SignaturePad key={sheet} ref={pad} ink={ink} onInk={() => setInk(true)} />}
      <ScrollView contentContainerStyle={styles.content}>
        <Heading size="section">{draw ? (ready ? SIGNED : DRAW) : NO_INK}</Heading>
        <Text weight="medium">{decisionLine(answer.decision)}</Text>
        {answer.reason && <Text>{answer.reason}</Text>}
        <Text>{[name, role, relationship].filter(Boolean).join(' · ')}</Text>
        {failure && <Text tone="danger">{failure}</Text>}
        {failure !== REVIEW_CHANGED && (ready || ink) && (
          <Button
            label={ready ? (failure ? RETRY_SAVE : SAVE) : TAKE}
            busy={busy}
            onPress={() => void run()}
          />
        )}
        {ink && failure !== SAVE_FAILED && failure !== REVIEW_CHANGED && (
          <Button label={CLEAR} variant="outline" busy={busy} onPress={clear} />
        )}
        <Button
          label={'revisionNumber' in preview.draft ? CANCEL_REVIEW : BACK}
          variant="quiet"
          busy={busy}
          onPress={leave}
        />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({ full: { flex: 1 }, content: { padding: 16, gap: 16 } });
