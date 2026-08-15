/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import router from '@adonisjs/core/services/router'
import { throttle } from '#start/limiter'
const SharesController = () => import('#controllers/shares_controller')

// Home route - redirects to the share page
router.on('/').redirectToPath('/share')

router
  .group(() => {
    router.get('', [SharesController, 'index'])
    router.post('', [SharesController, 'store'])
    router.get('/:id', [SharesController, 'show'])
    router.post('/:id', [SharesController, 'getEncryptedText'])
  })
  .prefix('/share')
  .use(throttle)

// Burn receipt page (creator-only capability link, reveals no content).
// Deliberately outside the throttled group so creators can poll the status.
router.get('/receipt/:receiptId', [SharesController, 'receipt'])
