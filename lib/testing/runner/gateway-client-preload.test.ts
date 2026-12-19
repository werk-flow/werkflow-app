import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const PRELOAD = resolve(import.meta.dir, 'gateway-client-preload.mjs');

/** Runs `script` in Node with the preload and returns the user agents a local server received. */
async function userAgentsOf(
  script: string,
  env: Record<string, string>,
): Promise<{ agents: string[]; code: number | null; output: string }> {
  const agents: string[] = [];
  const server = createServer((request, response) => {
    agents.push(request.headers['user-agent'] ?? '');
    response.end('ok');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The local server has no port.');
  try {
    const child = spawn(
      'node',
      ['--import', PRELOAD, '-e', script.replaceAll('PORT', String(address.port))],
      {
        env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test', ...env },
      },
    );
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    const code = await new Promise<number | null>((done) => child.on('close', done));
    return { agents, code, output };
  } finally {
    server.close();
  }
}

test('every fetch of the server appends the token to the user agent it would send', async () => {
  const run = await userAgentsOf(
    `await fetch('http://127.0.0.1:PORT/a');
     await fetch(new Request('http://127.0.0.1:PORT/b', { headers: { 'user-agent': 'supabase-js' } }));
     await fetch('http://127.0.0.1:PORT/c', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });`,
    { WERKFLOW_GATEWAY_CLIENT_TOKEN: 'werkflow-lab-server-29884' },
  );
  expect(run.code, run.output).toBe(0);
  expect(run.agents).toEqual([
    'node werkflow-lab-server-29884',
    'supabase-js werkflow-lab-server-29884',
    'node werkflow-lab-server-29884',
  ]);
});

test('a server started without the token refuses to run instead of counting nothing', async () => {
  const run = await userAgentsOf(`await fetch('http://127.0.0.1:PORT/a');`, {});
  expect(run.code, run.output).not.toBe(0);
  expect(run.output).toContain('needs WERKFLOW_GATEWAY_CLIENT_TOKEN');
  expect(run.agents).toEqual([]);
});
