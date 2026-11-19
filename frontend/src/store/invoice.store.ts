import { create } from 'zustand';

export interface InvoiceLineItem {
  id: string;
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
  invoiceNumber: string;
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
  addInvoice: (invoice: Omit<InvoiceRecord, 'id' | 'createdAt' | 'amountPaid' | 'amountDue' | 'payments'> & { invoiceNumber?: string; amountPaid?: number; amountDue?: number }) => InvoiceRecord;
  updateInvoice: (id: string, updates: Partial<InvoiceRecord>) => void;
  getInvoice: (id: string) => InvoiceRecord | undefined;
  deleteInvoice: (id: string) => void;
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
  ) => PaymentEntry | null;
  getAllPayments: () => PaymentEntry[];
}

const STORAGE_KEY = 'bizinvoice_invoices_data_v2';

const initialInvoices: InvoiceRecord[] = [
  {
    id: 'inv-00203',
    invoiceNumber: '00203',
    createdAt: '2026-10-11T10:00:00Z',
    invoiceDate: '11-10-2026',
    dueDate: '18-10-2026',
    status: 'ISSUED',
    notes: '',
    paymentMethod: 'Cash',
    salesperson: 'Standard',
    customerName: 'HAMZA HAJI',
    customerPhone: '+91 98471 23456',
    customerTaxId: '',
    billingAddress: 'Main Road, Valanchery',
    billingCity: 'Malappuram',
    billingState: 'Kerala',
    billingPincode: '676552',
    shippingRecipient: 'HAMZA HAJI',
    shippingPhone: '+91 98471 23456',
    shippingAddress: 'Main Road, Valanchery',
    shippingCity: 'Malappuram',
    shippingState: 'Kerala',
    shippingPincode: '676552',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Vinyl Banner Printing', quantity: 1, unitPrice: 900, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 900 },
    ],
    subtotal: 900,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 900,
    amountPaid: 0,
    amountDue: 900,
    previousBalance: 0,
    payments: [],
  },
  {
    id: 'inv-00202',
    invoiceNumber: '00202',
    createdAt: '2026-10-11T11:00:00Z',
    invoiceDate: '11-10-2026',
    dueDate: '18-10-2026',
    status: 'ISSUED',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'NARIPPARAMBU HIFZ COLLEGE',
    customerPhone: '+91 98472 34567',
    customerTaxId: '',
    billingAddress: 'Naripparambu, Edappal',
    billingCity: 'Malappuram',
    billingState: 'Kerala',
    billingPincode: '679576',
    shippingRecipient: 'College Office',
    shippingPhone: '+91 98472 34567',
    shippingAddress: 'Naripparambu, Edappal',
    shippingCity: 'Malappuram',
    shippingState: 'Kerala',
    shippingPincode: '679576',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Event Backdrop & Flex Stand', quantity: 1, unitPrice: 1960, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 1960 },
    ],
    subtotal: 1960,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 1960,
    amountPaid: 0,
    amountDue: 1960,
    previousBalance: 0,
    payments: [],
  },
  {
    id: 'inv-00201',
    invoiceNumber: '00201',
    createdAt: '2026-10-08T09:30:00Z',
    invoiceDate: '08-10-2026',
    dueDate: '15-10-2026',
    status: 'PARTIALLY_PAID',
    notes: '',
    paymentMethod: 'Cash',
    customerName: "DARUL QUR'AN PURANGU",
    customerPhone: '+91 98473 45678',
    customerTaxId: '',
    billingAddress: 'Purangu PO',
    billingCity: 'Ponnani',
    billingState: 'Kerala',
    billingPincode: '679584',
    shippingRecipient: 'Darul Quran',
    shippingPhone: '',
    shippingAddress: 'Purangu PO',
    shippingCity: 'Ponnani',
    shippingState: 'Kerala',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Signboard & Entrance Boards', quantity: 1, unitPrice: 9800, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 9800 },
    ],
    subtotal: 9800,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 9800,
    amountPaid: 9000,
    amountDue: 800,
    previousBalance: 0,
    payments: [
      { id: 'pay-201', invoiceId: 'inv-00201', invoiceNumber: '00201', customerName: "DARUL QUR'AN PURANGU", amount: 9000, paymentDate: '09-10-2026', paymentMethod: 'CASH', createdAt: '2026-10-09T10:00:00Z' }
    ],
  },
  {
    id: 'inv-00200',
    invoiceNumber: '00200',
    createdAt: '2026-10-04T14:00:00Z',
    invoiceDate: '04-10-2026',
    dueDate: '11-10-2026',
    status: 'PARTIALLY_PAID',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'VATTAMKULAM SODHESHI RAINCH',
    customerPhone: '+91 98474 56789',
    customerTaxId: '',
    billingAddress: 'Vattamkulam',
    billingCity: 'Edappal',
    billingState: 'Kerala',
    billingPincode: '679576',
    shippingRecipient: 'Vattamkulam Sodheshi',
    shippingPhone: '',
    shippingAddress: 'Vattamkulam',
    shippingCity: 'Edappal',
    shippingState: 'Kerala',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Store Signages & Stickers', quantity: 1, unitPrice: 2750, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 2750 },
    ],
    subtotal: 2750,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 2750,
    amountPaid: 1550,
    amountDue: 1200,
    previousBalance: 0,
    payments: [
      { id: 'pay-200', invoiceId: 'inv-00200', invoiceNumber: '00200', customerName: 'VATTAMKULAM SODHESHI RAINCH', amount: 1550, paymentDate: '05-10-2026', paymentMethod: 'CASH', createdAt: '2026-10-05T12:00:00Z' }
    ],
  },
  {
    id: 'inv-00199',
    invoiceNumber: '00199',
    createdAt: '2026-10-04T15:00:00Z',
    invoiceDate: '04-10-2026',
    dueDate: '11-10-2026',
    status: 'PAID',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'MALABAR SCHOOL',
    customerPhone: '+91 98475 67890',
    customerTaxId: '',
    billingAddress: 'Malabar School Campus',
    billingCity: 'Kuttippuram',
    billingState: 'Kerala',
    billingPincode: '',
    shippingRecipient: '',
    shippingPhone: '',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Notice Board Printings', quantity: 1, unitPrice: 810, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 810 },
    ],
    subtotal: 810,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 810,
    amountPaid: 810,
    amountDue: 0,
    previousBalance: 0,
    payments: [
      { id: 'pay-199', invoiceId: 'inv-00199', invoiceNumber: '00199', customerName: 'MALABAR SCHOOL', amount: 810, paymentDate: '04-10-2026', paymentMethod: 'CASH', createdAt: '2026-10-04T15:30:00Z' }
    ],
  },
  {
    id: 'inv-00198',
    invoiceNumber: '00198',
    createdAt: '2026-09-26T10:00:00Z',
    invoiceDate: '26-09-2026',
    dueDate: '03-10-2026',
    status: 'PAID',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'KELTRON KUTTIPPURAM',
    customerPhone: '+91 98476 78901',
    customerTaxId: '',
    billingAddress: 'Keltron Complex',
    billingCity: 'Kuttippuram',
    billingState: 'Kerala',
    billingPincode: '',
    shippingRecipient: '',
    shippingPhone: '',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Branding Boards & Acrylic Letters', quantity: 1, unitPrice: 10595, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 10595 },
    ],
    subtotal: 10595,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 10595,
    amountPaid: 10595,
    amountDue: 0,
    previousBalance: 0,
    payments: [
      { id: 'pay-198', invoiceId: 'inv-00198', invoiceNumber: '00198', customerName: 'KELTRON KUTTIPPURAM', amount: 10595, paymentDate: '26-09-2026', paymentMethod: 'CASH', createdAt: '2026-09-26T10:30:00Z' }
    ],
  },
  {
    id: 'inv-00189',
    invoiceNumber: '00189',
    createdAt: '2026-09-04T11:00:00Z',
    invoiceDate: '04-09-2026',
    dueDate: '11-09-2026',
    status: 'ISSUED',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'PERUMUKKU DARSS',
    customerPhone: '+91 98477 89012',
    customerTaxId: '',
    billingAddress: 'Perumukku',
    billingCity: 'Changaramkulam',
    billingState: 'Kerala',
    billingPincode: '',
    shippingRecipient: '',
    shippingPhone: '',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Annual Conference LED Board & Lighting', quantity: 1, unitPrice: 12595, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 12595 },
    ],
    subtotal: 12595,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 12595,
    amountPaid: 0,
    amountDue: 12595,
    previousBalance: 0,
    payments: [],
  },
  {
    id: 'inv-00188',
    invoiceNumber: '00188',
    createdAt: '2026-09-02T10:00:00Z',
    invoiceDate: '02-09-2026',
    dueDate: '09-09-2026',
    status: 'ISSUED',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'MINHAJL HUDA THALAMUNDA',
    customerPhone: '+91 98478 90123',
    customerTaxId: '',
    billingAddress: 'Thalamunda',
    billingCity: 'Kuttippuram',
    billingState: 'Kerala',
    billingPincode: '',
    shippingRecipient: '',
    shippingPhone: '',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Poster Prints & Vinyl Decals', quantity: 1, unitPrice: 920, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 920 },
    ],
    subtotal: 920,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 920,
    amountPaid: 0,
    amountDue: 920,
    previousBalance: 0,
    payments: [],
  },
  {
    id: 'inv-00187',
    invoiceNumber: '00187',
    createdAt: '2026-09-02T14:00:00Z',
    invoiceDate: '02-09-2026',
    dueDate: '09-09-2026',
    status: 'PAID',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'IRSHADU SWIBIYAN MADRASA BANGALORE',
    customerPhone: '+91 98479 01234',
    customerTaxId: '',
    billingAddress: 'Shivajinagar',
    billingCity: 'Bangalore',
    billingState: 'Karnataka',
    billingPincode: '560051',
    shippingRecipient: '',
    shippingPhone: '',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Arabic Calligraphy Vinyl Boards', quantity: 1, unitPrice: 2400, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 2400 },
    ],
    subtotal: 2400,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 2400,
    amountPaid: 2400,
    amountDue: 0,
    previousBalance: 0,
    payments: [
      { id: 'pay-187', invoiceId: 'inv-00187', invoiceNumber: '00187', customerName: 'IRSHADU SWIBIYAN MADRASA BANGALORE', amount: 2400, paymentDate: '02-09-2026', paymentMethod: 'CASH', createdAt: '2026-09-02T14:30:00Z' }
    ],
  },
  {
    id: 'inv-00182',
    invoiceNumber: '00182',
    createdAt: '2026-08-27T10:00:00Z',
    invoiceDate: '27-08-2026',
    dueDate: '03-09-2026',
    status: 'PAID',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'THANGALPADIMAJLISUNNOOR',
    customerPhone: '+91 98480 12345',
    customerTaxId: '',
    billingAddress: 'Thangal Padi',
    billingCity: 'Kuttippuram',
    billingState: 'Kerala',
    billingPincode: '',
    shippingRecipient: '',
    shippingPhone: '',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Printed Sign Board', quantity: 1, unitPrice: 1400, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 1400 },
    ],
    subtotal: 1400,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 1400,
    amountPaid: 1400,
    amountDue: 0,
    previousBalance: 0,
    payments: [
      { id: 'pay-182', invoiceId: 'inv-00182', invoiceNumber: '00182', customerName: 'THANGALPADIMAJLISUNNOOR', amount: 1400, paymentDate: '27-08-2026', paymentMethod: 'CASH', createdAt: '2026-08-27T10:30:00Z' }
    ],
  },
  {
    id: 'inv-00181',
    invoiceNumber: '00181',
    createdAt: '2026-08-27T11:00:00Z',
    invoiceDate: '27-08-2026',
    dueDate: '03-09-2026',
    status: 'PAID',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'KABEER PANTHAVOOR',
    customerPhone: '+91 98481 23456',
    customerTaxId: '',
    billingAddress: 'Panthavoor',
    billingCity: 'Edappal',
    billingState: 'Kerala',
    billingPincode: '',
    shippingRecipient: '',
    shippingPhone: '',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Name Board Acrylic', quantity: 1, unitPrice: 500, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 500 },
    ],
    subtotal: 500,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 500,
    amountPaid: 500,
    amountDue: 0,
    previousBalance: 0,
    payments: [
      { id: 'pay-181', invoiceId: 'inv-00181', invoiceNumber: '00181', customerName: 'KABEER PANTHAVOOR', amount: 500, paymentDate: '27-08-2026', paymentMethod: 'CASH', createdAt: '2026-08-27T11:30:00Z' }
    ],
  },
  {
    id: 'inv-00176',
    invoiceNumber: '00176',
    createdAt: '2026-08-24T10:00:00Z',
    invoiceDate: '24-08-2026',
    dueDate: '31-08-2026',
    status: 'PAID',
    notes: '',
    paymentMethod: 'Cash',
    customerName: 'aylakkad madrasa',
    customerPhone: '+91 98482 34567',
    customerTaxId: '',
    billingAddress: 'Aylakkad',
    billingCity: 'Edappal',
    billingState: 'Kerala',
    billingPincode: '',
    shippingRecipient: '',
    shippingPhone: '',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPincode: '',
    carrier: '',
    trackingNumber: '',
    shippingCharge: 0,
    items: [
      { id: '1', name: 'Front Entrance Board', quantity: 1, unitPrice: 3500, taxRate: 0, discountType: 'FLAT', discountValue: 0, lineTotal: 3500 },
    ],
    subtotal: 3500,
    lineDiscountAmount: 0,
    invoiceDiscountType: 'FLAT',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 3500,
    amountPaid: 3500,
    amountDue: 0,
    previousBalance: 0,
    payments: [
      { id: 'pay-176', invoiceId: 'inv-00176', invoiceNumber: '00176', customerName: 'aylakkad madrasa', amount: 3500, paymentDate: '24-08-2026', paymentMethod: 'CASH', createdAt: '2026-08-24T10:30:00Z' }
    ],
  },
];

