import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate } from '../../middleware/authentication';
import { validate } from '../../middleware/validation';
import { getMeController, updateMeController } from './customers.controller';
import { updateProfileSchema } from './customers.schema';

const router = Router();

router.use(authenticate);
router.get('/me', asyncHandler(getMeController));
router.patch('/me', validate(updateProfileSchema), asyncHandler(updateMeController));

export default router;

