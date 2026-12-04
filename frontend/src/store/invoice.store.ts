import { create } from 'zustand';
import { apiClient } from '../api/axios';
import { useCustomerStore } from './customer.store';

export interface InvoiceLineItem {
  id: string;
  productId?: string | null;
  name: string;
  description?: string;
  units?: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  discountType: 'FLAT' | 'PERCENTAGE';
  discountValue: number;
  lineTotal: number;
}

export type PaymentMethod = 'UPI' | 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
export type DocumentType = 'INVOICE' | 'QUOTATION' | 'PROFORMA' | 'CREDIT_INVOICE';

export interface PaymentEntry {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  amount: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  notes?: string;
  createdAt: string;
}

export interface InvoiceRecord {
  id: string;
  customerId?: string;
  invoiceNumber: string;
  documentType?: DocumentType;
  createdAt: string;
  invoiceDate: string;
  dueDate: string;
  status: 'ISSUED' | 'PAID' | 'PARTIALLY_PAID';
  notes: string;

  // Customer / Billing
  customerName: string;
  customerPhone: string;
  customerTaxId: string;
  billingAddress: string;
  billingCity: string;
  billingState: string;
  billingPincode: string;

  // Shipping
  shippingRecipient: string;
  shippingPhone: string;
  shippingAddress: string;
  shippingCity: string;
  shippingState: string;
  shippingPincode: string;
  carrier: string;
  trackingNumber: string;
  shippingCharge: number;

  // Details
  purchaseOrder?: string;
  salesperson?: string;
  paymentMethod?: string;
  message?: string;
  additionalNotes?: string;
  stampDuty?: number;

  // Items & Totals
  items: InvoiceLineItem[];
  subtotal: number;
  lineDiscountAmount: number;
  invoiceDiscountType: 'FLAT' | 'PERCENTAGE';
  invoiceDiscountValue: number;
  invoiceDiscountAmount: number;
  taxAmount: number;
  totalAmount: number;

  // Payment Tracking
  amountPaid: number;
  amountDue: number;
  previousBalance?: number;
  payments: PaymentEntry[];
}

interface InvoiceStore {
  invoices: InvoiceRecord[];
  payments: PaymentEntry[];
  isLoading: boolean;
  error: string | null;
  fetchInvoices: () => Promise<void>;
  fetchFullInvoice: (id: string) => Promise<InvoiceRecord>;
  fetchAllPayments: () => Promise<void>;
  addInvoice: (
    invoice: Omit<InvoiceRecord, 'id' | 'createdAt' | 'amountPaid' | 'amountDue' | 'payments'> & {
      invoiceNumber?: string;
      amountPaid?: number;
      amountDue?: number;
    }
  ) => Promise<InvoiceRecord>;
  updateInvoice: (id: string, updates: Partial<InvoiceRecord>) => Promise<void>;
  getInvoice: (id: string) => InvoiceRecord | undefined;
  deleteInvoice: (id: string) => Promise<void>;
  updateStatus: (id: string, status: InvoiceRecord['status']) => void;
  recordPayment: (
    invoiceId: string,
    payment: {
      amount: number;
      paymentDate: string;
      paymentMethod: PaymentMethod;
      referenceNumber?: string;
      notes?: string;
    }
  ) => Promise<PaymentEntry | null>;
  getAllPayments: () => PaymentEntry[];
}

