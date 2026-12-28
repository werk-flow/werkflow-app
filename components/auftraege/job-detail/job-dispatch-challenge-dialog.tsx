'use client';

import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';

type JobDispatchChallengeDialogProps = {
  isOpen: boolean;
  challengeReason: string;
  setChallengeReason: (reason: string) => void;
  challengeError: string | null;
  /** The visit was withdrawn or changed: the text stays readable, nothing can be sent. */
  closed: boolean;
  isChallenging: boolean;
  handleChallenge: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  cancelChallenge: () => void;
};

export function JobDispatchChallengeDialog({
  isOpen,
  challengeReason,
  setChallengeReason,
  challengeError,
  closed,
  isChallenging,
  handleChallenge,
  cancelChallenge,
}: JobDispatchChallengeDialogProps) {
  return (
    <Dialog
      open={isOpen}
      pending={isChallenging}
      onOpenChange={(open) => {
        if (!open) {
          cancelChallenge();
        }
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Rückfrage zum Einsatz</DialogTitle>
          <DialogDescription>
            Deine Rückfrage geht an das Büro. Der Einsatz bleibt bestehen, bis das Büro entscheidet.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleChallenge} noValidate className="space-y-4">
          <Field
            label="Begründung"
            htmlFor="dispatch-challenge-reason"
            required
            description="Mindestens 8 Zeichen."
            error={challengeError}
          >
            <Textarea
              value={challengeReason}
              onChange={(event) => setChallengeReason(event.target.value)}
              placeholder="z. B. Terminüberschneidung mit anderem Einsatz"
              maxLength={500}
            />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                cancelChallenge();
              }}
              disabled={isChallenging}
            >
              {closed ? 'Schließen' : 'Abbrechen'}
            </Button>
            {!closed && (
              <Button pending={isChallenging} type="submit" disabled={isChallenging}>
                Rückfrage senden
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
