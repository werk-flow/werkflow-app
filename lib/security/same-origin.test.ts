import { describe, expect, test } from 'bun:test';
import { verifySameOriginFormPost, verifySameOriginJsonRequest } from './same-origin';

const url = 'https://app.werk-flow.app/auth/callback';

function request(headers: Record<string, string>) {
  return { headers: new Headers(headers), url };
}

describe('verifySameOriginJsonRequest', () => {
  test('accepts a same-origin JSON request from a modern browser', () => {
    expect(
      verifySameOriginJsonRequest(
        request({
          'content-type': 'application/json',
          'sec-fetch-site': 'same-origin',
          origin: 'https://app.werk-flow.app',
        }),
      ),
    ).toEqual({ allowed: true });
  });

  test('accepts a JSON request without fetch metadata when the Origin matches', () => {
    expect(
      verifySameOriginJsonRequest(
        request({
          'content-type': 'application/json; charset=utf-8',
          origin: 'https://app.werk-flow.app',
        }),
      ),
    ).toEqual({ allowed: true });
  });

  test('rejects a cross-site request even when it claims JSON', () => {
    expect(
      verifySameOriginJsonRequest(
        request({
          'content-type': 'application/json',
          'sec-fetch-site': 'cross-site',
          origin: 'https://evil.example',
        }),
      ),
    ).toEqual({ allowed: false, reason: 'cross_site' });
  });

  test('rejects a foreign Origin without fetch metadata', () => {
    expect(
      verifySameOriginJsonRequest(
        request({ 'content-type': 'application/json', origin: 'https://evil.example' }),
      ),
    ).toEqual({ allowed: false, reason: 'origin_mismatch' });
  });

  test('rejects the text/plain form encoding used to smuggle JSON bodies', () => {
    expect(
      verifySameOriginJsonRequest(
        request({ 'content-type': 'text/plain', origin: 'https://app.werk-flow.app' }),
      ),
    ).toEqual({ allowed: false, reason: 'unsupported_content_type' });
  });
});

describe('verifySameOriginFormPost', () => {
  const formPost = (headers: Record<string, string>) => ({
    headers: new Headers(headers),
    url: 'https://app.werk-flow.app/api/ids/shop',
  });
  const sameOrigin = { 'sec-fetch-site': 'same-origin', origin: 'https://app.werk-flow.app' };

  test('accepts a same-origin form post, urlencoded or multipart', () => {
    for (const type of ['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      expect(verifySameOriginFormPost(formPost({ ...sameOrigin, 'content-type': type }))).toEqual({
        allowed: true,
      });
    }
  });

  test('refuses a post without fetch metadata, unlike the JSON variant', () => {
    expect(
      verifySameOriginFormPost(
        formPost({ 'content-type': 'multipart/form-data', origin: 'https://app.werk-flow.app' }),
      ),
    ).toEqual({ allowed: false, reason: 'cross_site' });
  });

  test('refuses a same-site or cross-site post, and one without or with a foreign Origin', () => {
    const multipart = { 'content-type': 'multipart/form-data' };
    expect(
      verifySameOriginFormPost(formPost({ ...multipart, ...sameOrigin, 'sec-fetch-site': 'same-site' })),
    ).toEqual({ allowed: false, reason: 'cross_site' });
    expect(verifySameOriginFormPost(formPost({ ...multipart, 'sec-fetch-site': 'same-origin' }))).toEqual({
      allowed: false,
      reason: 'origin_mismatch',
    });
    expect(
      verifySameOriginFormPost(formPost({ ...multipart, ...sameOrigin, origin: 'https://evil.example' })),
    ).toEqual({ allowed: false, reason: 'origin_mismatch' });
  });

  test('refuses JSON and text bodies', () => {
    for (const type of ['application/json', 'text/plain', '']) {
      expect(verifySameOriginFormPost(formPost({ ...sameOrigin, 'content-type': type }))).toEqual({
        allowed: false,
        reason: 'unsupported_content_type',
      });
    }
  });
});
