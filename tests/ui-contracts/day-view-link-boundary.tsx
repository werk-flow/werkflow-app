import type { ComponentProps } from 'react';

/** Parkplatz links are outside this drag contract; preserve anchor semantics without the Next router runtime. */
export default function ParkingLink({
  onNavigate,
  ...props
}: ComponentProps<'a'> & {
  /** `next/link` calls it when the click opens the page here. The fixture then stays where it is. */
  onNavigate?: () => void;
}): React.JSX.Element {
  if (!onNavigate) return <a {...props} />;
  return (
    <a
      {...props}
      onClick={(event) => {
        event.preventDefault();
        onNavigate();
      }}
    />
  );
}
