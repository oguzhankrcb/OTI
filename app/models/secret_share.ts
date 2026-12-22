import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import crypto from 'node:crypto'

export default class SecretShare extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare encryptedText: string | null

  @column()
  declare accessId: string

  @column()
  declare receiptId: string | null

  @column()
  declare passwordHash: string | null

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime()
  declare viewedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  public static async createShare(
    encryptedText: string,
    expiresIn: string,
    password?: string
  ): Promise<SecretShare> {
    const accessId = crypto.randomBytes(32).toString('hex')
    const receiptId = crypto.randomBytes(32).toString('hex')
    const expiresAt = this.calculateExpirationTime(expiresIn)

    let passwordHash = null
    if (password) {
      passwordHash = crypto.createHash('sha256').update(password).digest('hex')
    }

    const share = await this.create({
      encryptedText,
      accessId,
      receiptId,
      passwordHash,
      expiresAt,
    })

    return share
  }

  public static async findByAccessId(accessId: string): Promise<SecretShare | null> {
    return await this.query()
      .where('accessId', accessId)
      .where('expiresAt', '>', DateTime.now().toSQL())
      .whereNull('viewedAt')
      .first()
  }

  public static async findByReceiptId(receiptId: string): Promise<SecretShare | null> {
    return await this.query().where('receiptId', receiptId).first()
  }

  /**
   * Destroy the ciphertext and record the view time. The row shell is kept
   * until the original expiry so the burn receipt stays meaningful; the
   * cleanup scheduler removes it afterwards.
   *
   * The update only matches a row nobody has viewed yet, so when several
   * requests race for the same share the database lets exactly one win.
   * Returns false for the losers, who must not be given the ciphertext.
   */
  public async markAsViewed(): Promise<boolean> {
    const affectedRows = await SecretShare.query()
      .where('id', this.id)
      .whereNull('viewedAt')
      .update({
        encryptedText: null,
        viewedAt: DateTime.now().toFormat('yyyy-MM-dd HH:mm:ss'),
      })

    return Number(affectedRows) === 1
  }

  public verifyPassword(password: string): boolean {
    if (!this.passwordHash) return true

    const inputHash = crypto.createHash('sha256').update(password).digest()
    const storedHash = Buffer.from(this.passwordHash, 'hex')
    return inputHash.length === storedHash.length && crypto.timingSafeEqual(inputHash, storedHash)
  }

  private static calculateExpirationTime(expiresIn: string): DateTime {
    const now = DateTime.now()

    switch (expiresIn) {
      case '5m':
        return now.plus({ minutes: 5 })
      case '1h':
        return now.plus({ hours: 1 })
      case '1d':
        return now.plus({ days: 1 })
      case '7d':
        return now.plus({ days: 7 })
      default:
        return now.plus({ hours: 1 })
    }
  }
}
