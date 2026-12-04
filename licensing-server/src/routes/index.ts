import { Router, Request, Response } from 'express';
import { getDatabaseHealth } from '../config/database';
import { ApiResponse } from '../utils/ApiResponse';
import authRouter from '../modules/auth/auth.routes';
import plansRouter from '../modules/plans/plans.routes';
import customersRouter from '../modules/customers/customers.routes';
import devicesRouter from '../modules/devices/devices.routes';
import trialsRouter from '../modules/trials/trials.routes';
import licensingRouter from '../modules/licensing/licensing.routes';
import subscriptionsRouter from '../modules/subscriptions/subscriptions.routes';
import paymentsRouter from '../modules/payments/payments.routes';
import adminRouter from '../modules/admin/admin.routes';

const router = Router();

router.get('/health', (_req: Request, res: Response) => {
  const db = getDatabaseHealth();
  res.json(
    ApiResponse.success('Licensing server health', {
      status: 'ok',
      database: db.connected ? 'connected' : 'disconnected',
      readyState: db.readyState,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    })
  );
});

router.use('/auth', authRouter);
router.use('/plans', plansRouter);
router.use('/customers', customersRouter);
router.use('/licensing/device', devicesRouter);
router.use('/licensing/trial', trialsRouter);
router.use('/licensing', licensingRouter);
router.use('/subscriptions', subscriptionsRouter);
router.use('/payments', paymentsRouter);
router.use('/admin', adminRouter);

export default router;

