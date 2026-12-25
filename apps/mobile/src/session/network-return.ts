/** What the phone reports of its network. `isInternetReachable` is the stricter answer, where the phone has one. */
type Report = { isConnected?: boolean; isInternetReachable?: boolean };

/**
 * Calls `returned` when the phone reports a network after it had none. The first report counts too: an
 * Android phone that started without a network reports nothing until it has one.
 */
export function onNetworkReturn(returned: () => void): (report: Report) => void {
  let had = false;
  return ({ isConnected, isInternetReachable }) => {
    const has = isInternetReachable ?? isConnected ?? false;
    if (has && !had) returned();
    had = has;
  };
}