const loadFromStorage = (): InvoiceRecord[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Migrate existing records that might miss payment properties
      return parsed.map((inv: any) => ({
        ...inv,
        amountPaid: inv.amountPaid ?? 0,
        amountDue: inv.amountDue ?? inv.totalAmount,
        payments: inv.payments ?? [],
      }));
    }
  } catch (e) {
    console.error('Failed to parse invoices from localStorage', e);
  }
  return initialInvoices;
};

const saveToStorage = (invoices: InvoiceRecord[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(invoices));
  } catch (e) {
    console.error('Failed to save invoices to localStorage', e);
  }
};

export const useInvoiceStore = create<InvoiceStore>((set, get) => ({
  invoices: loadFromStorage(),

  addInvoice: (newInv) => {
    const current = get().invoices;
    const nextCount = current.length + 1;
    const invoiceNumber = newInv.invoiceNumber?.trim() || `00${String(nextCount).padStart(3, '0')}`;
    const id = `inv-${Date.now()}`;

    const amountPaid = newInv.amountPaid ?? 0;
    const amountDue = newInv.amountDue ?? Math.max(0, newInv.totalAmount - amountPaid);
    const status: InvoiceRecord['status'] = amountDue === 0 ? 'PAID' : amountPaid > 0 ? 'PARTIALLY_PAID' : 'ISSUED';

    const record: InvoiceRecord = {
      ...newInv,
      id,
      invoiceNumber,
      createdAt: new Date().toISOString(),
      amountPaid,
      amountDue,
      status,
      payments: amountPaid > 0 ? [
        {
          id: `pay-${Date.now()}`,
          invoiceId: id,
          invoiceNumber,
          customerName: newInv.customerName,
          amount: amountPaid,
          paymentDate: newInv.invoiceDate,
          paymentMethod: 'CASH',
          createdAt: new Date().toISOString(),
        }
      ] : [],
    };

    const updated = [record, ...current];
    saveToStorage(updated);
    set({ invoices: updated });
    return record;
  },

  updateInvoice: (id, updates) => {
    const invoices = get().invoices;
    const updated = invoices.map((inv) => {
      if (inv.id !== id) return inv;
      const merged = { ...inv, ...updates };
      const paid = merged.amountPaid ?? inv.amountPaid ?? 0;
      const due = Math.max(0, merged.totalAmount - paid);
      const status: InvoiceRecord['status'] = due === 0 ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'ISSUED';
      return {
        ...merged,
        amountPaid: paid,
        amountDue: due,
        status,
      };
    });
    saveToStorage(updated);
    set({ invoices: updated });
  },

  getInvoice: (id: string) => {
    return get().invoices.find((inv) => inv.id === id);
  },

  deleteInvoice: (id: string) => {
    const updated = get().invoices.filter((inv) => inv.id !== id);
    saveToStorage(updated);
    set({ invoices: updated });
  },

  updateStatus: (id: string, status: InvoiceRecord['status']) => {
    const updated = get().invoices.map((inv) => (inv.id === id ? { ...inv, status } : inv));
    saveToStorage(updated);
    set({ invoices: updated });
  },

  recordPayment: (invoiceId, paymentInput) => {
    const invoices = get().invoices;
    const inv = invoices.find((i) => i.id === invoiceId);
    if (!inv) return null;

    const newPayment: PaymentEntry = {
      id: `pay-${Date.now()}`,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerName: inv.customerName,
      amount: paymentInput.amount,
      paymentDate: paymentInput.paymentDate,
      paymentMethod: paymentInput.paymentMethod,
      referenceNumber: paymentInput.referenceNumber,
      notes: paymentInput.notes,
      createdAt: new Date().toISOString(),
    };

    const newAmountPaid = (inv.amountPaid || 0) + paymentInput.amount;
    const newAmountDue = Math.max(0, inv.totalAmount - newAmountPaid);

    let newStatus: InvoiceRecord['status'] = 'ISSUED';
    if (newAmountDue === 0) {
      newStatus = 'PAID';
    } else if (newAmountPaid > 0) {
      newStatus = 'PARTIALLY_PAID';
    }

    const updated = invoices.map((item) =>
      item.id === invoiceId
        ? {
            ...item,
            amountPaid: newAmountPaid,
            amountDue: newAmountDue,
            status: newStatus,
            payments: [newPayment, ...(item.payments || [])],
          }
        : item
    );

    saveToStorage(updated);
    set({ invoices: updated });
    return newPayment;
  },

  getAllPayments: () => {
    const all: PaymentEntry[] = [];
    get().invoices.forEach((inv) => {
      if (inv.payments && Array.isArray(inv.payments)) {
        all.push(...inv.payments);
      }
    });
    return all.sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime());
  },
}));
