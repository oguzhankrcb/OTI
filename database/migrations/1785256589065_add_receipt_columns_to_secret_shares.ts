import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'secret_shares'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      // Capability token for the burn-receipt page (creator-only link)
      table.string('receipt_id', 64).unique().nullable()

      // Set when the share is viewed; ciphertext is nulled at the same moment
      table.timestamp('viewed_at').nullable()

      // Ciphertext is destroyed on first view, so the column must allow NULL
      table.text('encrypted_text', 'longtext').nullable().alter()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('receipt_id')
      table.dropColumn('viewed_at')
      table.text('encrypted_text', 'longtext').notNullable().alter()
    })
  }
}
