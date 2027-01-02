const oneDecimal = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Human-readable file size for document lists and dialogs, with the German decimal comma. */
export function formatFileSize(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${oneDecimal.format(sizeBytes / 1024)} KB`;
  return `${oneDecimal.format(sizeBytes / 1024 / 1024)} MB`;
}

export function formatLinkCount(count: number): string {
  return count === 1 ? '1 Verknüpfung' : `${count} Verknüpfungen`;
}

export function attachFailureMessage(linkedCount: number, failedCount: number): string {
  if (linkedCount === 0) {
    return failedCount === 1
      ? 'Das Dokument konnte nicht verknüpft werden.'
      : 'Die Dokumente konnten nicht verknüpft werden.';
  }
  const linked = linkedCount === 1 ? '1 Dokument' : `${linkedCount} Dokumente`;
  return `${linked} verknüpft, ${failedCount} fehlgeschlagen.`;
}

export function uploadFailureMessage(count: number): string {
  return count === 1
    ? '1 Datei konnte nicht hochgeladen werden.'
    : `${count} Dateien konnten nicht hochgeladen werden.`;
}

export function oversizedMessage(count: number): string {
  return count === 1
    ? '1 Datei ist größer als 50 MB und wird nicht hochgeladen.'
    : `${count} Dateien sind größer als 50 MB und werden nicht hochgeladen.`;
}
