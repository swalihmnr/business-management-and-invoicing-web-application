import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { InvoiceDocument } from '../../components/invoices/InvoiceDocument';
import { RecordPaymentModal } from '../../components/invoices/RecordPaymentModal';
import { useCustomerStore } from '../../store/customer.store';
import { useInvoiceStore, type InvoiceRecord } from '../../store/invoice.store';
import {
  ArrowLeft,
  User,
  Phone,
  Mail,
  Hash,
  MapPin,
  Receipt,
  Eye,
  CreditCard,
  TrendingUp,
  Clock,
  CheckCircle2,
  AlertCircle,
  Plus,
  Building2,
  Truck,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';

const statCard = (
  icon: React.ReactNode,
  label: string,
  value: string,
  color: string,
  bg: string
) => (
  <div
    style={{
      background: 'var(--bg-card)',
      border: '1px solid var(--border-subtle)',
      borderRadius: 'var(--radius-lg)',
      padding: '1.25rem 1.5rem',
      display: 'flex',
      alignItems: 'center',
      gap: '1rem',
      flex: 1,
      minWidth: '180px',
    }}
  >
    <div
      style={{
        width: 44,
        height: 44,
        borderRadius: '50%',
        background: bg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {React.cloneElement(icon as React.ReactElement<any>, { size: 20, color })}
    </div>
    <div>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.2rem' }}>{label}</div>
      <div style={{ fontSize: '1.25rem', fontWeight: 700, color }}>{value}</div>
    </div>
  </div>
);

export const CustomerDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { getCustomer, updateCustomer } = useCustomerStore();
  const customer = getCustomer(id!);
  const invoices = useInvoiceStore((s) => s.invoices);

  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRecord | null>(null);
  const [paymentInvoice, setPaymentInvoice] = useState<InvoiceRecord | null>(null);

  if (!customer) {
    return (
      <div style={{ textAlign: 'center', padding: '4rem 1rem' }}>
        <User size={48} color="var(--text-muted)" style={{ marginBottom: '1rem' }} />
        <h2>Customer not found</h2>
        <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem', marginBottom: '1.5rem' }}>
          This customer may have been removed.
        </p>
        <Button variant="secondary" icon={<ArrowLeft size={16} />} onClick={() => navigate('/customers')}>
          Back to Customers
        </Button>
      </div>
    );
  }

  const contactType = customer.type || 'CUSTOMER';
  const isSupplier = contactType === 'SUPPLIER';
  const isBoth = contactType === 'BOTH';

  const handleTypeChange = (newType: 'CUSTOMER' | 'SUPPLIER' | 'BOTH') => {
    updateCustomer(customer.id, { type: newType });
    toast.success(`Contact type updated to ${newType === 'BOTH' ? 'Customer & Supplier' : newType}`);
  };

  // Filter invoices belonging to this customer (by name match — store is local)
  const customerInvoices = invoices.filter(
    (inv) => inv.customerName.trim().toLowerCase() === customer.name.trim().toLowerCase()
  );

  const totalBilled = customerInvoices.reduce((s, inv) => s + inv.totalAmount, 0);
  const totalPaid = customerInvoices.reduce((s, inv) => s + (inv.amountPaid || 0), 0);
  const totalPending = customerInvoices.reduce((s, inv) => s + (inv.amountDue || 0), 0);
  const pendingCount = customerInvoices.filter((inv) => inv.status !== 'PAID').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>

      {/* ── Header ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <button
          onClick={() => navigate('/customers')}
          style={{
            display: 'flex', alignItems: 'center', gap: '0.4rem',
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--text-secondary)', fontSize: '0.9rem', padding: '0.4rem 0.6rem',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <ArrowLeft size={16} /> Back
        </button>

        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div
              style={{
                width: 44, height: 44, borderRadius: '50%',
                background: isSupplier
                  ? 'linear-gradient(135deg, #f59e0b, #d97706)'
                  : isBoth
                  ? 'linear-gradient(135deg, #8b5cf6, #6366f1)'
                  : 'linear-gradient(135deg, var(--primary-500), var(--primary-400))',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}
            >
              {isSupplier ? <Truck size={22} color="#fff" /> : <Building2 size={22} color="#fff" />}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, lineHeight: 1.1 }}>{customer.name}</h1>
                {isBoth ? (
                  <Badge variant="primary">Customer & Supplier</Badge>
                ) : isSupplier ? (
                  <Badge variant="warning">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Truck size={12} /> Supplier
                    </span>
                  </Badge>
                ) : (
                  <Badge variant="secondary">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <UserCheck size={12} /> Customer
                    </span>
                  </Badge>
                )}

                {/* Quick Type Switcher */}
                <select
                  value={contactType}
                  onChange={(e) => handleTypeChange(e.target.value as 'CUSTOMER' | 'SUPPLIER' | 'BOTH')}
                  title="Change contact relationship type"
                  style={{
                    fontSize: '0.75rem',
                    padding: '0.2rem 0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-medium)',
                    background: 'var(--bg-app)',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  <option value="CUSTOMER">Role: Customer</option>
                  <option value="SUPPLIER">Role: Supplier</option>
                  <option value="BOTH">Role: Both (Customer & Supplier)</option>
                </select>
              </div>
              {customer.city && (
                <p style={{ margin: '0.2rem 0 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  {customer.city}{customer.state ? `, ${customer.state}` : ''}
                </p>
              )}
            </div>
          </div>
        </div>

        <Button
          variant="primary"
          icon={<Plus size={16} />}
          onClick={() => navigate('/invoices/new')}
        >
          New Invoice
        </Button>
      </div>

      {/* ── Summary Stats ── */}
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        {statCard(
          <TrendingUp />, 'Total Billed', `₹${totalBilled.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
          'var(--primary-500)', 'color-mix(in srgb, var(--primary-500) 12%, transparent)'
        )}
        {statCard(
          <CheckCircle2 />, 'Total Paid', `₹${totalPaid.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
          'var(--success)', 'color-mix(in srgb, var(--success) 12%, transparent)'
        )}
        {statCard(
          <Clock />, 'Pending Amount', `₹${totalPending.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
          totalPending > 0 ? 'var(--warning)' : 'var(--success)',
          totalPending > 0
            ? 'color-mix(in srgb, var(--warning) 12%, transparent)'
            : 'color-mix(in srgb, var(--success) 12%, transparent)'
        )}
        {statCard(
          <AlertCircle />, 'Open Invoices', String(pendingCount),
          pendingCount > 0 ? 'var(--danger)' : 'var(--success)',
          pendingCount > 0
            ? 'color-mix(in srgb, var(--danger) 12%, transparent)'
            : 'color-mix(in srgb, var(--success) 12%, transparent)'
        )}
      </div>

      {/* ── Details + Invoices ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 320px) 1fr', gap: '1.5rem', alignItems: 'start' }}>

        {/* Contact Info Card */}
        <Card title="Contact Details">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', paddingTop: '0.25rem' }}>
            {[
              { icon: <Phone size={15} />, label: 'Phone', value: customer.phone || '—' },
              { icon: <Mail size={15} />, label: 'Email', value: customer.email || '—' },
              { icon: <Hash size={15} />, label: 'GST / Tax ID', value: customer.taxNumber || '—' },
              {
                icon: <MapPin size={15} />,
                label: 'Address',
                value: [customer.address, customer.city, customer.state].filter(Boolean).join(', ') || '—',
              },
            ].map(({ icon, label, value }) => (
              <div key={label} style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--primary-500)', marginTop: '0.1rem', flexShrink: 0 }}>{icon}</span>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{label}</div>
                  <div style={{ fontSize: '0.9rem', color: 'var(--text-primary)', wordBreak: 'break-all' }}>{value}</div>
                </div>
              </div>
            ))}
            <div style={{ marginTop: '0.25rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Customer since {new Date(customer.createdAt).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' })}
            </div>
          </div>
        </Card>

        {/* Invoices Table */}
        <Card title="Invoice History" action={
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {customerInvoices.length} invoice{customerInvoices.length !== 1 ? 's' : ''}
          </span>
        }>
          {customerInvoices.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
              <Receipt size={40} color="var(--text-muted)" style={{ marginBottom: '0.75rem' }} />
              <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No invoices for this customer yet.</p>
              <Button
                variant="secondary"
                icon={<Plus size={15} />}
                style={{ marginTop: '1rem' }}
                onClick={() => navigate('/invoices/new')}
              >
                Create Invoice
              </Button>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '560px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                    <th style={{ padding: '0.75rem 0.6rem' }}>Invoice #</th>
                    <th style={{ padding: '0.75rem 0.6rem' }}>Date</th>
                    <th style={{ padding: '0.75rem 0.6rem' }}>Due Date</th>
                    <th style={{ padding: '0.75rem 0.6rem' }}>Status</th>
                    <th style={{ padding: '0.75rem 0.6rem', textAlign: 'right' }}>Total</th>
                    <th style={{ padding: '0.75rem 0.6rem', textAlign: 'right' }}>Pending</th>
                    <th style={{ padding: '0.75rem 0.6rem', textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customerInvoices.map((inv) => (
                    <tr key={inv.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '0.8rem 0.6rem' }}>
                        <span
                          onClick={() => setSelectedInvoice(inv)}
                          style={{
                            fontWeight: 700, color: 'var(--primary-500)',
                            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                          }}
                        >
                          <Receipt size={13} /> {inv.invoiceNumber}
                        </span>
                      </td>
                      <td style={{ padding: '0.8rem 0.6rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {inv.invoiceDate}
                      </td>
                      <td style={{ padding: '0.8rem 0.6rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {inv.dueDate}
                      </td>
                      <td style={{ padding: '0.8rem 0.6rem' }}>
                        <Badge
                          variant={
                            inv.status === 'PAID' ? 'success'
                            : inv.status === 'PARTIALLY_PAID' ? 'warning'
                            : 'info'
                          }
                        >
                          {inv.status === 'PARTIALLY_PAID' ? 'PARTIAL' : inv.status}
                        </Badge>
                      </td>
                      <td style={{ padding: '0.8rem 0.6rem', textAlign: 'right', fontWeight: 600, fontSize: '0.9rem' }}>
                        ₹{inv.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ padding: '0.8rem 0.6rem', textAlign: 'right', fontWeight: 700, fontSize: '0.9rem' }}>
                        <span style={{ color: (inv.amountDue || 0) <= 0 ? 'var(--success)' : 'var(--warning)' }}>
                          ₹{(inv.amountDue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </td>
                      <td style={{ padding: '0.8rem 0.6rem', textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '0.35rem', justifyContent: 'center', alignItems: 'center' }}>
                          {inv.status !== 'PAID' && (
                            <button
                              onClick={() => setPaymentInvoice(inv)}
                              title="Record Payment"
                              style={{
                                padding: '0.4rem', borderRadius: 'var(--radius-sm)',
                                background: 'var(--bg-app)', border: '1px solid var(--border-subtle)',
                                color: 'var(--success)', cursor: 'pointer', display: 'flex', alignItems: 'center',
                              }}
                            >
                              <CreditCard size={14} />
                            </button>
                          )}
                          <button
                            onClick={() => setSelectedInvoice(inv)}
                            title="View Invoice"
                            style={{
                              padding: '0.4rem', borderRadius: 'var(--radius-sm)',
                              background: 'var(--bg-app)', border: '1px solid var(--border-subtle)',
                              color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center',
                            }}
                          >
                            <Eye size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Invoice Preview Modal */}
      {selectedInvoice && (
        <Modal
          isOpen={!!selectedInvoice}
          onClose={() => setSelectedInvoice(null)}
          title={`Tax Invoice — ${selectedInvoice.invoiceNumber}`}
          maxWidth="900px"
        >
          <InvoiceDocument
            invoice={selectedInvoice}
            onClose={() => setSelectedInvoice(null)}
            onRecordPayment={() => {
              const current = selectedInvoice;
              setSelectedInvoice(null);
              setPaymentInvoice(current);
            }}
          />
        </Modal>
      )}

      {/* Record Payment Modal */}
      {paymentInvoice && (
        <RecordPaymentModal
          invoice={paymentInvoice}
          isOpen={!!paymentInvoice}
          onClose={() => setPaymentInvoice(null)}
        />
      )}
    </div>
  );
};
