import type { PhotoExample as Example } from '@/lib/photo-cases/customer-motifs';

/** The viewfinder around every example. */
const CORNERS = 'M8 24V8h16M136 8h16v16M152 96v16h-16M24 112H8V96';

const DRAWINGS: Readonly<Record<Example, string>> = {
  // A device on the wall with its pipes, whole and with room around it.
  weit: 'M58 26h44v50H58zM66 34h28v12H66zM74 62h12M66 76v22M80 76v22M94 76v22M36 98h88',
  // A pipe joint with a drop below it, close up.
  nah: 'M20 44h42v24H20M140 44H98v24h42M62 38h36v36H62zM80 82c-5 7-7 10-7 13a7 7 0 0 0 14 0c0-3-2-6-7-13z',
  // A plate with its lines of print and its bars.
  schild:
    'M30 32h100v56H30zM40 44h42M40 54h58M40 64h34M92 74v-14M97 74v-14M103 74v-14M107 74v-14M113 74v-14M119 74v-14M40 74h26',
  // A display with a sign on it and two buttons below.
  anzeige:
    'M34 30h92v36H34zM56 40v16M56 40h10M56 48h8M78 40h10v16H78zM100 40h10v8h-10v8h10M66 82h.01M94 82h.01',
};

/** A drawn example of the photo asked for. The instruction beside it says the same in words. */
export function PhotoExample({ example }: { example: Example }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 120"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-full text-muted-foreground"
    >
      <path d={CORNERS} strokeWidth="1.5" />
      <path d={DRAWINGS[example]} />
    </svg>
  );
}
