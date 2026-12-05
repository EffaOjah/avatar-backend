import { Router } from 'express';
import { authenticate, authorizeRoles } from '../../middlewares/auth.middleware';
import { validate } from '../../middlewares/validate.middleware';
import { DeliveryController } from './delivery.controller';
import {
  claimableDeliveriesQuerySchema,
  myDeliveriesQuerySchema,
  completeDeliverySchema,
  reportDeliveryIssueSchema,
} from './delivery.schema';

const router = Router();

router.use(authenticate, authorizeRoles('RIDER'));

// /claimable and /my must be declared before /:id
router.get('/claimable', validate(claimableDeliveriesQuerySchema), DeliveryController.getClaimable);
router.get('/my', validate(myDeliveriesQuerySchema), DeliveryController.getMyDeliveries);

router.get('/:id', DeliveryController.getDeliveryById);
router.post('/:id/claim', DeliveryController.claimDelivery);
router.post('/:id/pickup', DeliveryController.pickupDelivery);
router.post('/:id/complete', validate(completeDeliverySchema), DeliveryController.completeDelivery);
router.post('/:id/report-issue', validate(reportDeliveryIssueSchema), DeliveryController.reportIssue);

export default router;
