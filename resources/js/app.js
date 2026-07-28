import { Encryption } from './encryption.js'
import { FileSanitizer } from './file_sanitizer.js'
import QRCode from 'qrcode'

// Make utilities available globally for inline page scripts
window.Encryption = Encryption
window.FileSanitizer = FileSanitizer
window.QRCode = QRCode

// Export for module usage
export { Encryption, FileSanitizer, QRCode }
