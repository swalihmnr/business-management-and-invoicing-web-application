import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import { listActivePlans } from '../../services/plan.service';

export async function listPlansController(_req: Request, res: Response): Promise<void> {
  const plans = await listActivePlans();
  res.json(ApiResponse.success('Active subscription plans', plans));
}

