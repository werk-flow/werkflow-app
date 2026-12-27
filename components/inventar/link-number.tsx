/** A work or order number moves to the next line before it breaks inside the link. */
export function LinkNumber({ children }: { children: string }) {
  return <span className="inline-block max-w-full underline">{children}</span>;
}
