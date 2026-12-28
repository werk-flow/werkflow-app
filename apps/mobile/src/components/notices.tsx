import { useIsFocused } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';
import { newNotice } from '@/components/notice-news';
import { SessionBanner, useSessionNotice } from '@/components/session-banner';
import { StoppedWorkBanner, useStoppedWork } from '@/components/stopped-work-banner';
import { useLargeText } from '@/components/ui/use-large-text';

/** What every screen says about the connection and about work that stopped, under the header, where it stays in sight. */
export function HeaderNotices() {
  if (useLargeText()) return null;
  return (
    <>
      <SessionBanner />
      <StoppedWorkBanner />
    </>
  );
}

/** Reads a notice out that comes while the person is further down the page. */
function useReadOut(message: string | null): void {
  const isOpen = useIsFocused();
  const before = useRef(message);
  useEffect(() => {
    const news = newNotice(before.current, message, isOpen);
    before.current = message;
    if (news !== null) AccessibilityInfo.announceForAccessibility(news);
  }, [message, isOpen]);
}

function OnPage() {
  useReadOut(useSessionNotice()?.message ?? null);
  useReadOut(useStoppedWork()?.message ?? null);
  return (
    <>
      <SessionBanner />
      <StoppedWorkBanner />
    </>
  );
}

/** The same at the head of the page, and scrolling with it: in a large text two notices leave the page no room. */
export function PageNotices() {
  return useLargeText() ? <OnPage /> : null;
}
