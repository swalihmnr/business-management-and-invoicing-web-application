import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  Trash2,
  Palette,
  Building2,
  CreditCard,
  FileCheck,
  Check,
  RotateCcw,
  Sparkles,
  Sliders
} from 'lucide-react';
import {
  useInvoiceThemeStore,
  type InvoiceTemplateId,
  type InvoiceFontFamily
} from '../../store/invoiceTheme.store';
import { useLicenseStore } from '../../store/license.store';
import { toast } from 'sonner';

interface InvoiceThemeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const COLOR_PRESETS = [
  { name: 'Crimson Red', hex: '#a81c1c' },
  { name: 'Royal Blue', hex: '#2563eb' },
  { name: 'Emerald Green', hex: '#059669' },
  { name: 'Deep Indigo', hex: '#4f46e5' },
  { name: 'Midnight Slate', hex: '#0f172a' },
  { name: 'Amber Orange', hex: '#d97706' },
  { name: 'Rose Pink', hex: '#e11d48' },
  { name: 'Teal Cyan', hex: '#0d9488' },
];

const TEMPLATES: { id: InvoiceTemplateId; label: string; desc: string }[] = [
  {
    id: 'modern',
    label: 'Modern Clean',
    desc: 'Contemporary style with subtle accent highlights and clean cards.',
  },
  {
    id: 'classic',
    label: 'Classic Business',
    desc: 'Traditional formal invoice with framed tables and boxed addresses.',
  },
  {
    id: 'bold_crimson',
    label: 'Bold Header Banner',
    desc: 'High-impact full-bleed brand header with high-contrast text.',
  },
  {
    id: 'minimal',
    label: 'Minimalist Monochrome',
    desc: 'Sleek, elegant spacing with sharp black & white accents.',
  },
  {
    id: 'compact',
    label: 'Compact POS / Fast',
    desc: 'Space-saving layout designed for single-page and receipt billing.',
  },
];

