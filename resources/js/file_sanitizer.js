/**
 * Client-side sanitizer for user-supplied .txt files.
 *
 * The file is read, validated and encrypted entirely in the browser — the
 * server only ever receives ciphertext, so there is no server-side upload
 * attack surface. This sanitizer protects the *recipient's* browser and
 * guarantees the payload is genuine plain text:
 *
 *   1. Extension allowlist (.txt only)
 *   2. MIME type check (text/plain; empty tolerated on odd platforms)
 *   3. Size limits (non-empty, max 100 KB)
 *   4. Binary rejection (no NUL bytes, no UTF-16/UTF-32 BOMs)
 *   5. Strict UTF-8 decoding (fatal mode rejects invalid byte sequences)
 *   6. Control character rejection (only \t \n \r allowed below 0x20)
 *   7. File name sanitization (basename, char allowlist, forced .txt suffix)
 */
export class FileSanitizer {
  static MAX_SIZE_BYTES = 100 * 1024 // 100 KB
  static ALLOWED_EXTENSION = '.txt'
  static ALLOWED_MIME_TYPES = ['text/plain', '']
  static MAX_FILE_NAME_LENGTH = 100
  static FALLBACK_FILE_NAME = 'secret.txt'

  /**
   * Validate a File object and read its text content.
   * @param {File} file - The file selected by the user
   * @returns {Promise<{name: string, content: string}>} Sanitized file name and text content
   * @throws {Error} With a user-friendly message when validation fails
   */
  static async validateAndRead(file) {
    if (!file) {
      throw new Error('No file selected.')
    }

    // 1. Extension allowlist
    const lowerName = (file.name || '').toLowerCase()
    if (!lowerName.endsWith(this.ALLOWED_EXTENSION)) {
      throw new Error('Only .txt files are allowed.')
    }

    // 2. MIME type check
    if (!this.ALLOWED_MIME_TYPES.includes(file.type)) {
      throw new Error(`Invalid file type "${file.type}". Only plain text files are allowed.`)
    }

    // 3. Size limits
    if (file.size === 0) {
      throw new Error('The file is empty.')
    }
    if (file.size > this.MAX_SIZE_BYTES) {
      throw new Error(
        `The file is too large. Maximum allowed size is ${this.MAX_SIZE_BYTES / 1024} KB.`
      )
    }

    const buffer = await file.arrayBuffer()
    const bytes = new Uint8Array(buffer)

    // 4. Binary rejection: NUL bytes and Unicode BOMs that indicate UTF-16/32
    if (bytes.includes(0x00)) {
      throw new Error('The file contains binary data and cannot be shared as text.')
    }
    if (this.hasNonUtf8Bom(bytes)) {
      throw new Error('Only UTF-8 encoded text files are supported.')
    }

    // 5. Strict UTF-8 decoding (throws on malformed sequences)
    let content
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    } catch {
      throw new Error('The file is not valid UTF-8 text.')
    }

    // 6. Control character rejection
    if (this.containsDisallowedControlChars(content)) {
      throw new Error('The file contains unsupported control characters.')
    }

    return {
      name: this.sanitizeFileName(file.name),
      content,
    }
  }

  /**
   * Detect UTF-16/UTF-32 byte order marks (we only accept UTF-8)
   * @param {Uint8Array} bytes
   * @returns {boolean}
   */
  static hasNonUtf8Bom(bytes) {
    if (bytes.length < 2) return false
    const b0 = bytes[0]
    const b1 = bytes[1]
    // UTF-16 LE (FF FE) / UTF-16 BE (FE FF)
    if ((b0 === 0xff && b1 === 0xfe) || (b0 === 0xfe && b1 === 0xff)) return true
    // UTF-32 BE (00 00 FE FF) — also covered by NUL check, kept for clarity
    if (bytes.length >= 4 && b0 === 0x00 && bytes[1] === 0x00 && bytes[2] === 0xfe) return true
    return false
  }

  /**
   * Reject control characters other than tab, newline and carriage return
   * @param {string} content
   * @returns {boolean}
   */
  static containsDisallowedControlChars(content) {
    for (let i = 0; i < content.length; i++) {
      const code = content.charCodeAt(i)
      if ((code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f) {
        return true
      }
    }
    return false
  }

  /**
   * Produce a safe file name: basename only, character allowlist,
   * length limit, guaranteed .txt suffix.
   * @param {string} fileName - The original file name
   * @returns {string} The sanitized file name
   */
  static sanitizeFileName(fileName) {
    // Strip any path components (defense in depth; browsers already do this)
    let base = String(fileName || '')
      .split(/[\\/]/)
      .pop()

    // Character allowlist: letters, digits, dot, dash, underscore, space
    base = base.replace(/[^a-zA-Z0-9._\- ]/g, '_').trim()

    // Prevent hidden files and names that are only dots
    base = base.replace(/^\.+/, '')
    if (!base || base === this.ALLOWED_EXTENSION) {
      base = this.FALLBACK_FILE_NAME
    }

    // Enforce .txt suffix
    if (!base.toLowerCase().endsWith(this.ALLOWED_EXTENSION)) {
      base = base.replace(/\.+$/, '') + this.ALLOWED_EXTENSION
    }

    // Length limit (keep the extension intact)
    if (base.length > this.MAX_FILE_NAME_LENGTH) {
      const stem = base.slice(0, this.MAX_FILE_NAME_LENGTH - this.ALLOWED_EXTENSION.length)
      base = stem + this.ALLOWED_EXTENSION
    }

    return base
  }
}
