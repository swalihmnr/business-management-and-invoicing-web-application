import { create } from 'zustand';
import { apiClient } from '../api/axios';

export interface Customer {
  id: string;
  name: string;
  type?: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  phone: string;
  email: string;
  taxNumber: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  notes?: string;
  invoiceCount?: number;
  totalBilled?: number;
  totalDue?: number;
  createdAt: string;
}

interface CustomerStore {
  customers: Customer[];
  isLoading: boolean;
  error: string | null;
  fetchCustomers: (search?: string) => Promise<void>;
  addCustomer: (data: Omit<Customer, 'id' | 'createdAt'>) => Promise<Customer>;
  updateCustomer: (id: string, data: Partial<Omit<Customer, 'id' | 'createdAt'>>) => Promise<void>;
  deleteCustomer: (id: string) => Promise<void>;
  getCustomer: (id: string) => Customer | undefined;
}

function mapApiCustomer(c: any): Customer {
  return {
    id: c.id,
    name: c.name,
    type: c.type || 'CUSTOMER',
    phone: c.phone || '',
    email: c.email || '',
    taxNumber: c.taxNumber || '',
    address: c.addressLine1 || '',
    city: c.city || '',
    state: c.state || '',
    pincode: c.pincode || '',
    notes: c.notes || '',
    invoiceCount: c.invoiceCount ?? 0,
    totalBilled: c.totalBilled ?? 0,
    totalDue: c.totalDue ?? 0,
    createdAt: c.createdAt,
  };
}

export const useCustomerStore = create<CustomerStore>((set, get) => ({
  customers: [],
  isLoading: false,
  error: null,

  fetchCustomers: async (search?: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await apiClient.get('/customers', {
        params: { limit: 2000, ...(search ? { search } : {}) },
      });
      const list = Array.isArray(res.data?.data) ? res.data.data.map(mapApiCustomer) : [];
      set({ customers: list, isLoading: false });
    } catch (err: any) {
      set({
        isLoading: false,
        error: err?.response?.data?.message || 'Failed to load customers',
      });
    }
  },

  addCustomer: async (data) => {
    const res = await apiClient.post('/customers', {
      name: data.name,
      phone: data.phone || null,
      email: data.email || null,
      addressLine1: data.address || null,
      city: data.city || null,
      state: data.state || null,
      pincode: data.pincode || null,
      taxNumber: data.taxNumber || null,
      notes: data.notes || null,
    });
    const customer = mapApiCustomer({ ...res.data.data, type: data.type });
    set({ customers: [customer, ...get().customers] });
    // Refresh invoice list so new customer names appear in Sales page
    try { const { useInvoiceStore } = await import('./invoice.store'); useInvoiceStore.getState().fetchInvoices(); } catch { /* ignore */ }
    return customer;
  },

  updateCustomer: async (id, data) => {
    const existing = get().customers.find((c) => c.id === id);
    const merged = { ...existing, ...data };
    const res = await apiClient.put(`/customers/${id}`, {
      name: merged.name,
      phone: merged.phone || null,
      email: merged.email || null,
      addressLine1: merged.address || null,
      city: merged.city || null,
      state: merged.state || null,
      pincode: merged.pincode || null,
      taxNumber: merged.taxNumber || null,
      notes: merged.notes || null,
    });
    const updatedCustomer = mapApiCustomer({ ...res.data.data, type: merged.type });
    set({
      customers: get().customers.map((c) => (c.id === id ? updatedCustomer : c)),
    });
    // Refresh invoice list so updated customer names appear in Sales page
    try { const { useInvoiceStore } = await import('./invoice.store'); useInvoiceStore.getState().fetchInvoices(); } catch { /* ignore */ }
  },

  deleteCustomer: async (id) => {
    await apiClient.delete(`/customers/${id}`);
    set({ customers: get().customers.filter((c) => c.id !== id) });
  },

  getCustomer: (id) => get().customers.find((c) => c.id === id),
}));
