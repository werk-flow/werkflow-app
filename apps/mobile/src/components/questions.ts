import { Alert, type AlertButton, Platform } from 'react-native';
import { leavingButtons } from '@/components/dialog-order';
import {
  CANCEL,
  DELETE_FOR_GOOD,
  LEAVE_ANYWAY,
  leavingWords,
  NEW_STORE_QUESTION,
  type LeavingWay,
} from '@/messages';
import type { LeavingChoice, LeavingQuestion } from '@/outbox/leaving';

// The phone's own dialogs: they are read out, follow its text size and theme, and the back button closes them.

/** What a person decides about unsent time before they sign out, hand the phone over or change the organization. */
export const askBeforeLeaving =
  (way: LeavingWay) =>
  (question: LeavingQuestion): Promise<LeavingChoice> =>
    new Promise((resolve) => {
      const { title, message, send } = leavingWords(way, question);
      Alert.alert(
        title,
        message,
        leavingButtons<AlertButton>(Platform.OS, {
          cancel: { text: CANCEL, style: 'cancel', onPress: () => resolve('stay') },
          send: send ? { text: send, isPreferred: true, onPress: () => resolve('send') } : null,
          leave: { text: LEAVE_ANYWAY[way], style: 'destructive', onPress: () => resolve('leave') },
        }),
        { cancelable: true, onDismiss: () => resolve('stay') },
      );
    });

/** Whether the person really wants to lose what the phone holds and cannot read. */
export const confirmNewStore = (): Promise<boolean> =>
  new Promise((resolve) => {
    Alert.alert(
      NEW_STORE_QUESTION.title,
      NEW_STORE_QUESTION.message,
      [
        { text: CANCEL, style: 'cancel', onPress: () => resolve(false) },
        { text: DELETE_FOR_GOOD, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
