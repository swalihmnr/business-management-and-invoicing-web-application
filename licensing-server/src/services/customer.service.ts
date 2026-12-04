import { Customer } from '../models/Customer';
import { ApiError } from '../utils/ApiError';
import { sanitizeCustomer, SanitizedCustomer } from './auth.service';

export async function getCustomerProfile(customerId: string): Promise<SanitizedCustomer> {
  const customer = await Customer.findById(customerId);
  if (!customer || customer.accountStatus === 'deleted') {
    throw ApiError.notFound('Customer account not found');
  }
  return sanitizeCustomer(customer);
}

export async function updateCustomerProfile(
  customerId: string,
  updates: { name: string }
): Promise<SanitizedCustomer> {
  const customer = await Customer.findByIdAndUpdate(
    customerId,
    { $set: { name: updates.name.trim() } },
    { new: true, runValidators: true }
  );

  if (!customer || customer.accountStatus === 'deleted') {
    throw ApiError.notFound('Customer account not found');
  }

  return sanitizeCustomer(customer);
}

