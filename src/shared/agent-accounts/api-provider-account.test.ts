import { describe, expect, it } from 'vitest'
import {
  normalizeApiProviderBaseUrl,
  parseApiProviderKey,
  sameApiProviderOrigin
} from './api-provider-account'

describe('the address an API provider key is sent to', () => {
  it.each([
    ['claude', ' https://API.example.com/ ', 'https://api.example.com'],
    ['claude', 'https://api.example.com/v1/', 'https://api.example.com'],
    [
      'claude',
      'https://api.example.com/anthropic/v1/messages',
      'https://api.example.com/anthropic'
    ],
    ['codex', 'https://api.example.com/v1//', 'https://api.example.com/v1'],
    ['codex', 'https://api.example.com/v1/responses', 'https://api.example.com/v1'],
    ['codex', 'http://127.0.0.1:8080/v1', 'http://127.0.0.1:8080/v1'],
    ['claude', 'http://[::1]:8080', 'http://[::1]:8080'],
    ['claude', 'http://localhost:8080', 'http://localhost:8080']
  ] as const)('%s takes %s as %s', (agent, value, expected) => {
    expect(normalizeApiProviderBaseUrl(agent, value)).toBe(expected)
  })

  it.each([
    ['http://api.example.com', 'base-url-insecure'],
    ['http://127.0.0.1.example.com', 'base-url-insecure'],
    ['http://localhost.example.com', 'base-url-insecure'],
    ['https://user:pass@api.example.com', 'base-url-not-plain'],
    ['https://api.example.com?', 'base-url-not-plain'],
    ['https://api.example.com/#x', 'base-url-not-plain'],
    ['ftp://api.example.com', 'base-url-invalid'],
    ['api.example.com', 'base-url-invalid']
  ])('refuses %s', (value, code) => {
    expect(() => normalizeApiProviderBaseUrl('codex', value)).toThrow(
      expect.objectContaining({ code })
    )
  })

  it('treats another scheme, host or port as another origin', () => {
    expect(sameApiProviderOrigin('https://a.example/v1', 'https://a.example/v2')).toBe(true)
    for (const other of ['http://a.example', 'https://b.example', 'https://a.example:8443']) {
      expect(sameApiProviderOrigin('https://a.example', other)).toBe(false)
    }
  })

  it('refuses a key that could end a header or a command early', () => {
    expect(parseApiProviderKey(' sk-fake_1.a+/= ')).toBe('sk-fake_1.a+/=')
    for (const key of ['', 'a b', 'a\nb', 'a\u0000b', 'ключ', 'a'.repeat(1537)]) {
      expect(() => parseApiProviderKey(key)).toThrow(
        expect.objectContaining({ code: 'invalid-key' })
      )
    }
  })
})
