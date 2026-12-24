import { z } from '@werkflow/contracts/zod';
import { useRef, useState } from 'react';
import type { TextFieldHandle } from '@/components/ui/text-field';
import { EMAIL_INVALID, PASSWORD_MISSING, SIGN_IN_FAILURES } from '@/messages';
import type { SignInFailure } from '@/session/session';

const signInSchema = z.object({
  email: z.string().trim().email(EMAIL_INVALID),
  password: z.string().min(1, PASSWORD_MISSING),
});

/** The form's state: what is typed, its problems from the first try on, and the sign-in that runs. */
export function useSignInForm({
  signIn,
  announce,
}: {
  signIn: (email: string, password: string) => Promise<SignInFailure | null>;
  announce: (message: string) => void;
}) {
  const [values, setValues] = useState({ email: '', password: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const email = useRef<TextFieldHandle>(null);
  const password = useRef<TextFieldHandle>(null);

  /**
   * The text as the fields last sent it. The keyboard's button can come before the last letters are
   * drawn, so `submit` reads here: `values` would still lack them, and the form would refuse or send
   * half a password.
   */
  const newest = useRef(values);

  /** `busy` is the drawn value, and „Go“ and a tap can both come before the next drawing. */
  const running = useRef(false);

  const problems = signInSchema.safeParse(values).error;
  const problemOf = (field: keyof typeof values): string | undefined =>
    tried ? problems?.issues.find((issue) => issue.path[0] === field)?.message : undefined;

  async function submit(): Promise<void> {
    if (running.current) return;
    setTried(true);
    setFailure(null);
    const checked = signInSchema.safeParse(newest.current);
    if (!checked.success) {
      const first = checked.error.issues[0]?.path[0] === 'email' ? email : password;
      first.current?.focus();
      return;
    }
    running.current = true;
    setBusy(true);
    const failed = await signIn(checked.data.email, checked.data.password);
    running.current = false;
    setBusy(false);
    if (!failed) {
      // Still here means: signed in, and the server refused the person. `reason` says so.
      setTried(false);
      return;
    }
    setFailure(SIGN_IN_FAILURES[failed]);
    announce(SIGN_IN_FAILURES[failed]);
  }
  const bind = (field: keyof typeof values) => ({
    kind: field,
    onChange: (value: string) => {
      newest.current = { ...newest.current, [field]: value };
      setValues(newest.current);
    },
    error: problemOf(field),
  });
  return { email, password, bind, busy, tried, failure, submit };
}
