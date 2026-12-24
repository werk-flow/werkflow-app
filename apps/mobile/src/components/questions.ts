import { Alert, Platform, type AlertButton } from 'react-native';
import { dialogOrder } from '@/components/dialog-order';
import {
  CANCEL,
  DELETE_FOR_GOOD,
  LEAVE_ANYWAY,
  leavingWords,
  runningWords,
  type LeavingWay,
} from '@/messages';
import type { LeavingChoice, LeavingQuestion, RunningChoice, RunningQuestion } from '@/outbox/leaving';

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
        dialogOrder<AlertButton>(Platform.OS, {
          cancel: { text: CANCEL, style: 'cancel', onPress: () => resolve('stay') },
          proposed: send ? { text: send, isPreferred: true, onPress: () => resolve('send') } : null,
          leave: { text: LEAVE_ANYWAY[way], style: 'destructive', onPress: () => resolve('leave') },
        }),
        { cancelable: true, onDismiss: () => resolve('stay') },
      );
    });

/** What a person decides about their running clock before their session on this phone ends. */
export const askAboutRunningClock =
  (way: LeavingWay) =>
  (question: RunningQuestion): Promise<RunningChoice> =>
    new Promise((resolve) => {
      const { title, message, end } = runningWords(question);
      Alert.alert(
        title,
        message,
        dialogOrder<AlertButton>(Platform.OS, {
          cancel: { text: CANCEL, style: 'cancel', onPress: () => resolve('stay') },
          proposed: end ? { text: end, isPreferred: true, onPress: () => resolve('end') } : null,
          leave: { text: LEAVE_ANYWAY[way], style: 'destructive', onPress: () => resolve('leave') },
        }),
        { cancelable: true, onDismiss: () => resolve('stay') },
      );
    });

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
