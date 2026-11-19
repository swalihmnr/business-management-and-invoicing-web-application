import React, { useState } from 'react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { CheckCircle2, Building2, Palette, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useInvoiceThemeStore } from '../../store/invoiceTheme.store';
import { InvoiceThemeModal } from '../../components/invoices/InvoiceThemeModal';

export const SettingsPage: React.FC = () => {
  const { themeConfig, updateThemeConfig } = useInvoiceThemeStore();
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);

  const [businessName, setBusinessName] = useState(themeConfig.companyName);
  const [tagline, setTagline] = useState(themeConfig.tagline);
  const [taxNumber, setTaxNumber] = useState(themeConfig.taxId);
  const [phone, setPhone] = useState(themeConfig.phone);
  const [email, setEmail] = useState(themeConfig.email);
  const [address1, setAddress1] = useState(themeConfig.addressLine1);
  const [address2, setAddress2] = useState(themeConfig.addressLine2);
  const [invoicePrefix, setInvoicePrefix] = useState('INV');

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateThemeConfig({
      companyName: businessName,
      tagline,
      taxId: taxNumber,
      phone,
      email,
      addressLine1: address1,
      addressLine2: address2,
    });
    toast.success('Business settings and invoice profile saved successfully!', {
      description: `Company: ${businessName} • Tax ID: ${taxNumber}`,
      icon: <CheckCircle2 size={18} color="var(--success)" />,
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '880px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1>Business & System Settings</h1>
          <p>Configure company profile, invoice themes, logos, bank details, and numbering</p>
        </div>

        <button
          type="button"
          onClick={() => setIsThemeModalOpen(true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            padding: '0.55rem 1.15rem',
            borderRadius: 'var(--radius-md)',
            background: `linear-gradient(135deg, ${themeConfig.primaryColor}, var(--primary-600))`,
            color: '#ffffff',
            border: 'none',
            fontSize: '0.85rem',
            fontWeight: 700,
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.2)',
          }}
        >
          <Palette size={16} />
          <span>Customize Invoice Theme & Logo</span>
        </button>
      </div>

      {/* Quick Theme Preview Banner */}
      <div
        style={{
          padding: '1.15rem 1.5rem',
          borderRadius: 'var(--radius-lg)',
          background: `color-mix(in srgb, ${themeConfig.primaryColor} 10%, var(--bg-card))`,
          border: `1px solid color-mix(in srgb, ${themeConfig.primaryColor} 30%, var(--border-medium))`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {themeConfig.logoUrl ? (
            <img
              src={themeConfig.logoUrl}
              alt="Logo"
              style={{ width: 48, height: 48, objectFit: 'contain', borderRadius: '6px', background: '#fff', padding: '2px' }}
            />
          ) : (
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: '8px',
                background: themeConfig.primaryColor,
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Sparkles size={22} />
            </div>
          )}

          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
              Active Invoice Theme: <span style={{ color: themeConfig.primaryColor, textTransform: 'capitalize' }}>{themeConfig.template.replace('_', ' ')}</span>
            </h3>
            <p style={{ margin: '2px 0 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Primary Color: <strong>{themeConfig.primaryColor}</strong> • Bank Details: <strong>{themeConfig.showBankDetails ? 'Enabled' : 'Hidden'}</strong> • UPI QR: <strong>{themeConfig.showUpiQr ? 'Enabled' : 'Disabled'}</strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsThemeModalOpen(true)}
          style={{
            padding: '0.45rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-medium)',
            color: 'var(--text-primary)',
            fontSize: '0.8rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Change Theme & Logo
        </button>
      </div>

      <Card title="Business Profile & Invoice Details">
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Company / Business Name</label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                required
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.55rem 0.8rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Tagline / Commercial Slogan</label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="e.g. Design • Print • Signage • Branding"
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.55rem 0.8rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>GSTIN / Tax Number</label>
              <input
                type="text"
                placeholder="32AABCS1234F1Z5"
                value={taxNumber}
                onChange={(e) => setTaxNumber(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.55rem 0.8rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Invoice Prefix</label>
              <input
                type="text"
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                required
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.55rem 0.8rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Business Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.55rem 0.8rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Official Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.55rem 0.8rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Address Line 1</label>
              <input
                type="text"
                value={address1}
                onChange={(e) => setAddress1(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.55rem 0.8rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Address Line 2 (City, State, PIN)</label>
              <input
                type="text"
                value={address2}
                onChange={(e) => setAddress2(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.55rem 0.8rem',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                }}
              />
            </div>
          </div>

          <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.75rem' }}>
            <Button type="submit" variant="primary" icon={<Building2 size={16} />}>
              Save Business Profile
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<Palette size={16} />}
              onClick={() => setIsThemeModalOpen(true)}
            >
              Configure Theme & Upload Logo
            </Button>
          </div>
        </form>
      </Card>

      <InvoiceThemeModal
        isOpen={isThemeModalOpen}
        onClose={() => {
          setIsThemeModalOpen(false);
          setBusinessName(themeConfig.companyName);
          setTagline(themeConfig.tagline);
          setTaxNumber(themeConfig.taxId);
          setPhone(themeConfig.phone);
          setEmail(themeConfig.email);
          setAddress1(themeConfig.addressLine1);
          setAddress2(themeConfig.addressLine2);
        }}
      />
    </div>
  );
};
