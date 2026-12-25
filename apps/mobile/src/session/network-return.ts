/** What the phone reports of its network. `isInternetReachable` is the stricter answer, where the phone has one. */
type Report = { isConnected?: boolean; isInternetReachable?: boolean };

/** Calls `returned` when the phone reports a network after it had none. A start is a trigger of its own. */
export function onNetworkReturn(returned: () => void): (report: Report) => void {
  let had = true;
  return ({ isConnected, isInternetReachable }) => {
    const has = isInternetReachable ?? isConnected ?? false;
    if (has && !had) returned();
    had = has;
  };
}
