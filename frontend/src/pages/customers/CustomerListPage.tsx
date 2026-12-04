import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { useCustomerStore } from '../../store/customer.store';
import { useInvoiceStore } from '../../store/invoice.store';
import { Plus, Building2, ChevronRight, Users, Search, Trash2, CheckCircle2, UserCheck, Truck, ArrowRightLeft } from 'lucide-react';
import { toast } from 'sonner';
import { isMeaningfulName, isValidEmail, isValidPhone, isValidGstin } from '../../utils/validation';

export const CustomerListPage: React.FC = () => {
  const navigate = useNavigate();
  const { customers, addCustomer, deleteCustomer } = useCustomerStore();
  const invoices = useInvoiceStore((s) => s.invoices);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CUSTOMER' | 'SUPPLIER'>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [cType, setCType] = useState<'CUSTOMER' | 'SUPPLIER' | 'BOTH'>('CUSTOMER');
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cTax, setCTax] = useState('');
  const [cCity, setCCity] = useState('');
  const [cState, setCState] = useState('');

  const filtered = customers.filter((c) => {
    const contactType = c.type || 'CUSTOMER';
    const matchType =
      typeFilter === 'ALL' ||
      contactType === typeFilter ||
      contactType === 'BOTH';

    const matchSearch =
      !search ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.phone?.includes(search) ||
      c.email?.toLowerCase().includes(search.toLowerCase());

    return matchType && matchSearch;
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = cName.trim();
    if (!isMeaningfulName(trimmedName, 2)) {
      toast.error('Name must be at least 2 characters and contain letters');
      return;
    }
    if (!isValidEmail(cEmail)) {
      toast.error('Please enter a valid email address');
      return;
    }
    if (!isValidPhone(cPhone)) {
      toast.error('Please enter a valid phone number');
      return;
    }
    if (!isValidGstin(cTax)) {
      toast.error('Invalid GSTIN format (expected 15-character GSTIN, e.g. 27AAAAA0000A1Z5)');
      return;
    }
    if (customers.some((c) => c.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      toast.error(`"${trimmedName}" already exists`);
      return;
    }
    try {
      await addCustomer({
        name: trimmedName,
        type: cType,
        phone: cPhone.trim(),
        email: cEmail.trim(),
        taxNumber: cTax.trim().toUpperCase(),
        city: cCity.trim(),
        state: cState.trim(),
      });
      setModalOpen(false);
      setCName(''); setCPhone(''); setCEmail(''); setCTax(''); setCCity(''); setCState('');
      setCType('CUSTOMER');
      toast.success(cType === 'SUPPLIER' ? 'Supplier added!' : 'Customer added!', {
        icon: <CheckCircle2 size={18} color="var(--success)" />,
      });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save contact');
    }
  };

  const getStats = (name: string) => {
    const custInvoices = invoices.filter((inv) => inv.customerName.trim().toLowerCase() === name.trim().toLowerCase());
    return {
      count: custInvoices.length,
      pending: custInvoices.reduce((s, inv) => s + (inv.amountDue || 0), 0),
    };
  };

  const inputStyle: React.CSSProperties = {
    width: '100%', marginTop: '0.3rem', padding: '0.6rem 0.8rem',
    background: 'var(--bg-app)', border: '1px solid var(--border-medium)',
    borderRadius: 'var(--radius-md)', color: 'var(--text-primary)',
    fontSize: '0.875rem', outline: 'none', boxSizing: 'border-box',
  };

  const customerCount = customers.filter((c) => (c.type || 'CUSTOMER') === 'CUSTOMER' || c.type === 'BOTH').length;
  const supplierCount = customers.filter((c) => c.type === 'SUPPLIER' || c.type === 'BOTH').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0 }}>Customers & Suppliers</h1>
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Directory of client accounts and vendor/supplier relationships
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <Button variant="secondary" icon={<ArrowRightLeft size={15} />} onClick={() => navigate('/data-transfer?entity=customers')}>
            Import / Export CSV
          </Button>
          <Button variant="secondary" onClick={() => navigate('/customers')}>← Invoices</Button>
          <Button variant="primary" icon={<Plus size={15} />} onClick={() => setModalOpen(true)}>
            Add Customer / Supplier
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <Card style={{ padding: '0.75rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          {/* Segmented Filter Pills */}
          <div style={{ display: 'inline-flex', background: 'var(--bg-app)', padding: '0.2rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)', gap: '0.2rem' }}>
            <button
              type="button"
              onClick={() => setTypeFilter('ALL')}
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.785rem',
                fontWeight: typeFilter === 'ALL' ? 600 : 500,
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: typeFilter === 'ALL' ? 'var(--bg-card)' : 'transparent',
                color: typeFilter === 'ALL' ? 'var(--text-primary)' : 'var(--text-secondary)',
                cursor: 'pointer',
                boxShadow: typeFilter === 'ALL' ? '0 1px 2px rgba(0,0,0,0.1)' : 'none',
              }}
            >
              All ({customers.length})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('CUSTOMER')}
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.785rem',
                fontWeight: typeFilter === 'CUSTOMER' ? 600 : 500,
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: typeFilter === 'CUSTOMER' ? 'var(--bg-card)' : 'transparent',
                color: typeFilter === 'CUSTOMER' ? 'var(--primary-500)' : 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                boxShadow: typeFilter === 'CUSTOMER' ? '0 1px 2px rgba(0,0,0,0.1)' : 'none',
              }}
            >
              <UserCheck size={13} />
              Customers ({customerCount})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('SUPPLIER')}
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.785rem',
                fontWeight: typeFilter === 'SUPPLIER' ? 600 : 500,
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: typeFilter === 'SUPPLIER' ? 'var(--bg-card)' : 'transparent',
                color: typeFilter === 'SUPPLIER' ? 'var(--warning)' : 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                boxShadow: typeFilter === 'SUPPLIER' ? '0 1px 2px rgba(0,0,0,0.1)' : 'none',
              }}
            >
              <Truck size={13} />
              Suppliers ({supplierCount})
            </button>
          </div>

          <div style={{ position: 'relative', flex: 1, minWidth: 200, maxWidth: 350 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, phone, or email..." style={{ ...inputStyle, marginTop: 0, paddingLeft: '2rem' }} />
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Card>
          <div style={{ textAlign: 'center', padding: '3rem 1rem' }}>
            <Users size={48} color="var(--text-muted)" style={{ marginBottom: '1rem' }} />
            <h3>No contacts found matching filter</h3>
            <Button variant="secondary" icon={<Plus size={16} />} onClick={() => setModalOpen(true)} style={{ marginTop: '1rem' }}>Add Contact</Button>
          </div>
        </Card>
      ) : (
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: 'var(--bg-app)', borderBottom: '2px solid var(--border-subtle)', color: 'var(--text-secondary)', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <th style={{ padding: '0.8rem 0.75rem' }}>Name</th>
                  <th style={{ padding: '0.8rem 0.75rem' }}>Type</th>
                  <th style={{ padding: '0.8rem 0.75rem' }}>Phone</th>
                  <th style={{ padding: '0.8rem 0.75rem' }}>Email</th>
                  <th style={{ padding: '0.8rem 0.75rem' }}>GST / Tax ID</th>
                  <th style={{ padding: '0.8rem 0.75rem', textAlign: 'center' }}>Invoices</th>
                  <th style={{ padding: '0.8rem 0.75rem', textAlign: 'right' }}>Outstanding</th>
                  <th style={{ padding: '0.8rem 0.5rem', textAlign: 'center', width: 80 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c, idx) => {
                  const { count, pending } = getStats(c.name);
                  const isSupplier = c.type === 'SUPPLIER';
                  const isBoth = c.type === 'BOTH';

                  return (
                    <tr
                      key={c.id}
                      style={{ borderBottom: '1px solid var(--border-subtle)', background: idx % 2 === 0 ? 'transparent' : 'color-mix(in srgb, var(--text-primary) 2%, transparent)', transition: 'background 0.12s' }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'color-mix(in srgb, var(--primary-500) 6%, transparent)'; }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = idx % 2 === 0 ? 'transparent' : 'color-mix(in srgb, var(--text-primary) 2%, transparent)'; }}
                    >
                      <td style={{ padding: '0.85rem 0.75rem', cursor: 'pointer' }} onClick={() => navigate(`/customers/${c.id}`)}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <div style={{ width: 32, height: 32, borderRadius: '50%', background: isSupplier ? 'linear-gradient(135deg, #f59e0b, #d97706)' : 'linear-gradient(135deg, var(--primary-500), var(--primary-400))', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            {isSupplier ? <Truck size={14} color="#fff" /> : <Building2 size={14} color="#fff" />}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{c.name}</div>
                            {c.city && <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>{c.city}{c.state ? `, ${c.state}` : ''}</div>}
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '0.85rem 0.75rem' }}>
                        {isBoth ? (
                          <Badge variant="primary">Customer & Supplier</Badge>
                        ) : isSupplier ? (
                          <Badge variant="warning">Supplier</Badge>
                        ) : (
                          <Badge variant="neutral">Customer</Badge>
                        )}
                      </td>
                      <td style={{ padding: '0.85rem 0.75rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{c.phone || '—'}</td>
                      <td style={{ padding: '0.85rem 0.75rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{c.email || '—'}</td>
                      <td style={{ padding: '0.85rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.82rem', fontFamily: 'monospace' }}>{c.taxNumber || '—'}</td>
                      <td style={{ padding: '0.85rem 0.75rem', textAlign: 'center' }}>
                        <span style={{ display: 'inline-block', minWidth: 28, padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 600, background: count > 0 ? 'color-mix(in srgb, var(--primary-500) 12%, transparent)' : 'var(--bg-app)', color: count > 0 ? 'var(--primary-400)' : 'var(--text-muted)', border: '1px solid', borderColor: count > 0 ? 'color-mix(in srgb, var(--primary-500) 25%, transparent)' : 'var(--border-subtle)' }}>
                          {count}
                        </span>
                      </td>
                      <td style={{ padding: '0.85rem 0.75rem', textAlign: 'right', fontWeight: 700 }}>
                        <span style={{ color: pending > 0 ? 'var(--danger)' : 'var(--success)' }}>
                          ₹{pending.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </td>
                      <td style={{ padding: '0.85rem 0.5rem', textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '0.35rem', justifyContent: 'center' }}>
                          <button onClick={() => navigate(`/customers/${c.id}`)} title="View" style={{ padding: '0.38rem', borderRadius: 'var(--radius-sm)', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                            <ChevronRight size={13} />
                          </button>
                          <button onClick={() => { if (window.confirm(`Delete ${c.name}?`)) { deleteCustomer(c.id); toast.success('Removed successfully'); } }} title="Delete" style={{ padding: '0.38rem', borderRadius: 'var(--radius-sm)', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)', color: 'var(--danger)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '0.75rem 1rem', borderTop: '1px solid var(--border-subtle)', fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'right' }}>
            {filtered.length} contact{filtered.length !== 1 ? 's' : ''}
          </div>
        </Card>
      )}

      {/* Add Contact Modal */}
      {modalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-lg)', padding: '1.75rem', width: '100%', maxWidth: 480, boxShadow: 'var(--shadow-lg)' }}>
            <h2 style={{ margin: '0 0 1.25rem' }}>Add Contact</h2>
            <form onSubmit={handleAdd} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div>
                <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>
                  Relationship Type *
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                  {(['CUSTOMER', 'SUPPLIER', 'BOTH'] as const).map((t) => {
                    const active = cType === t;
                    const labels = {
                      CUSTOMER: 'Customer',
                      SUPPLIER: 'Supplier',
                      BOTH: 'Both',
                    };
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setCType(t)}
                        style={{
                          padding: '0.45rem 0.5rem',
                          borderRadius: 'var(--radius-md)',
                          fontSize: '0.8rem',
                          fontWeight: active ? 600 : 500,
                          border: active ? '1px solid var(--primary-500)' : '1px solid var(--border-medium)',
                          background: active ? 'color-mix(in srgb, var(--primary-500) 12%, var(--bg-card))' : 'var(--bg-app)',
                          color: active ? 'var(--primary-400)' : 'var(--text-secondary)',
                          cursor: 'pointer',
                        }}
                      >
                        {labels[t]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>Name / Company Name *</label>
                <input required type="text" placeholder="e.g. Malabar Traders" value={cName} onChange={(e) => setCName(e.target.value)} style={inputStyle} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                {[['Phone', cPhone, setCPhone, '+91 98765 00000'], ['GST / Tax No.', cTax, setCTax, '27AAAAA0000A1Z5'], ['City', cCity, setCCity, 'Mumbai'], ['State', cState, setCState, 'Maharashtra']].map(([label, val, setFn, ph]) => (
                  <div key={label as string}>
                    <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{label as string}</label>
                    <input type="text" placeholder={ph as string} value={val as string} onChange={(e) => (setFn as Function)(e.target.value)} style={inputStyle} />
                  </div>
                ))}
              </div>

              <div>
                <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>Email</label>
                <input type="email" placeholder="billing@company.com" value={cEmail} onChange={(e) => setCEmail(e.target.value)} style={inputStyle} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.25rem' }}>
                <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
                <Button type="submit" variant="primary">Save Contact</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
