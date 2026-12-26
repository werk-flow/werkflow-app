/** A step's text as a field: it looks like the text itself until it holds the keyboard. */
export const INSTRUCTION_TEXTAREA_CLASS =
  'field-sizing-fixed -my-1 min-h-0 min-w-0 w-full max-w-full resize-none overflow-hidden border-transparent bg-transparent px-0 py-1 whitespace-pre-wrap break-words';

/** Fits a textarea to its content, so an instruction row grows with its text. */
export function resizeTextareaElement(textarea: HTMLTextAreaElement | null): void {
  if (!textarea) return;
  textarea.style.height = '0px';
  textarea.style.height = `${textarea.scrollHeight}px`;
}
