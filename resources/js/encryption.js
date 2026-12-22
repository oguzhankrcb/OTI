import { JSEncrypt } from 'jsencrypt'
import { deflate, inflate } from 'pako'

/**
 * Convert an ArrayBuffer to a base64 string
 * @param {ArrayBuffer} buffer
 * @returns {string}
 */
function bufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

/**
 * Convert a base64 string to an ArrayBuffer
 * @param {string} base64
 * @returns {ArrayBuffer}
 */
function base64ToBuffer(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

/**
 * Safely parse JSON, returning null on failure
 * @param {string} value
 * @returns {any|null}
 */
function tryParseJson(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/**
 * Encryption utility using hybrid encryption:
 * - Payloads are encrypted with AES-256-GCM (WebCrypto), so message size is not
 *   limited by RSA (~245 bytes max with RSA-2048).
 * - The random AES key is wrapped with the RSA public key (JSEncrypt).
 * - The RSA private key never leaves the client and travels in the URL fragment.
 *
 * Payload format (v2): JSON string of { v: 2, k, iv, d }
 * - k:  base64 RSA-wrapped AES key
 * - iv: base64 12-byte AES-GCM IV
 * - d:  base64 AES-GCM ciphertext of the JSON content envelope
 *
 * Content envelope (before encryption): JSON string of
 * { t: 'text' | 'file', n: string | null, c: string }
 * - t: content type
 * - n: original file name (for files, already sanitized)
 * - c: the actual secret text
 *
 * Legacy payloads (raw RSA ciphertext of plain text) are still decryptable.
 */
export class Encryption {
  /**
   * Generate a new RSA key pair
   * @returns {Promise<{publicKey: string, privateKey: string}>} The generated RSA key pair
   */
  static generateKeys() {
    return new Promise((resolve) => {
      setTimeout(() => {
        const crypt = new JSEncrypt({ default_key_size: 2048 })
        crypt.getKey()

        const publicKey = crypt.getPublicKey()
        const privateKey = crypt.getPrivateKey()

        resolve({ publicKey, privateKey })
      }, 0)
    })
  }

  /**
   * Encrypt a content envelope with hybrid AES-256-GCM + RSA encryption
   * @param {{t: 'text'|'file', n: string|null, c: string}} content - The content envelope
   * @param {string} publicKey - The RSA public key
   * @returns {Promise<string>} The encrypted payload (v2 JSON format)
   */
  static async encrypt(content, publicKey) {
    const plaintext = JSON.stringify(content)

    // Random AES-256-GCM key + IV
    const aesKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
      'encrypt',
      'decrypt',
    ])
    const iv = crypto.getRandomValues(new Uint8Array(12))

    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      new TextEncoder().encode(plaintext)
    )

    // Wrap the AES key with the RSA public key
    const rawAesKey = await crypto.subtle.exportKey('raw', aesKey)
    const crypt = new JSEncrypt({ default_key_size: 2048 })
    crypt.setPublicKey(publicKey)
    const wrappedKey = crypt.encrypt(bufferToBase64(rawAesKey))

    if (!wrappedKey) {
      throw new Error('Failed to wrap the encryption key')
    }

    return JSON.stringify({
      v: 2,
      k: wrappedKey,
      iv: bufferToBase64(iv),
      d: bufferToBase64(ciphertext),
    })
  }

  /**
   * Compress a private key to reduce its size
   * @param {string} privateKey - The RSA private key to compress
   * @returns {string} Compressed private key in URL-safe base64 format
   */
  static compressPrivateKey(privateKey) {
    const encoder = new TextEncoder()
    const data = encoder.encode(privateKey)

    const compressed = deflate(data)

    let base64 = btoa(String.fromCharCode.apply(null, compressed))

    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }

  /**
   * Decompress a previously compressed private key
   * @param {string} compressedKey - The compressed private key
   * @returns {string} The original RSA private key
   */
  static decompressPrivateKey(compressedKey) {
    let base64 = compressedKey.replace(/-/g, '+').replace(/_/g, '/')

    while (base64.length % 4) {
      base64 += '='
    }

    try {
      const binaryStr = atob(base64)

      const bytes = new Uint8Array(binaryStr.length)
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i)
      }

      const decompressed = inflate(bytes)

      return new TextDecoder().decode(decompressed)
    } catch (e) {
      console.error('Error decompressing key:', e)
      return compressedKey
    }
  }

  /**
   * Decrypt an encrypted payload into a content envelope.
   * Handles both v2 hybrid payloads and legacy raw-RSA payloads.
   * @param {string} encryptedText - The encrypted payload
   * @param {string} privateKey - The RSA private key (can be compressed)
   * @returns {Promise<{t: 'text'|'file', n: string|null, c: string}|null>} The decrypted content envelope, or null on failure
   */
  static async decrypt(encryptedText, privateKey) {
    let formattedKey = privateKey
    if (!formattedKey.includes('BEGIN RSA PRIVATE KEY')) {
      formattedKey = this.decompressPrivateKey(formattedKey)
    }

    const payload = tryParseJson(encryptedText)

    // v2: hybrid AES-256-GCM + RSA
    if (payload && payload.v === 2) {
      const crypt = new JSEncrypt({ default_key_size: 2048 })
      crypt.setPrivateKey(formattedKey)
      const aesKeyBase64 = crypt.decrypt(payload.k)

      if (!aesKeyBase64) {
        return null
      }

      try {
        const aesKey = await crypto.subtle.importKey(
          'raw',
          base64ToBuffer(aesKeyBase64),
          { name: 'AES-GCM' },
          false,
          ['decrypt']
        )

        const plainBuffer = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: new Uint8Array(base64ToBuffer(payload.iv)) },
          aesKey,
          base64ToBuffer(payload.d)
        )

        const plaintext = new TextDecoder().decode(plainBuffer)
        const content = tryParseJson(plaintext)

        if (content && typeof content.c === 'string') {
          return content
        }
        return { t: 'text', n: null, c: plaintext }
      } catch (e) {
        console.error('Hybrid decryption failed:', e)
        return null
      }
    }

    // Legacy: raw RSA ciphertext of plain text
    const crypt = new JSEncrypt({ default_key_size: 2048 })
    crypt.setPrivateKey(formattedKey)
    const decrypted = crypt.decrypt(encryptedText)

    if (decrypted === null || decrypted === false) {
      return null
    }
    return { t: 'text', n: null, c: decrypted }
  }
}
