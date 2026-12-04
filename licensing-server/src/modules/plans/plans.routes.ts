import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { listPlansController } from './plans.controller';

const router = Router();

router.get('/', asyncHandler(listPlansController));

export default router;

