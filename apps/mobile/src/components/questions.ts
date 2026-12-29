import { Alert, type AlertButton, Platform } from 'react-native';
import { customerHasPhone, forWorker } from '@/components/worker-feedback';
import { leavingButtons } from '@/components/dialog-order';
import {
  CANCEL,
  DELETE_FOR_GOOD,
  LEAVE_ANYWAY,
  leavingWords,
  runningWords,
  unsavedWords,
  type LeavingWay,
  type LeavingWords,
} from '@/messages';
import { END } from '@/heute-messages';
import type { LeavingQuestions } from '@/outbox/leaving';

// The phone's own dialogs: they are read out, follow its text size and theme, and the back button closes them.

/** The questions before a person signs out, hands the phone over or changes the organization. */
export function questionsBefore(way: LeavingWay): LeavingQuestions {
  const choose = <Step extends string>({ title, message, propose }: LeavingWords, step: Step) =>
    new Promise<Step | 'leave' | 'stay'>((resolve) => {
      if (customerHasPhone()) return resolve('stay');
      Alert.alert(
        title,
        message,
        leavingButtons<AlertButton>(Platform.OS, {
          cancel: { text: CANCEL, style: 'cancel', onPress: () => resolve('stay') },
          propose: propose ? { text: propose, isPreferred: true, onPress: () => resolve(step) } : null,
          leave: { text: LEAVE_ANYWAY[way], style: 'destructive', onPress: () => resolve('leave') },
        }),
        { cancelable: true, onDismiss: () => resolve('stay') },
      );
    });
  return {
    askRunning: (question) => choose(runningWords(question), 'end'),
    askUnsaved: (question) => choose(unsavedWords(way, question), 'save'),
    ask: (question, multiple) => choose(leavingWords(way, question, multiple), 'send'),
  };
}

type Said = { title: string; message: string };

/** A question with one way on, `yes`, and one back. */
const confirm = ({ title, message }: Said, yes: Pick<AlertButton, 'text' | 'style'>): Promise<boolean> =>
  new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: CANCEL, style: 'cancel', onPress: () => resolve(false) },
        { ...yes, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
/** Whether the person really wants to delete for good what `question` names. */
export const confirmDeletion = (question: Said): Promise<boolean> =>
  confirm(question, { text: DELETE_FOR_GOOD, style: 'destructive' });
/** Whether the person really wants to end their running time. */
export const confirmEnd = (question: Said): Promise<boolean> => confirm(question, { text: END });

/** Says that a tap led to nothing, and why. */
export const tell = ({ title, message }: Said): void => forWorker(() => Alert.alert(title, message));
