import type { ComponentProps } from 'react';
import type Link from 'next/link';

declare global {
  interface Window {
    /** The page the last pressed link opened, unless its `onNavigate` stopped that. */
    uiContractOpenedPage?: string | undefined;
  }
}

/** Parkplatz links are outside this drag contract; preserve anchor semantics without the Next router runtime. */
export default function ParkingLink({
  onNavigate,
  ...props
}: ComponentProps<'a'> & {
  /** `next/link` calls it when the click opens the page here. The fixture then stays where it is. */
  onNavigate?: ComponentProps<typeof Link>['onNavigate'];
}): React.JSX.Element {
  if (!onNavigate) return <a {...props} />;
  return (
    <a
      {...props}
      onClick={(event) => {
        // `next/link` leaves a click that opens a new tab to the browser.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        let stopped = false;
        onNavigate({
          preventDefault: () => {
            stopped = true;
          },
        });
        if (!stopped) window.uiContractOpenedPage = props.href;
      }}
    />
  );
}
