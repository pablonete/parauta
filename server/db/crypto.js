import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const KEY_BYTES = 32
const IV_BYTES = 12

export const sha256Hex = (value) => createHash('sha256').update(value).digest('hex')

// PARAUTA_TOKEN_KEY: 32 random bytes, base64 encoded.
export function parseTokenKey(value) {
  const key = typeof value === 'string' ? Buffer.from(value, 'base64') : null
  if (!key || key.length !== KEY_BYTES) {
    throw new Error(`The token key must be ${KEY_BYTES} bytes, base64 encoded`)
  }
  return key
}

// AES-256-GCM. The stored form is base64(iv | tag | ciphertext). The
// additional data binds the ciphertext to its owner, so a row copied to
// another user fails to decrypt.
export function encrypt(key, plaintext, aad) {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(aad))
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}

export function decrypt(key, stored, aad) {
  const raw = Buffer.from(stored, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_BYTES))
  decipher.setAAD(Buffer.from(aad))
  decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + 16))
  return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + 16)), decipher.final()]).toString(
    'utf8',
  )
}
