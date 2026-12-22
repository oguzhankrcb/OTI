import type { HttpContext } from '@adonisjs/core/http'
import SecretShare from '#models/secret_share'
import vine from '@vinejs/vine'
import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'

export default class SharesController {
  public async index({ view, request }: HttpContext) {
    return view.render('pages/share', {
      csrfToken: request.csrfToken,
    })
  }

  public async store({ request, response }: HttpContext) {
    const shareSchema = vine.object({
      encryptedText: vine.string().maxLength(1_000_000),
      expiration: vine.string().in(['5m', '1h', '1d', '7d']),
      password: vine.string().nullable(),
    })

    const payload = await vine.validate({
      schema: shareSchema,
      data: request.all(),
    })

    const { encryptedText, expiration, password } = payload

    try {
      const share = await SecretShare.createShare(encryptedText, expiration, password || undefined)

      return {
        success: true,
        accessId: share.accessId,
        receiptId: share.receiptId,
        expiresAt: share.expiresAt,
      }
    } catch (error) {
      logger.error('Error creating share:', error)
      return response.status(500).json({
        success: false,
        message: 'Failed to create encrypted share',
      })
    }
  }

  public async show({ params, view, request }: HttpContext) {
    const { id } = params

    const share = await SecretShare.findByAccessId(id)

    if (!share) {
      return view.render('pages/share_not_found')
    }

    return view.render('pages/share_decrypt', {
      accessId: id,
      csrfToken: request.csrfToken,
      hasPassword: !!share.passwordHash,
      expiresAt: share.expiresAt.toISO(),
    })
  }

  /**
   * Burn receipt page: lets the creator check whether the share is still
   * waiting, has been viewed, or is gone — without ever exposing content.
   */
  public async receipt({ params, view }: HttpContext) {
    const { receiptId } = params

    const share = await SecretShare.findByReceiptId(receiptId)

    if (!share) {
      return view.render('pages/receipt', { status: 'missing' })
    }

    if (share.viewedAt) {
      return view.render('pages/receipt', {
        status: 'viewed',
        viewedAt: share.viewedAt.toFormat('MMM dd, yyyy HH:mm:ss'),
      })
    }

    if (share.expiresAt < DateTime.now()) {
      return view.render('pages/receipt', { status: 'expired' })
    }

    return view.render('pages/receipt', {
      status: 'waiting',
      expiresAt: share.expiresAt.toISO(),
    })
  }

  public async getEncryptedText({ request, params, response }: HttpContext) {
    const { id } = params

    const getEncryptedTextSchema = vine.object({
      password: vine.string().optional(),
    })

    const payload = await vine.validate({
      schema: getEncryptedTextSchema,
      data: request.all(),
    })

    const { password } = payload

    const share = await SecretShare.findByAccessId(id)

    if (!share) {
      return response.status(404).json({
        success: false,
        message: 'Share not found or expired',
      })
    }

    if (share.passwordHash && !share.verifyPassword(password || '')) {
      return response.status(401).json({
        success: false,
        message: 'Invalid password',
      })
    }

    try {
      // Single-view: destroy the ciphertext immediately. The row shell stays
      // until expiry so the burn receipt keeps working. Only the request that
      // actually burned the share may return the ciphertext.
      const burned = await share.markAsViewed()

      if (!burned) {
        return response.status(404).json({
          success: false,
          message: 'Share not found or expired',
        })
      }

      return {
        success: true,
        encryptedText: share.encryptedText,
      }
    } catch (error) {
      logger.error('Error retrieving share:', error)
      return response.status(500).json({
        success: false,
        message: 'An error occurred while processing the share.',
      })
    }
  }
}