export const InvoiceThemeModal: React.FC<InvoiceThemeModalProps> = ({ isOpen, onClose }) => {
  const { themeConfig, updateThemeConfig, resetToDefault } = useInvoiceThemeStore();
  const hasCustomTemplates = useLicenseStore((s) => s.hasFeature('customTemplates'));
  const [activeTab, setActiveTab] = useState<'branding' | 'styling' | 'banking' | 'options'>('branding');
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload a valid image file (PNG, JPG, SVG, WebP)');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Logo file size must be less than 2MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateThemeConfig({ logoUrl: reader.result, showLogo: true });
        toast.success('Company logo uploaded successfully!');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    updateThemeConfig({ logoUrl: '' });
    if (fileInputRef.current) fileInputRef.current.value = '';
    toast.info('Company logo removed');
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0.45rem 0.65rem',
    fontSize: '0.82rem',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-medium)',
    background: 'var(--bg-app)',
    color: 'var(--text-primary)',
    outline: 'none',
  };

  const labelStyle: React.CSSProperties = {
    fontSize: '0.75rem',
    fontWeight: 600,
    color: 'var(--text-secondary)',
    marginBottom: '0.25rem',
    display: 'block',
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '920px',
          maxHeight: '92vh',
          background: 'var(--bg-surface)',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--border-medium)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.45)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'modalSlideIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '0.85rem 1.25rem',
            background: 'var(--bg-card)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: '8px',
                background: `linear-gradient(135deg, ${themeConfig.primaryColor}, var(--primary-600))`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <Sparkles size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                Customize Invoice Theme & Branding
              </h2>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
                Personalize your company logo, template design, brand colors, bank details, and print layout
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={() => {
                resetToDefault();
                toast.info('Invoice theme reset to default settings');
              }}
              title="Reset to default theme"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
                padding: '0.35rem 0.65rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                background: 'transparent',
                cursor: 'pointer',
              }}
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                padding: '4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-app)',
            padding: '0 1rem',
            gap: '0.5rem',
            overflowX: 'auto',
          }}
        >
          {[
            { id: 'branding', label: 'Logo & Company Profile', icon: Building2 },
            { id: 'styling', label: 'Theme, Template & Colors', icon: Palette },
            { id: 'banking', label: 'Banking & UPI QR Code', icon: CreditCard },
            { id: 'options', label: 'Terms & Layout Options', icon: Sliders },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.65rem 0.9rem',
                  fontSize: '0.8rem',
                  fontWeight: isActive ? 700 : 500,
                  color: isActive ? themeConfig.primaryColor : 'var(--text-secondary)',
                  borderBottom: isActive ? `2px solid ${themeConfig.primaryColor}` : '2px solid transparent',
                  background: 'transparent',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Modal Body / Tab Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem' }}>
          {/* TAB 1: LOGO & BRANDING */}
          {activeTab === 'branding' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Logo Upload Card */}
              <div
                style={{
                  padding: '1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-card)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                  <label style={{ ...labelStyle, fontSize: '0.82rem', fontWeight: 700, margin: 0 }}>
                    Company Logo on Invoices
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={themeConfig.showLogo}
                      onChange={(e) => updateThemeConfig({ showLogo: e.target.checked })}
                    />
                    <span>Show Logo on Invoice</span>
                  </label>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
                  {/* Logo Preview Box */}
                  <div
                    style={{
                      width: 140,
                      height: 90,
                      borderRadius: 'var(--radius-md)',
                      border: '2px dashed var(--border-medium)',
                      background: 'var(--bg-app)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      position: 'relative',
                      overflow: 'hidden',
                      padding: '4px',
                    }}
                  >
                    {themeConfig.logoUrl ? (
                      <img
                        src={themeConfig.logoUrl}
                        alt="Company Logo Preview"
                        style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                      />
                    ) : (
                      <div style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                        <Upload size={22} style={{ margin: '0 auto 4px auto', opacity: 0.6 }} />
                        <span style={{ fontSize: '0.68rem', display: 'block' }}>No Logo Uploaded</span>
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', flex: 1, minWidth: '220px' }}>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <input
                        type="file"
                        ref={fileInputRef}
                        accept="image/png, image/jpeg, image/svg+xml, image/webp"
                        style={{ display: 'none' }}
                        onChange={handleLogoUpload}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.45rem 0.85rem',
                          borderRadius: 'var(--radius-sm)',
                          background: `color-mix(in srgb, ${themeConfig.primaryColor} 15%, var(--bg-card))`,
                          color: themeConfig.primaryColor,
                          border: `1px solid ${themeConfig.primaryColor}`,
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Upload size={14} />
                        <span>Upload Logo File (PNG, JPG, SVG)</span>
                      </button>

                      {themeConfig.logoUrl && (
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            padding: '0.45rem 0.75rem',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-app)',
                            color: 'var(--danger)',
                            border: '1px solid var(--border-medium)',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={13} />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginTop: '0.25rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Alignment:</span>
                        {(['left', 'center', 'right'] as const).map((pos) => (
                          <button
                            key={pos}
                            type="button"
                            onClick={() => updateThemeConfig({ logoPosition: pos })}
                            style={{
                              padding: '2px 8px',
                              fontSize: '0.7rem',
                              textTransform: 'capitalize',
                              borderRadius: '4px',
                              border: themeConfig.logoPosition === pos ? `1px solid ${themeConfig.primaryColor}` : '1px solid var(--border-subtle)',
                              background: themeConfig.logoPosition === pos ? `color-mix(in srgb, ${themeConfig.primaryColor} 15%, transparent)` : 'transparent',
                              color: themeConfig.logoPosition === pos ? themeConfig.primaryColor : 'var(--text-secondary)',
                              cursor: 'pointer',
                            }}
                          >
                            {pos}
                          </button>
                        ))}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Size:</span>
                        <input
                          type="range"
                          min="80"
                          max="220"
                          step="10"
                          value={themeConfig.logoWidth}
                          onChange={(e) => updateThemeConfig({ logoWidth: parseInt(e.target.value) })}
                          style={{ width: '80px', accentColor: themeConfig.primaryColor }}
                        />
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{themeConfig.logoWidth}px</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Company Profile Details */}
              <div
                style={{
                  padding: '1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.85rem',
                }}
              >
                <h3 style={{ fontSize: '0.85rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                  Company Legal & Contact Details
                </h3>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
                  <div>
                    <label style={labelStyle}>Company / Business Name</label>
                    <input
                      type="text"
                      value={themeConfig.companyName}
                      onChange={(e) => updateThemeConfig({ companyName: e.target.value })}
                      style={inputStyle}
                      placeholder="e.g. SIGNAL Advertising Experts"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Tagline / Business Description</label>
                    <input
                      type="text"
                      value={themeConfig.tagline}
                      onChange={(e) => updateThemeConfig({ tagline: e.target.value })}
                      style={inputStyle}
                      placeholder="e.g. Design • Print • Signage • Branding"
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <label style={labelStyle}>Address Line 1</label>
                    <input
                      type="text"
                      value={themeConfig.addressLine1}
                      onChange={(e) => updateThemeConfig({ addressLine1: e.target.value })}
                      style={inputStyle}
                      placeholder="Street address / commercial building"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Address Line 2 (City, State, PIN)</label>
                    <input
                      type="text"
                      value={themeConfig.addressLine2}
                      onChange={(e) => updateThemeConfig({ addressLine2: e.target.value })}
                      style={inputStyle}
                      placeholder="City, State - PIN code"
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                  <div>
                    <label style={labelStyle}>Phone Number</label>
                    <input
                      type="text"
                      value={themeConfig.phone}
                      onChange={(e) => updateThemeConfig({ phone: e.target.value })}
                      style={inputStyle}
                      placeholder="+91 98471 23456"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Email Address</label>
                    <input
                      type="email"
                      value={themeConfig.email}
                      onChange={(e) => updateThemeConfig({ email: e.target.value })}
                      style={inputStyle}
                      placeholder="billing@signalads.com"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>GSTIN / Tax ID</label>
                    <input
                      type="text"
                      value={themeConfig.taxId}
                      onChange={(e) => updateThemeConfig({ taxId: e.target.value })}
                      style={inputStyle}
                      placeholder="32AABCS1234F1Z5"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>PAN / Business Registration</label>
                    <input
                      type="text"
                      value={themeConfig.panNumber}
                      onChange={(e) => updateThemeConfig({ panNumber: e.target.value })}
                      style={inputStyle}
                      placeholder="AABCS1234F"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: TEMPLATE & COLORS */}
          {activeTab === 'styling' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Template Style Selector */}
              <div>
                <label style={{ ...labelStyle, fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.65rem' }}>
                  Select Invoice Template Design
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
                  {TEMPLATES.map((tmpl) => {
                    const isSelected = themeConfig.template === tmpl.id;
                    const locked = tmpl.id !== 'modern' && !hasCustomTemplates;
                    return (
                      <div
                        key={tmpl.id}
                        onClick={() => {
                          if (locked) {
                            toast.info('Custom invoice templates require Pro or Business plan.');
                            return;
                          }
                          updateThemeConfig({ template: tmpl.id });
                        }}
                        style={{
                          padding: '0.85rem',
                          borderRadius: 'var(--radius-md)',
                          border: isSelected ? `2px solid ${themeConfig.primaryColor}` : '1px solid var(--border-medium)',
                          background: isSelected ? `color-mix(in srgb, ${themeConfig.primaryColor} 8%, var(--bg-card))` : 'var(--bg-card)',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.35rem',
                          position: 'relative',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                            {tmpl.label}
                          </span>
                          {isSelected && (
                            <div
                              style={{
                                width: 18,
                                height: 18,
                                borderRadius: '50%',
                                background: themeConfig.primaryColor,
                                color: '#fff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Check size={11} />
                            </div>
                          )}
                        </div>
                        <p style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.35 }}>
                          {tmpl.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Color Presets */}
              <div
                style={{
                  padding: '1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-card)',
                }}
              >
                <label style={{ ...labelStyle, fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.65rem' }}>
                  Primary Brand & Accent Color
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                  {COLOR_PRESETS.map((color) => {
                    const isSelected = themeConfig.primaryColor.toLowerCase() === color.hex.toLowerCase();
                    return (
                      <button
                        key={color.hex}
                        type="button"
                        onClick={() => updateThemeConfig({ primaryColor: color.hex })}
                        title={color.name}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: '8px',
                          background: color.hex,
                          border: isSelected ? '3px solid #ffffff' : '2px solid transparent',
                          boxShadow: isSelected ? '0 0 0 2px var(--text-primary)' : 'none',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#ffffff',
                          transition: 'transform 0.1s ease',
                        }}
                      >
                        {isSelected && <Check size={14} />}
                      </button>
                    );
                  })}

                  {/* Custom Hex Color Picker */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginLeft: '0.5rem' }}>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Custom:</span>
                    <input
                      type="color"
                      value={themeConfig.primaryColor}
                      onChange={(e) => updateThemeConfig({ primaryColor: e.target.value })}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: '6px',
                        border: '1px solid var(--border-medium)',
                        cursor: 'pointer',
                        padding: 0,
                        background: 'transparent',
                      }}
                    />
                    <input
                      type="text"
                      value={themeConfig.primaryColor}
                      onChange={(e) => updateThemeConfig({ primaryColor: e.target.value })}
                      style={{ ...inputStyle, width: '85px', textAlign: 'center', fontFamily: 'monospace' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={labelStyle}>Document Header Title</label>
                    <input
                      type="text"
                      value={themeConfig.invoiceTitle}
                      onChange={(e) => updateThemeConfig({ invoiceTitle: e.target.value })}
                      style={inputStyle}
                      placeholder="TAX INVOICE / BILL OF SUPPLY"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Typography Font Style</label>
                    <select
                      value={themeConfig.fontFamily}
                      onChange={(e) => updateThemeConfig({ fontFamily: e.target.value as InvoiceFontFamily })}
                      style={inputStyle}
                    >
                      <option value="sans">Modern Clean (Sans-Serif)</option>
                      <option value="serif">Classic Editorial (Serif)</option>
                      <option value="mono">Technical / Accounting (Monospace)</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: BANKING & UPI */}
          {activeTab === 'banking' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div
                style={{
                  padding: '1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.85rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <h3 style={{ fontSize: '0.85rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                    Bank Settlement & Payment Instructions
                  </h3>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={themeConfig.showBankDetails}
                      onChange={(e) => updateThemeConfig({ showBankDetails: e.target.checked })}
                    />
                    <span>Show Bank Details on Invoice</span>
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
                  <div>
                    <label style={labelStyle}>Bank Name</label>
                    <input
                      type="text"
                      value={themeConfig.bankName}
                      onChange={(e) => updateThemeConfig({ bankName: e.target.value })}
                      style={inputStyle}
                      placeholder="e.g. State Bank of India"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Account Beneficiary Name</label>
                    <input
                      type="text"
                      value={themeConfig.accountName}
                      onChange={(e) => updateThemeConfig({ accountName: e.target.value })}
                      style={inputStyle}
                      placeholder="e.g. SIGNAL Advertising Experts"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Account Number</label>
                    <input
                      type="text"
                      value={themeConfig.accountNumber}
                      onChange={(e) => updateThemeConfig({ accountNumber: e.target.value })}
                      style={inputStyle}
                      placeholder="e.g. 12340200056789"
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>IFSC / SWIFT Code</label>
                    <input
                      type="text"
                      value={themeConfig.ifscCode}
                      onChange={(e) => updateThemeConfig({ ifscCode: e.target.value })}
                      style={inputStyle}
                      placeholder="e.g. SBIN0001234"
                    />
                  </div>
                </div>

                {/* UPI QR Code Section */}
                <div
                  style={{
                    marginTop: '0.5rem',
                    padding: '0.85rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-app)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: 1, minWidth: '220px' }}>
                    <label style={labelStyle}>UPI ID / VPA for Direct QR Code Payment</label>
                    <input
                      type="text"
                      value={themeConfig.upiId}
                      onChange={(e) => updateThemeConfig({ upiId: e.target.value })}
                      style={inputStyle}
                      placeholder="e.g. business@okaxis or your-upi@bank"
                    />
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.25rem', display: 'block' }}>
                      A scan-to-pay QR code will be generated on printed invoices for instant mobile payment!
                    </span>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={themeConfig.showUpiQr}
                      onChange={(e) => updateThemeConfig({ showUpiQr: e.target.checked })}
                    />
                    <span>Print Scan-to-Pay QR Code</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: OPTIONS & LEGAL */}
          {activeTab === 'options' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Toggles */}
              <div
                style={{
                  padding: '1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-card)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '0.85rem',
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={themeConfig.showShippingAddress}
                    onChange={(e) => updateThemeConfig({ showShippingAddress: e.target.checked })}
                  />
                  <span>Show Dispatch / Shipping Details</span>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={themeConfig.showPaymentHistory}
                    onChange={(e) => updateThemeConfig({ showPaymentHistory: e.target.checked })}
                  />
                  <span>Show Payment Receipts Log</span>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={themeConfig.showTaxDetails}
                    onChange={(e) => updateThemeConfig({ showTaxDetails: e.target.checked })}
                  />
                  <span>Show Tax Breakdown & GST Rates</span>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={themeConfig.showSignature}
                    onChange={(e) => updateThemeConfig({ showSignature: e.target.checked })}
                  />
                  <span>Show Authorized Signatory Box</span>
                </label>
              </div>

              {/* Signatory & Notes */}
              <div
                style={{
                  padding: '1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.85rem',
                }}
              >
                <div>
                  <label style={labelStyle}>Authorized Signatory Title</label>
                  <input
                    type="text"
                    value={themeConfig.signatureTitle}
                    onChange={(e) => updateThemeConfig({ signatureTitle: e.target.value })}
                    style={inputStyle}
                    placeholder="e.g. For SIGNAL Advertising Experts (Authorized Signatory)"
                  />
                </div>

                <div>
                  <label style={labelStyle}>Terms & Conditions (Printed at Bottom)</label>
                  <textarea
                    rows={3}
                    value={themeConfig.termsAndConditions}
                    onChange={(e) => updateThemeConfig({ termsAndConditions: e.target.value })}
                    style={{ ...inputStyle, resize: 'vertical' }}
                    placeholder="Invoice terms, warranty conditions, payment due policies..."
                  />
                </div>

                <div>
                  <label style={labelStyle}>Footer Closing Note / Greeting</label>
                  <input
                    type="text"
                    value={themeConfig.footerNote}
                    onChange={(e) => updateThemeConfig({ footerNote: e.target.value })}
                    style={inputStyle}
                    placeholder="e.g. Thank you for your business!"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: '0.85rem 1.25rem',
            background: 'var(--bg-card)',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Changes apply instantly to all invoice printouts and PDFs.
          </span>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.45rem 1.25rem',
                borderRadius: 'var(--radius-md)',
                background: `linear-gradient(135deg, ${themeConfig.primaryColor}, var(--primary-600))`,
                color: '#ffffff',
                border: 'none',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)',
              }}
            >
              <FileCheck size={15} />
              <span>Save & Apply Theme</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
