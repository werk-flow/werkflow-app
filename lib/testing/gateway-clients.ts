// The local Supabase gateway (Kong) serves every checkout on the machine and logs each request
// with only its method, path, referer and user agent; every host process shows the same address.
// A checkout's test server and its lab browser append a token to their user agents, so a lab step
// counts the requests of its own checkout and none of another's (tests/audit/support/lab-recorder.ts).

export type GatewayClient = 'browser' | 'server';

/**
 * The user-agent token of one client of the checkout that serves `appOrigin`. Letters, digits and
 * dashes only: the AWS SDK keeps an app id of those unchanged in its user agent (`app/<token>`).
 */
export function gatewayClientToken(appOrigin: string, client: GatewayClient): string {
  const { port } = new URL(appOrigin);
  if (!port) throw new Error(`The app origin ${appOrigin} names no port; the gateway token needs one.`);
  return `werkflow-lab-${client}-${port}`;
}

type AccessLine = { request: string; userAgent: string };

/**
 * The method and path of an access-log line, and its user agent. Query strings carry ids and
 * filter values and are dropped. A line of another kind, such as nginx's warning that it buffered
 * a request body (which quotes the request again), is no request.
 */
function accessLine(line: string): AccessLine | null {
  const match = line.match(/"([A-Z]+) ([^ ?"]+)[^"]*" \d{3} \S+ "[^"]*" "([^"]*)"/);
  if (!match?.[1] || !match[2] || match[3] === undefined) return null;
  return { request: `${match[1]} ${match[2]}`, userAgent: match[3] };
}

function carriesToken(userAgent: string, token: string): boolean {
  return userAgent.split(/[\s/]+/).includes(token);
}

export type GatewayWindow = {
  /** The requests of this checkout's browser and server, as method and path. */
  own: string[];
  /** Requests of every other client: another checkout, a script, the edge runtime. */
  foreign: number;
};

/** Splits the access lines of a step's window into this checkout's requests and all others. */
export function ownGatewayRequests(lines: readonly string[], appOrigin: string): GatewayWindow {
  const tokens = [gatewayClientToken(appOrigin, 'browser'), gatewayClientToken(appOrigin, 'server')];
  const window: GatewayWindow = { own: [], foreign: 0 };
  for (const line of lines) {
    if (line.includes('lab_marker=')) continue;
    const access = accessLine(line);
    if (!access) continue;
    if (tokens.some((token) => carriesToken(access.userAgent, token))) window.own.push(access.request);
    else window.foreign += 1;
  }
  return window;
}

/**
 * Whether one client's token reached the gateway in these lines: a lost token would count that
 * client's requests as another checkout's, and a step would measure fewer than it made.
 */
export function clientReachedGateway(
  lines: readonly string[],
  appOrigin: string,
  client: GatewayClient,
): boolean {
  const token = gatewayClientToken(appOrigin, client);
  return lines.some((line) => {
    const access = accessLine(line);
    return access !== null && carriesToken(access.userAgent, token);
  });
}