function toIsoDate(dateStr?: string): string {
  if (!dateStr) return new Date().toISOString().split('T')[0];
  // Handle DD-MM-YYYY format used in frontend
  const ddmmyyyy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dateStr.trim());
  if (ddmmyyyy) {
    return `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
  }
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? new Date().toISOString().split('T')[0] : d.toISOString().split('T')[0];
}

function toDisplayDate(isoStr?: string | null): string {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return String(isoStr);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function mapApiInvoice(inv: any): InvoiceRecord {
  const customer = inv.customer || {};
  const payments: PaymentEntry[] = Array.isArray(inv.payments)
    ? inv.payments.map((p: any) => ({
        id: p.id,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerName: customer.name || '',
        amount: Number(p.amount ?? 0),
        paymentDate: toDisplayDate(p.paymentDate),
        paymentMethod: p.paymentMethod || 'CASH',
        referenceNumber: p.referenceNumber || '',
        notes: p.notes || '',
        createdAt: p.createdAt,
      }))
    : [];

  const items: InvoiceLineItem[] = Array.isArray(inv.items)
    ? inv.items.map((it: any) => ({
        id: it.id,
        productId: it.productId,
        name: it.productName || it.name || 'Item',
        units: it.unit || 'pcs',
        quantity: Number(it.quantity ?? 1),
        unitPrice: Number(it.unitPrice ?? 0),
        taxRate: Number(it.taxRate ?? 0),
        discountType: it.discountType || 'FLAT',
        discountValue: Number(it.discountValue ?? 0),
        lineTotal: Number(it.lineTotal ?? 0),
      }))
    : [];

  return {
    id: inv.id,
    customerId: inv.customerId,
    invoiceNumber: inv.invoiceNumber,
    documentType: inv.documentType || 'INVOICE',
    createdAt: inv.createdAt,
    invoiceDate: toDisplayDate(inv.invoiceDate),
    dueDate: toDisplayDate(inv.dueDate),
    status: inv.status === 'PAID' || inv.status === 'PARTIALLY_PAID' ? inv.status : 'ISSUED',
    notes: inv.notes || '',
    customerName: customer.name || inv.customerName || '',
    customerPhone: customer.phone || '',
    customerTaxId: customer.taxNumber || '',
    billingAddress: customer.addressLine1 || '',
    billingCity: customer.city || '',
    billingState: customer.state || '',
    billingPincode: customer.pincode || '',
    shippingRecipient: inv.shippingRecipient || '',
    shippingPhone: inv.shippingPhone || '',
    shippingAddress: inv.shippingAddress || '',
    shippingCity: inv.shippingCity || '',
    shippingState: inv.shippingState || '',
    shippingPincode: inv.shippingPincode || '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: Number(inv.shippingCharge ?? 0),
    purchaseOrder: inv.purchaseOrder || '',
    salesperson: inv.salesperson || '',
    paymentMethod: payments[0]?.paymentMethod || 'CASH',
    items,
    subtotal: Number(inv.subtotal ?? 0),
    lineDiscountAmount: 0,
    invoiceDiscountType: inv.discountType || 'FLAT',
    invoiceDiscountValue: Number(inv.discountValue ?? 0),
    invoiceDiscountAmount: Number(inv.discountAmount ?? 0),
    taxAmount: Number(inv.taxAmount ?? 0),
    totalAmount: Number(inv.totalAmount ?? 0),
    amountPaid: Number(inv.amountPaid ?? 0),
    amountDue: Number(inv.amountDue ?? 0),
    payments,
  };
}

async function resolveCustomerId(invoice: Partial<InvoiceRecord>): Promise<string> {
  if (invoice.customerId) return invoice.customerId;
  const customerStore = useCustomerStore.getState();
  if (customerStore.customers.length === 0) {
    await customerStore.fetchCustomers();
  }
  const match = useCustomerStore
    .getState()
    .customers.find((c) => c.name.toLowerCase() === (invoice.customerName || '').trim().toLowerCase());
  if (match) return match.id;

  // Validate the name before auto-creating a customer
  const name = (invoice.customerName || '').trim();
  if (!name || !/[a-zA-Z]/.test(name)) {
    throw new Error('Customer name must contain at least one letter and cannot be only numbers');
  }

  // Create customer in DB if they don't exist yet
  const created = await customerStore.addCustomer({
    name,
    type: 'CUSTOMER',
    phone: invoice.customerPhone || '',
    email: '',
    taxNumber: invoice.customerTaxId || '',
    address: invoice.billingAddress || '',
    city: invoice.billingCity || '',
    state: invoice.billingState || '',
    pincode: invoice.billingPincode || '',
  });
  return created.id;
}

export const useInvoiceStore = create<InvoiceStore>((set, get) => ({
  invoices: [],
  payments: [],
  isLoading: false,
  error: null,

  fetchInvoices: async () => {
    set({ isLoading: true, error: null });
    try {
      const res = await apiClient.get('/invoices', { params: { limit: 2000 } });
      const rawItems = res.data?.data?.items ?? res.data?.data ?? [];
      const list = Array.isArray(rawItems) ? rawItems.map(mapApiInvoice) : [];
      set({ invoices: list, isLoading: false });
    } catch (err: any) {
      set({
        isLoading: false,
        error: err?.response?.data?.message || 'Failed to load invoices',
      });
    }
  },

  /**
   * Fetches a single invoice by ID with full details (items, customer, payments).
   * Uses mapApiInvoice to produce a correctly-typed InvoiceRecord with all fields.
   */
  fetchFullInvoice: async (id: string) => {
    const res = await apiClient.get(`/invoices/${id}`);
    const raw = res.data?.data ?? res.data;
    const record = mapApiInvoice(raw);
    // Also update the in-memory list so it reflects latest data
    set({
      invoices: get().invoices.map((inv) => (inv.id === id ? record : inv)),
    });
    return record;
  },

  fetchAllPayments: async () => {
    try {
      const res = await apiClient.get('/business/payments', { params: { limit: 200 } });
      const rawItems = res.data?.data?.items ?? [];
      const list: PaymentEntry[] = Array.isArray(rawItems)
        ? rawItems.map((p: any) => ({
            id: p.id,
            invoiceId: p.invoiceId,
            invoiceNumber: p.invoiceNumber,
            customerName: p.customerName,
            amount: Number(p.amount ?? 0),
            paymentDate: toDisplayDate(p.paymentDate),
            paymentMethod: p.paymentMethod || 'CASH',
            referenceNumber: p.referenceNumber || '',
            notes: p.notes || '',
            createdAt: p.createdAt,
          }))
        : [];
      set({ payments: list });
    } catch {
      // ignore
    }
  },

  addInvoice: async (newInv) => {
    const customerId = await resolveCustomerId(newInv);
    const payload = {
      customerId,
      documentType: newInv.documentType || 'INVOICE',
      invoiceDate: toIsoDate(newInv.invoiceDate),
      dueDate: newInv.dueDate ? toIsoDate(newInv.dueDate) : null,
      status: newInv.status || 'ISSUED',
      notes: newInv.notes || null,
      salesperson: newInv.salesperson || null,
      purchaseOrder: newInv.purchaseOrder || null,
      shippingRecipient: newInv.shippingRecipient || null,
      shippingPhone: newInv.shippingPhone || null,
      shippingAddress: newInv.shippingAddress || null,
      shippingCity: newInv.shippingCity || null,
      shippingState: newInv.shippingState || null,
      shippingPincode: newInv.shippingPincode || null,
      shippingCharge: newInv.shippingCharge ?? 0,
      discountType: newInv.invoiceDiscountType || null,
      discountValue: newInv.invoiceDiscountValue ?? 0,
      amountPaid: newInv.amountPaid ?? 0,
      invoiceNumber: newInv.invoiceNumber?.trim() || null,
      items: (newInv.items || []).map((it) => ({
        productId: it.productId || null,
        productName: it.name,
        productSku: 'ITEM',
        unitPrice: it.unitPrice,
        taxRate: it.taxRate ?? 0,
        unit: it.units || 'pcs',
        quantity: it.quantity,
        discountType: it.discountType || null,
        discountValue: it.discountValue ?? 0,
      })),
    };

    const res = await apiClient.post('/invoices', payload);
    const record = mapApiInvoice(res.data.data);
    set({ invoices: [record, ...get().invoices] });
    return record;
  },

  updateInvoice: async (id, updates) => {
    const existing = get().invoices.find((inv) => inv.id === id);
    if (!existing) return;

    const nameChanged =
      updates.customerName !== undefined &&
      updates.customerName.trim().toLowerCase() !== (existing.customerName || '').trim().toLowerCase();

    // If the customer name changed and no explicit new customerId was passed,
    // clear the old customerId so resolveCustomerId finds or creates the new customer.
    const merged = {
      ...existing,
      ...updates,
      customerId: updates.customerId ?? (nameChanged ? undefined : existing.customerId),
    };
    const customerId = await resolveCustomerId(merged);

    // If keeping the same customer, sync any edited customer contact/address details to DB
    if (!nameChanged && customerId) {
      const detailsChanged =
        (updates.customerPhone !== undefined && updates.customerPhone !== existing.customerPhone) ||
        (updates.customerTaxId !== undefined && updates.customerTaxId !== existing.customerTaxId) ||
        (updates.billingAddress !== undefined && updates.billingAddress !== existing.billingAddress) ||
        (updates.billingCity !== undefined && updates.billingCity !== existing.billingCity) ||
        (updates.billingState !== undefined && updates.billingState !== existing.billingState) ||
        (updates.billingPincode !== undefined && updates.billingPincode !== existing.billingPincode);

      if (detailsChanged && merged.customerName) {
        await useCustomerStore.getState().updateCustomer(customerId, {
          name: merged.customerName,
          phone: merged.customerPhone || '',
          taxNumber: merged.customerTaxId || '',
          address: merged.billingAddress || '',
          city: merged.billingCity || '',
          state: merged.billingState || '',
          pincode: merged.billingPincode || '',
        });
      }
    }

    const payload = {
      customerId,
      documentType: merged.documentType || 'INVOICE',
      invoiceDate: toIsoDate(merged.invoiceDate),
      dueDate: merged.dueDate ? toIsoDate(merged.dueDate) : null,
      status: merged.status || 'ISSUED',
      notes: merged.notes || null,
      salesperson: merged.salesperson || null,
      purchaseOrder: merged.purchaseOrder || null,
      shippingRecipient: merged.shippingRecipient || null,
      shippingPhone: merged.shippingPhone || null,
      shippingAddress: merged.shippingAddress || null,
      shippingCity: merged.shippingCity || null,
      shippingState: merged.shippingState || null,
      shippingPincode: merged.shippingPincode || null,
      shippingCharge: merged.shippingCharge ?? 0,
      discountType: merged.invoiceDiscountType || null,
      discountValue: merged.invoiceDiscountValue ?? 0,
      amountPaid: merged.amountPaid ?? 0,
      items: (merged.items || []).map((it) => ({
        productId: it.productId || null,
        productName: it.name,
        productSku: 'ITEM',
        unitPrice: it.unitPrice,
        taxRate: it.taxRate ?? 0,
        unit: it.units || 'pcs',
        quantity: it.quantity,
        discountType: it.discountType || null,
        discountValue: it.discountValue ?? 0,
      })),
    };

    const res = await apiClient.put(`/invoices/${id}`, payload);
    const updated = mapApiInvoice(res.data.data);
    set({
      invoices: get().invoices.map((inv) => (inv.id === id ? updated : inv)),
    });
  },

  getInvoice: (id: string) => {
    return get().invoices.find((inv) => inv.id === id);
  },

  deleteInvoice: async (id: string) => {
    await apiClient.delete(`/invoices/${id}`);
    set({ invoices: get().invoices.filter((inv) => inv.id !== id) });
  },

  updateStatus: (id: string, status: InvoiceRecord['status']) => {
    set({
      invoices: get().invoices.map((inv) => (inv.id === id ? { ...inv, status } : inv)),
    });
  },

  recordPayment: async (invoiceId, paymentInput) => {
    const res = await apiClient.post(`/invoices/${invoiceId}/payments`, {
      amount: paymentInput.amount,
      paymentDate: toIsoDate(paymentInput.paymentDate),
      paymentMethod: paymentInput.paymentMethod,
      referenceNumber: paymentInput.referenceNumber || null,
      notes: paymentInput.notes || null,
    });
    const p = res.data.data;
    const inv = get().invoices.find((i) => i.id === invoiceId);
    const newPayment: PaymentEntry = {
      id: p.id,
      invoiceId,
      invoiceNumber: inv?.invoiceNumber || '',
      customerName: inv?.customerName || '',
      amount: Number(p.amount),
      paymentDate: toDisplayDate(p.paymentDate),
      paymentMethod: p.paymentMethod,
      referenceNumber: p.referenceNumber || '',
      notes: p.notes || '',
      createdAt: p.createdAt,
    };

    await get().fetchInvoices();
    await get().fetchAllPayments();
    return newPayment;
  },

  getAllPayments: () => {
    if (get().payments.length > 0) return get().payments;
    const all: PaymentEntry[] = [];
    get().invoices.forEach((inv) => {
      if (inv.payments && Array.isArray(inv.payments)) {
        all.push(...inv.payments);
      }
    });
    return all;
  },
}));
