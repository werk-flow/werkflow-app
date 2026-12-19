// Loaded with `node --import` into the local test server (scripts/test-server.ts). Every fetch the
// server makes appends this checkout's gateway token to its user agent, so a lab step counts the
// gateway requests of its own checkout only (lib/testing/gateway-clients.ts). The AWS SDK of the
// document storage takes the same token from AWS_SDK_UA_APP_ID.

const token = process.env.WERKFLOW_GATEWAY_CLIENT_TOKEN;
if (!token) throw new Error('The gateway client preload needs WERKFLOW_GATEWAY_CLIENT_TOKEN.');

const send = globalThis.fetch;
globalThis.fetch = function fetchWithGatewayToken(input, init) {
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
  headers.set('user-agent', `${headers.get('user-agent') ?? 'node'} ${token}`);
  return send(input, { ...init, headers });
};
