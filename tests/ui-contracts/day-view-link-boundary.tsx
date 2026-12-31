import type { ComponentProps } from 'react';
import type Link from 'next/link';

/** Parkplatz links are outside this drag contract; preserve anchor semantics without the Next router runtime. */
export default function ParkingLink({
  onNavigate,
  ...props
}: ComponentProps<'a'> & Pick<ComponentProps<typeof Link>, 'onNavigate'>): React.JSX.Element {
  if (!onNavigate) return <a {...props} />;
  return (
    <a
      {...props}
      onClick={(event) => {
        props.onClick?.(event);
        // `next/link` leaves a click that opens a new tab to the browser.
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        // Only a stopped link stays here. Any other opens its page, as in the app.
        onNavigate({ preventDefault: () => event.preventDefault() });
      }}
    />
  );
}
