import { Alert, type AlertButton, Platform } from 'react-native';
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
import type { LeavingQuestions } from '@/outbox/leaving';

// The phone's own dialogs: they are read out, follow its text size and theme, and the back button closes them.

/** The questions before a person signs out, hands the phone over or changes the organization. */
export function questionsBefore(way: LeavingWay): LeavingQuestions {
  const choose = <Step extends string>({ title, message, propose }: LeavingWords, step: Step) =>
    new Promise<Step | 'leave' | 'stay'>((resolve) => {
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

/** Whether the person really wants to delete for good what `question` names. */
export const confirmDeletion = ({ title, message }: { title: string; message: string }): Promise<boolean> =>
  new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: CANCEL, style: 'cancel', onPress: () => resolve(false) },
        { text: DELETE_FOR_GOOD, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
