import { Router } from 'express';
import { authenticate, authorizeRoles } from '../../middlewares/auth.middleware';
import { validate } from '../../middlewares/validate.middleware';
import { documentUpload } from '../../middlewares/upload.middleware';
import { RidersController } from './riders.controller';
import {
  becomeRiderSchema,
  updateRiderProfileSchema,
  updateRiderStatusSchema,
  updateRiderLocationSchema,
  uploadVerificationDocSchema,
  requestWithdrawalSchema,
  riderPaginationQuerySchema,
  riderNotificationsQuerySchema,
} from './riders.schema';

const router = Router();

router.use(authenticate);

// Upgrade existing CUSTOMER account to RIDER
router.post('/become-rider', validate(becomeRiderSchema), RidersController.becomeRider);

// All routes below require RIDER role
router.use(authorizeRoles('RIDER'));

// Profile, status & location
router.get('/me', RidersController.getMyProfile);
router.patch('/me', validate(updateRiderProfileSchema), RidersController.updateProfile);
router.patch('/me/status', validate(updateRiderStatusSchema), RidersController.updateStatus);
router.patch('/me/location', validate(updateRiderLocationSchema), RidersController.updateLocation);

// KYC verification documents
router.get('/me/verification', RidersController.getVerificationStatus);
router.post(
  '/me/verification/documents',
  documentUpload.single('document'),
  validate(uploadVerificationDocSchema),
  RidersController.uploadVerificationDocument,
);
router.get('/me/verification/documents/:id/url', RidersController.getSignedVerificationDocUrl);

// Wallet, earnings & withdrawals (Web TRD §5.5)
router.get('/me/wallet', RidersController.getWalletSummary);
router.get('/me/earnings', validate(riderPaginationQuerySchema), RidersController.getEarningsHistory);
router.get('/me/withdrawals', validate(riderPaginationQuerySchema), RidersController.listWithdrawals);
router.post('/me/withdrawals', validate(requestWithdrawalSchema), RidersController.requestWithdrawal);

// In-app notifications (Web TRD §5.7)
router.get('/me/notifications', validate(riderNotificationsQuerySchema), RidersController.listNotifications);
router.patch('/me/notifications/:id/read', RidersController.markNotificationRead);
router.post('/me/notifications/read-all', RidersController.markAllNotificationsRead);

export default router;
