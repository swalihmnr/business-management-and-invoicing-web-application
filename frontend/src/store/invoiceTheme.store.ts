import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type InvoiceTemplateId = 'modern' | 'classic' | 'minimal' | 'bold_crimson' | 'compact';
export type InvoiceFontFamily = 'sans' | 'serif' | 'mono';

export interface InvoiceThemeConfig {
  // Company Profile & Branding
  companyName: string;
  tagline: string;
  logoUrl: string; // base64 or image url
  showLogo: boolean;
  logoPosition: 'left' | 'center' | 'right';
  logoWidth: number; // in pixels
  addressLine1: string;
  addressLine2: string;
  phone: string;
  email: string;
  website: string;
  taxId: string; // GSTIN / VAT ID
  panNumber: string;

  // Banking & UPI
  bankName: string;
  accountName: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
  showBankDetails: boolean;
  showUpiQr: boolean;

  // Invoice Layout & Theme
  template: InvoiceTemplateId;
  primaryColor: string; // Hex color
  accentColor: string;
  fontFamily: InvoiceFontFamily;
  invoiceTitle: string; // e.g. "TAX INVOICE", "INVOICE", "BILL OF SUPPLY"

  // Visibility Toggles
  showTaxDetails: boolean;
  showShippingAddress: boolean;
  showPaymentHistory: boolean;
  showSignature: boolean;
  signatureTitle: string;
  signatureImageUrl: string;

  // Notes & Legal
  termsAndConditions: string;
  footerNote: string;
}

interface InvoiceThemeState {
  themeConfig: InvoiceThemeConfig;
  updateThemeConfig: (updates: Partial<InvoiceThemeConfig>) => void;
  resetToDefault: () => void;
}

export const defaultThemeConfig: InvoiceThemeConfig = {
  companyName: 'SIGNAL Advertising Experts',
  tagline: 'Design • Print • Signage • Commercial Branding',
  logoUrl: '',
  showLogo: true,
  logoPosition: 'left',
  logoWidth: 140,
  addressLine1: 'Commercial Complex, Main Road, Edappal',
  addressLine2: 'Malappuram Dist, Kerala - 679576',
  phone: '+91 98471 23456',
  email: 'info@signalads.com',
  website: 'www.signalads.com',
  taxId: '32AABCS1234F1Z5',
  panNumber: 'AABCS1234F',

  bankName: 'Federal Bank',
  accountName: 'SIGNAL Advertising Experts',
  accountNumber: '12340200056789',
  ifscCode: 'FDRL0001234',
  upiId: 'signalads@federal',
  showBankDetails: true,
  showUpiQr: true,

  template: 'modern',
  primaryColor: '#a81c1c', // Crimson brand color
  accentColor: '#f97316',
  fontFamily: 'sans',
  invoiceTitle: 'TAX INVOICE',

  showTaxDetails: true,
  showShippingAddress: true,
  showPaymentHistory: true,
  showSignature: true,
  signatureTitle: 'Authorized Signatory',
  signatureImageUrl: '',

  termsAndConditions: '1. Goods / services once supplied are subject to warranty terms.\n2. Payment is requested within 15 days of invoice date.\n3. Interest @ 18% p.a. will be levied on overdue payments.\n4. Subject to local jurisdiction only.',
  footerNote: 'Thank you for choosing SIGNAL Advertising Experts! We appreciate your business.',
};

export const useInvoiceThemeStore = create<InvoiceThemeState>()(
  persist(
    (set) => ({
      themeConfig: defaultThemeConfig,
      updateThemeConfig: (updates) =>
        set((state) => ({
          themeConfig: { ...state.themeConfig, ...updates },
        })),
      resetToDefault: () => set({ themeConfig: defaultThemeConfig }),
    }),
    {
      name: 'bizinvoice_theme_settings_v1',
    }
  )
);

