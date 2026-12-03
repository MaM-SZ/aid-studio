import { createHash, webcrypto } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { digestSha256Hex } from './sha256'

afterEach(() => vi.unstubAllGlobals())

it.each([
  new Uint8Array(),
  new TextEncoder().encode('预演\r\n🌿'),
  Uint8Array.of(1, 0, 128, 255, 2).subarray(1, 4),
])('checksums the same bytes with and without SubtleCrypto', async (bytes) => {
  const expected = createHash('sha256').update(bytes).digest('hex')

  vi.stubGlobal('crypto', webcrypto)
  expect(await digestSha256Hex(bytes)).toBe(expected)

  vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) })
  expect(await digestSha256Hex(bytes)).toBe(expected)
  expect(await digestSha256Hex(bytes.slice().buffer)).toBe(expected)
})
