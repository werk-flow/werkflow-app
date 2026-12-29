/**
 * The office's job page is a download of its own (`job-detail-content-loader.tsx`). The office's
 * list page starts it on the first pointer movement or focus over its jobs, and the job page
 * before its reads, so the code travels beside the data.
 */
export function downloadJobDetailContent() {
  // eslint-disable-next-line no-restricted-syntax -- an early download that fails costs nothing yet: the page downloads again when it renders and reports the failure there
  void import('./job-detail-content').catch(() => undefined);
}
