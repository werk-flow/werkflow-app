/**
 * The office's job page is a download of its own (`job-detail-content-loader.tsx`). The office's
 * job list starts it with the row's prefetch and the page before its reads, so the code travels
 * beside the data.
 */
export function downloadJobDetailContent() {
  // eslint-disable-next-line no-restricted-syntax -- an early download that fails costs nothing yet: the page downloads again when it renders and reports the failure there
  void import('./job-detail-content').catch(() => undefined);
}
