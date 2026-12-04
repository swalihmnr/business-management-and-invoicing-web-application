import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import { getCustomerProfile, updateCustomerProfile } from '../../services/customer.service';

export async function getMeController(req: Request, res: Response): Promise<void> {
  const customer = await getCustomerProfile(req.customer!.id);
  res.json(ApiResponse.success('Customer profile', customer));
}

export async function updateMeController(req: Request, res: Response): Promise<void> {
  const customer = await updateCustomerProfile(req.customer!.id, { name: req.body.name });
  res.json(ApiResponse.success('Profile updated', customer));
}

