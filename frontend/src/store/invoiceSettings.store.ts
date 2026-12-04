import { create } from 'zustand';
import { apiClient } from '../api/axios';

export interface FieldVisibilityRule {
  form: boolean;
  print: boolean;
}

export interface InvoiceFieldSettings {
  // Customer Information
  customerName: FieldVisibilityRule;
  customerPhone: FieldVisibilityRule;
  customerGstin: FieldVisibilityRule;
  billingAddress: FieldVisibilityRule;
  shippingAddress: FieldVisibilityRule;

  // Invoice Details
  invoiceNumber: FieldVisibilityRule;
  invoiceDate: FieldVisibilityRule;
  dueDate: FieldVisibilityRule;
  purchaseOrder: FieldVisibilityRule;
  paymentMethod: FieldVisibilityRule;
  salesperson: FieldVisibilityRule;

  // Invoice Items
  itemName: FieldVisibilityRule;
  itemDescription: FieldVisibilityRule;
  quantity: FieldVisibilityRule;
  units: FieldVisibilityRule;
  unitPrice: FieldVisibilityRule;
  discount: FieldVisibilityRule;
  taxPercent: FieldVisibilityRule;
  taxAmount: FieldVisibilityRule;
  subtotal: FieldVisibilityRule;
  total: FieldVisibilityRule;

  // Additional Information
  invoiceDiscount: FieldVisibilityRule;
  shipment: FieldVisibilityRule;
  stampDuty: FieldVisibilityRule;
  message: FieldVisibilityRule;
  additionalNotes: FieldVisibilityRule;
  previousBalance: FieldVisibilityRule;
}

export const defaultInvoiceFieldSettings: InvoiceFieldSettings = {
  customerName: { form: true, print: true },
  customerPhone: { form: true, print: true },
  customerGstin: { form: true, print: true },
  billingAddress: { form: true, print: true },
  shippingAddress: { form: true, print: true },

  invoiceNumber: { form: true, print: true },
  invoiceDate: { form: true, print: true },
  dueDate: { form: true, print: true },
  purchaseOrder: { form: true, print: true },
  paymentMethod: { form: true, print: true },
  salesperson: { form: true, print: false },

  itemName: { form: true, print: true },
  itemDescription: { form: true, print: true },
  quantity: { form: true, print: true },
  units: { form: true, print: true },
  unitPrice: { form: true, print: true },
  discount: { form: true, print: true },
  taxPercent: { form: true, print: true },
  taxAmount: { form: true, print: true },
  subtotal: { form: true, print: true },
  total: { form: true, print: true },

  invoiceDiscount: { form: true, print: true },
  shipment: { form: true, print: true },
  stampDuty: { form: false, print: false },
  message: { form: true, print: true },
  additionalNotes: { form: true, print: true },
  previousBalance: { form: false, print: false },
};

const CACHE_KEY = 'bizinvoice_field_settings_v1';

function loadCached(): InvoiceFieldSettings {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      return { ...defaultInvoiceFieldSettings, ...JSON.parse(raw) };
    }
  } catch {
    // ignore
  }
  return defaultInvoiceFieldSettings;
}

interface InvoiceSettingsStore {
  fieldSettings: InvoiceFieldSettings;
  isLoading: boolean;
  isSaving: boolean;
  fetchSettings: () => Promise<void>;
  updateField: (key: keyof InvoiceFieldSettings, target: 'form' | 'print', value: boolean) => void;
  setAllSettings: (settings: InvoiceFieldSettings) => void;
  saveSettings: (settings?: InvoiceFieldSettings) => Promise<void>;
  resetDefaults: () => Promise<void>;
}

export const useInvoiceSettingsStore = create<InvoiceSettingsStore>((set, get) => ({
  fieldSettings: loadCached(),
  isLoading: false,
  isSaving: false,

  fetchSettings: async () => {
    set({ isLoading: true });
    try {
      const res = await apiClient.get('/business/profile');
      const remote = res.data?.data?.invoiceFieldSettings;
      if (remote && typeof remote === 'object') {
        const merged = { ...defaultInvoiceFieldSettings, ...remote };
        localStorage.setItem(CACHE_KEY, JSON.stringify(merged));
        set({ fieldSettings: merged, isLoading: false });
      } else {
        set({ isLoading: false });
      }
    } catch {
      set({ isLoading: false });
    }
  },

  updateField: (key, target, value) => {
    const next: InvoiceFieldSettings = {
      ...get().fieldSettings,
      [key]: {
        ...get().fieldSettings[key],
        [target]: value,
      },
    };
    localStorage.setItem(CACHE_KEY, JSON.stringify(next));
    set({ fieldSettings: next });
  },

  setAllSettings: (settings) => {
    localStorage.setItem(CACHE_KEY, JSON.stringify(settings));
    set({ fieldSettings: settings });
  },

  saveSettings: async (settings) => {
    const payload = settings ?? get().fieldSettings;
    set({ isSaving: true });
    try {
      await apiClient.put('/business/invoice-settings', payload);
      localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
      set({ fieldSettings: payload, isSaving: false });
    } catch (err) {
      set({ isSaving: false });
      throw err;
    }
  },

  resetDefaults: async () => {
    await get().saveSettings(defaultInvoiceFieldSettings);
  },
}));

