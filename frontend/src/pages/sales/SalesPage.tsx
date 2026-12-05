import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Printer, Edit3, Trash2, ArrowRightLeft
} from 'lucide-react';
import { useInvoiceStore, type InvoiceRecord, type DocumentType } from '../../store/invoice.store';
import { InvoiceWindowModal } from '../../components/invoices/InvoiceWindowModal';
import { RecordPaymentModal } from '../../components/invoices/RecordPaymentModal';
import { InvoicePrintModal } from '../../components/invoices/InvoicePrintModal';
import { useNotificationStore } from '../../store/notification.store';
import { toast } from 'sonner';

type DisplayInvoicesFilter = 'ALL' | 'PAID' | 'UNPAID';

export const SalesPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { invoices, deleteInvoice, fetchInvoices, fetchFullInvoice } = useInvoiceStore();

  /* ── Fetch fresh invoice list on mount ── */
  useEffect(() => {
    fetchInvoices();
  }, []);

  /* ── Reference Filters ── */
  const [search, setSearch] = useState('');
  const [salesperson, setSalesperson] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [displayInvoices, setDisplayInvoices] = useState<DisplayInvoicesFilter>('ALL');

  const [displayTypes, setDisplayTypes] = useState({
    invoice: true,
    returnInvoice: false,
    quotation: false,
    proforma: false,
    creditInvoice: false,
    receipt: false,
  });

  /* ── Selection & Modals ── */
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [invoiceToEdit, setInvoiceToEdit] = useState<InvoiceRecord | null>(null);
  const [newDocumentType, setNewDocumentType] = useState<DocumentType>('INVOICE');
  const [paymentModalInvoice, setPaymentModalInvoice] = useState<InvoiceRecord | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(null);
  const [autoPrintPreview, setAutoPrintPreview] = useState(false);

  // Auto-open modal if URL has ?new=true
  useEffect(() => {
    if (searchParams.get('new') === 'true') {
      setInvoiceToEdit(null);
      setIsInvoiceModalOpen(true);
    }
  }, [searchParams]);

  const { showAlert, showConfirm } = useNotificationStore();

  const handleOpenNewDocument = (docType: DocumentType = 'INVOICE') => {
    setNewDocumentType(docType);
    setInvoiceToEdit(null);
    setIsInvoiceModalOpen(true);
  };

  const handleOpenEditInvoice = async (inv?: InvoiceRecord) => {
    const target = inv || invoices.find((i) => i.id === selectedInvoiceId);
    if (!target) {
      showAlert({
        type: 'warning',
        title: 'No Invoice Selected',
        message: 'Please select an invoice from the list first, then click Edit.',
      });
      return;
    }
    // Fetch the full invoice using the store's fetchFullInvoice which uses mapApiInvoice
    // — this correctly maps ALL fields: customer name, phone, taxId, billing address,
    //   line items, notes, payments — unlike the list endpoint which only returns _count
    try {
      const full = await fetchFullInvoice(target.id);
      setInvoiceToEdit(full);
      setIsInvoiceModalOpen(true);
    } catch {
      // Network failure — open with whatever the list already has
      setInvoiceToEdit(target);
      setIsInvoiceModalOpen(true);
    }
  };

  const handleRecordPayment = (inv?: InvoiceRecord) => {
    const target = inv || invoices.find((i) => i.id === selectedInvoiceId);
    if (!target) {
      showAlert({
        type: 'warning',
        title: 'No Invoice Selected',
        message: 'Please select an invoice from the list before recording a payment.',
      });
      return;
    }
    setPaymentModalInvoice(target);
  };

  const handleDeleteSelected = (id?: string) => {
    const targetId = id || selectedInvoiceId;
    const target = invoices.find((i) => i.id === targetId);
    if (!target) {
      showAlert({
        type: 'warning',
        title: 'No Invoice Selected',
        message: 'Please select an invoice from the list first, then click Delete.',
      });
      return;
    }
    showConfirm({
      type: 'confirm',
      title: `Delete Invoice ${target.invoiceNumber}?`,
      message: `This action cannot be undone. The invoice for ${target.customerName} worth ₹${target.totalAmount.toFixed(2)} will be permanently removed.`,
      details: `Invoice #${target.invoiceNumber}  •  ${target.customerName}  •  ₹${target.totalAmount.toFixed(2)}`,
      confirmText: 'Delete Invoice',
      cancelText: 'Cancel',
      isDestructive: true,
      onConfirm: () => {
        deleteInvoice(target.id);
        if (selectedInvoiceId === target.id) setSelectedInvoiceId(null);
        toast.success(`Invoice ${target.invoiceNumber} deleted successfully`);
      },
    });
  };

  const handlePrint = (inv?: InvoiceRecord) => {
    const target = inv || invoices.find((i) => i.id === selectedInvoiceId) || invoices[0];
    if (!target) {
      showAlert({
        type: 'warning',
        title: 'No Invoices Found',
        message: 'There are no invoices available to print. Please create a new invoice first.',
      });
      return;
    }
    setPreviewInvoice(target);
    setAutoPrintPreview(false);
  };

  /* ── Filtered invoice list ── */
  const filtered = useMemo(() => {
    return invoices.filter((inv) => {
      const q = search.toLowerCase().trim();
      const matchQ =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        (inv.billingCity && inv.billingCity.toLowerCase().includes(q)) ||
        (inv.customerPhone && inv.customerPhone.toLowerCase().includes(q));

      const isPaid = (inv.amountDue || 0) <= 0;
      let matchStatus = true;
      if (displayInvoices === 'PAID') matchStatus = isPaid;
      else if (displayInvoices === 'UNPAID') matchStatus = !isPaid;

      const docType = inv.documentType || 'INVOICE';
      const matchType =
        (docType === 'INVOICE' && displayTypes.invoice) ||
        (docType === 'QUOTATION' && displayTypes.quotation) ||
        (docType === 'PROFORMA' && displayTypes.proforma) ||
        (docType === 'CREDIT_INVOICE' && displayTypes.creditInvoice);

      const matchSalesperson =
        !salesperson || (inv.salesperson && inv.salesperson.toLowerCase().includes(salesperson.toLowerCase().trim()));

      return matchQ && matchStatus && matchType && matchSalesperson;
    });
  }, [invoices, search, displayInvoices, displayTypes, salesperson]);

  /* ── Totals ── */
  const totalAmount = useMemo(() => filtered.reduce((s, i) => s + (i.totalAmount || 0), 0), [filtered]);
  const totalBalance = useMemo(() => filtered.reduce((s, i) => s + (i.amountDue || 0), 0), [filtered]);

  // Standard input style for reference filter boxes
  const inputStyle: React.CSSProperties = {
    padding: '0.25rem 0.5rem',
    fontSize: '0.8rem',
    background: 'var(--bg-app)',
    border: '1px solid var(--border-medium)',
    borderRadius: '3px',
    color: 'var(--text-primary)',
    outline: 'none',
  };

  // Standard capsule button style matching reference action buttons
  const actionBtnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.3rem 0.75rem',
    borderRadius: '14px',
    fontSize: '0.78rem',
    fontWeight: 600,
    background: 'var(--bg-surface)',
    border: '1px solid var(--border-medium)',
    color: 'var(--text-primary)',
    cursor: 'pointer',
    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.08)',
    transition: 'all 0.12s ease',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>

      {/* ── Active Tab Row (like Simple Invoice Sales x tab) ── */}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', borderBottom: '1px solid var(--border-medium)', paddingBottom: '0' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.35rem 0.85rem',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-medium)',
            borderBottom: '1px solid var(--bg-surface)',
            borderRadius: '4px 4px 0 0',
            fontSize: '0.8rem',
            fontWeight: 700,
            color: 'var(--text-primary)',
            marginBottom: '-1px',
            boxShadow: '0 -1px 2px rgba(0, 0, 0, 0.04)',
          }}
        >
          <span>Sales</span>
          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', cursor: 'pointer' }}>✕</span>
        </div>
      </div>

      {/* ── Grouped Filter Panel (Display | Filter | Display Invoices) ── */}
      <div
        className="sales-filter-grid"
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '4px',
          padding: '0.65rem 0.85rem',
          display: 'grid',
          gap: '1rem',
          alignItems: 'stretch',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        {/* Fieldset 1: Display Checkboxes */}
        <fieldset
          style={{
            border: '1px solid var(--border-subtle)',
            borderRadius: '4px',
            padding: '0.45rem 0.75rem',
            margin: 0,
            fontSize: '0.75rem',
            minWidth: '220px',
          }}
        >
          <legend style={{ padding: '0 4px', color: 'var(--text-secondary)', fontWeight: 600 }}>Display</legend>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35rem 0.6rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer', color: 'var(--text-primary)' }}>
              <input
                type="checkbox"
                checked={displayTypes.invoice}
                onChange={(e) => setDisplayTypes({ ...displayTypes, invoice: e.target.checked })}
              />
              <span>Invoice</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={displayTypes.returnInvoice}
                onChange={(e) => setDisplayTypes({ ...displayTypes, returnInvoice: e.target.checked })}
              />
              <span>Return Invoice</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={displayTypes.quotation}
                onChange={(e) => setDisplayTypes({ ...displayTypes, quotation: e.target.checked })}
              />
              <span>Quotation</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={displayTypes.proforma}
                onChange={(e) => setDisplayTypes({ ...displayTypes, proforma: e.target.checked })}
              />
              <span>Proforma</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={displayTypes.creditInvoice}
                onChange={(e) => setDisplayTypes({ ...displayTypes, creditInvoice: e.target.checked })}
              />
              <span>Credit Invoice</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={displayTypes.receipt}
                onChange={(e) => setDisplayTypes({ ...displayTypes, receipt: e.target.checked })}
              />
              <span>Receipt</span>
            </label>
          </div>
        </fieldset>

        {/* Fieldset 2: Filter (Search, Salesperson, Dates) */}
        <fieldset
          style={{
            border: '1px solid var(--border-subtle)',
            borderRadius: '4px',
            padding: '0.45rem 0.75rem',
            margin: 0,
            fontSize: '0.75rem',
          }}
        >
          <legend style={{ padding: '0 4px', color: 'var(--text-secondary)', fontWeight: 600 }}>Filter</legend>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {/* Top Filter Row: Search & Dates */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: '1 1 180px' }}>
                <span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Search:</span>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search invoice or customer..."
                  style={{ ...inputStyle, flex: 1 }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Date from:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Date to:</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  style={inputStyle}
                />
              </div>
            </div>

            {/* Bottom Filter Row: Salesperson & Show */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: '1 1 180px' }}>
                <span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Salesperson:</span>
                <input
                  type="text"
                  value={salesperson}
                  onChange={(e) => setSalesperson(e.target.value)}
                  placeholder="All Salespersons"
                  style={{ ...inputStyle, flex: 1 }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Show:</span>
                <select style={{ ...inputStyle, minWidth: '100px' }}>
                  <option value="ALL">All Entries</option>
                  <option value="ACTIVE">Active Only</option>
                </select>
              </div>
            </div>
          </div>
        </fieldset>

        {/* Fieldset 3: Display Invoices Radio Buttons */}
        <fieldset
          style={{
            border: '1px solid var(--border-subtle)',
            borderRadius: '4px',
            padding: '0.45rem 0.85rem',
            margin: 0,
            fontSize: '0.75rem',
            minWidth: '140px',
          }}
        >
          <legend style={{ padding: '0 4px', color: 'var(--text-secondary)', fontWeight: 600 }}>Display Invoices</legend>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', color: 'var(--text-primary)' }}>
              <input
                type="radio"
                name="displayInvoices"
                checked={displayInvoices === 'ALL'}
                onChange={() => setDisplayInvoices('ALL')}
              />
              <span>All ({invoices.length})</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', color: 'var(--text-primary)' }}>
              <input
                type="radio"
                name="displayInvoices"
                checked={displayInvoices === 'PAID'}
                onChange={() => setDisplayInvoices('PAID')}
              />
              <span>Paid ({invoices.filter((i) => (i.amountDue || 0) <= 0).length})</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', color: 'var(--text-primary)' }}>
              <input
                type="radio"
                name="displayInvoices"
                checked={displayInvoices === 'UNPAID'}
                onChange={() => setDisplayInvoices('UNPAID')}
              />
              <span>Unpaid ({invoices.filter((i) => (i.amountDue || 0) > 0).length})</span>
            </label>
          </div>
        </fieldset>
      </div>

      {/* ── Action Buttons Bar (Capsule Buttons matching reference) ── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          flexWrap: 'wrap',
          padding: '0.25rem 0',
        }}
      >
        <button
          type="button"
          onClick={() => handlePrint()}
          title="Print or preview invoice document"
          style={{
            ...actionBtnStyle,
            borderColor: selectedInvoiceId ? 'var(--primary-500)' : 'var(--border-medium)',
            color: 'var(--text-primary)',
          }}
        >
          <Printer size={13} color="var(--primary-500)" />
          <span>Print / Preview</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenNewDocument('INVOICE')}
          title="New Invoice: Create a standard sales bill for goods or services sold to a customer"
          style={{
            ...actionBtnStyle,
            borderColor: 'var(--success)',
            color: 'var(--text-primary)',
          }}
        >
          <div style={{ width: 14, height: 14, borderRadius: '50%', background: 'var(--success)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 800 }}>+</div>
          <span>New Invoice</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenNewDocument('QUOTATION')}
          title="New Quotation: Send a price estimate to a customer before they confirm the order"
          style={actionBtnStyle}
        >
          <div style={{ width: 14, height: 14, borderRadius: '50%', background: 'var(--success)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 800 }}>+</div>
          <span>New Quotation</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenNewDocument('PROFORMA')}
          title="New Proforma: Issue a preliminary bill before delivery or advance payment"
          style={actionBtnStyle}
        >
          <div style={{ width: 14, height: 14, borderRadius: '50%', background: 'var(--success)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 800 }}>+</div>
          <span>New Proforma</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenNewDocument('CREDIT_INVOICE')}
          title="Credit Invoice: Issue a credit note or refund adjustment for returned goods or billing corrections"
          style={actionBtnStyle}
        >
          <div style={{ width: 14, height: 14, borderRadius: '50%', background: 'var(--success)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 800 }}>+</div>
          <span>Credit Invoice</span>
        </button>

        <button
          type="button"
          onClick={() => handleRecordPayment()}
          title="Receipt: Record a payment received from a customer for the selected invoice"
          style={{
            ...actionBtnStyle,
            borderColor: selectedInvoiceId ? 'var(--success)' : 'var(--border-medium)',
          }}
        >
          <div style={{ width: 14, height: 14, borderRadius: '50%', background: 'var(--success)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 800 }}>+</div>
          <span>Receipt</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenEditInvoice()}
          title="Edit: Open and modify the selected document (or double-click any row)"
          style={actionBtnStyle}
        >
          <Edit3 size={13} color="#f59e0b" />
          <span>Edit</span>
        </button>

        <button
          type="button"
          onClick={() => handleDeleteSelected()}
          title="Delete: Permanently remove the selected unpaid document"
          style={{ ...actionBtnStyle, color: 'var(--danger)' }}
        >
          <Trash2 size={13} color="var(--danger)" />
          <span>Delete</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/data-transfer?entity=invoices')}
          title="Import historical invoices from CSV or export Sales Ledger"
          style={{ ...actionBtnStyle, marginLeft: 'auto' }}
        >
          <ArrowRightLeft size={13} color="var(--primary-500)" />
          <span>Import / Export CSV</span>
        </button>
      </div>

      {/* ── Main Data Table with Reference Columns & Full-Cell Colored Balance ── */}
      <div
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-medium)',
          borderRadius: '4px',
          overflow: 'hidden',
          boxShadow: 'var(--shadow-sm)',
          position: 'relative',
        }}
      >
        {/* Scrollable Table Area */}
        <div style={{ overflowX: 'auto', width: '100%' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              textAlign: 'left',
              fontSize: '0.82rem',
              minWidth: 1000,
            }}
          >
            <thead>
              <tr
                style={{
                  background: 'var(--bg-app)',
                  borderBottom: '1px solid var(--border-medium)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                }}
              >
                <th style={{ width: 28, padding: '0.45rem 0.5rem', textAlign: 'center' }}></th>
                <th style={{ padding: '0.45rem 0.65rem', width: 75 }}>Type</th>
                <th style={{ padding: '0.45rem 0.65rem', width: 75 }}>Number</th>
                <th style={{ padding: '0.45rem 0.75rem' }}>Customer</th>
                <th style={{ padding: '0.45rem 0.65rem', width: 85 }}>Post Code</th>
                <th style={{ padding: '0.45rem 0.75rem', textAlign: 'right', width: 100 }}>Total</th>
                <th style={{ padding: '0.45rem 0.75rem', textAlign: 'right', width: 110 }}>Balance</th>
                <th style={{ padding: '0.45rem 0.65rem', width: 95 }}>Invoice Date</th>
                <th style={{ padding: '0.45rem 0.65rem', width: 95 }}>Due Date</th>
                <th style={{ padding: '0.45rem 0.65rem', width: 100 }}>Payment Method</th>
                <th style={{ padding: '0.45rem 0.65rem', width: 85, textAlign: 'center' }}>Print</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                    No matching invoices found in database
                  </td>
                </tr>
              ) : (
                filtered.map((inv, idx) => {
                  const isPaid = (inv.amountDue || 0) <= 0;
                  const bal = inv.amountDue || 0;
                  const isSelected = selectedInvoiceId === inv.id;

                  return (
                    <tr
                      key={inv.id}
                      onClick={() => setSelectedInvoiceId(inv.id)}
                      onDoubleClick={() => handleOpenEditInvoice(inv)}
                      style={{
                        borderBottom: '1px solid var(--border-subtle)',
                        background: isSelected
                          ? 'color-mix(in srgb, var(--primary-500) 25%, var(--bg-surface))'
                          : idx % 2 === 0
                          ? 'var(--bg-surface)'
                          : 'var(--bg-app)',
                        cursor: 'pointer',
                        userSelect: 'none',
                        transition: 'background 0.08s ease',
                      }}
                    >
                      {/* Expand / Select indicator */}
                      <td style={{ padding: '0.4rem 0.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        <div
                          style={{
                            width: 16,
                            height: 16,
                            borderRadius: '50%',
                            border: '1px solid var(--border-medium)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '10px',
                          }}
                        >
                          ⌄
                        </div>
                      </td>

                      {/* Type */}
                      <td style={{ padding: '0.4rem 0.65rem', color: 'var(--text-primary)' }}>
                        {inv.documentType === 'QUOTATION'
                          ? 'Quotation'
                          : inv.documentType === 'PROFORMA'
                          ? 'Proforma'
                          : inv.documentType === 'CREDIT_INVOICE'
                          ? 'Credit Invoice'
                          : 'Invoice'}
                      </td>

                      {/* Number */}
                      <td style={{ padding: '0.4rem 0.65rem', fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {inv.invoiceNumber}
                      </td>

                      {/* Customer (Uppercase bold as in reference) */}
                      <td style={{ padding: '0.4rem 0.75rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {inv.customerName.toUpperCase()}
                      </td>

                      {/* Post Code */}
                      <td style={{ padding: '0.4rem 0.65rem', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                        {inv.billingPincode || ''}
                      </td>

                      {/* Total Amount */}
                      <td style={{ padding: '0.4rem 0.75rem', textAlign: 'right', fontWeight: 600, color: 'var(--text-primary)' }}>
                        ₹ {inv.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>

                      {/* Balance: EXACT Full-Cell Red or Green Background like reference! */}
                      <td
                        style={{
                          padding: '0.4rem 0.75rem',
                          textAlign: 'right',
                          fontWeight: 700,
                          fontSize: '0.8rem',
                          background: isPaid ? '#86efac' : bal >= 1000 ? '#dc2626' : '#f87171',
                          color: isPaid ? '#14532d' : '#ffffff',
                          borderLeft: '1px solid var(--border-subtle)',
                          borderRight: '1px solid var(--border-subtle)',
                        }}
                      >
                        {isPaid ? (
                          '₹ 0.00'
                        ) : (
                          <span>
                            {bal >= 1000 && <span style={{ marginRight: '4px', fontSize: '0.75rem' }}>🚩</span>}
                            ₹ {bal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                        )}
                      </td>

                      {/* Invoice Date (DD-MM-YYYY format matching reference) */}
                      <td style={{ padding: '0.4rem 0.65rem', color: 'var(--text-secondary)' }}>
                        {(() => {
                          const d = inv.invoiceDate;
                          if (d && d.includes('-') && d.split('-')[0].length === 4) {
                            const [y, m, day] = d.split('-');
                            return `${day}-${m}-${y}`;
                          }
                          return d;
                        })()}
                      </td>

                      {/* Due Date (DD-MM-YYYY format matching reference) */}
                      <td style={{ padding: '0.4rem 0.65rem', color: 'var(--text-secondary)' }}>
                        {(() => {
                          const d = inv.dueDate;
                          if (d && d.includes('-') && d.split('-')[0].length === 4) {
                            const [y, m, day] = d.split('-');
                            return `${day}-${m}-${y}`;
                          }
                          return d;
                        })()}
                      </td>

                      {/* Payment Method */}
                      <td style={{ padding: '0.4rem 0.65rem', color: 'var(--text-muted)' }}>
                        {inv.paymentMethod || 'Cash'}
                      </td>

                      {/* Quick Print Action */}
                      <td style={{ padding: '0.35rem 0.65rem', textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedInvoiceId(inv.id);
                            setAutoPrintPreview(false);
                            setPreviewInvoice(inv);
                          }}
                          title="Print or view invoice document"
                          style={{
                            padding: '3px 8px',
                            borderRadius: '4px',
                            background: 'color-mix(in srgb, var(--primary-500) 12%, var(--bg-card))',
                            border: '1px solid var(--primary-500)',
                            color: 'var(--primary-500)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                          }}
                        >
                          <Printer size={12} />
                          <span>Print</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Bottom Summary Bar (Matching reference screenshot footer) ── */}
      <div
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-medium)',
          borderRadius: '4px',
          padding: '0.45rem 1rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: '1.5rem',
          fontSize: '0.78rem',
          fontWeight: 600,
          color: 'var(--text-primary)',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <span style={{ color: 'var(--text-secondary)' }}>Summary:</span>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ color: 'var(--text-secondary)' }}>Invoices:</span>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '3px',
              background: 'var(--bg-app)',
              border: '1px solid var(--border-medium)',
              minWidth: '35px',
              textAlign: 'center',
            }}
          >
            {filtered.length}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ color: 'var(--text-secondary)' }}>Amount:</span>
          <span
            style={{
              padding: '2px 10px',
              borderRadius: '3px',
              background: 'var(--bg-app)',
              border: '1px solid var(--border-medium)',
              fontWeight: 700,
            }}
          >
            ₹ {totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ color: 'var(--text-secondary)' }}>Balance:</span>
          <span
            style={{
              padding: '2px 10px',
              borderRadius: '3px',
              background: totalBalance > 0 ? 'color-mix(in srgb, var(--danger) 15%, var(--bg-app))' : 'var(--bg-app)',
              border: `1px solid ${totalBalance > 0 ? 'var(--danger)' : 'var(--border-medium)'}`,
              color: totalBalance > 0 ? 'var(--danger)' : 'var(--success)',
              fontWeight: 700,
            }}
          >
            ₹ {totalBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
        </div>
      </div>

      {/* ── Modals ── */}
      <InvoiceWindowModal
        isOpen={isInvoiceModalOpen}
        onClose={() => {
          setIsInvoiceModalOpen(false);
          setInvoiceToEdit(null);
          if (searchParams.get('new')) {
            setSearchParams({});
          }
        }}
        invoiceToEdit={invoiceToEdit}
        documentType={invoiceToEdit?.documentType || newDocumentType}
        onSaved={(created) => {
          setIsInvoiceModalOpen(false);
          setInvoiceToEdit(null);
          if (searchParams.get('new')) {
            setSearchParams({});
          }
          if (created?.documentType === 'QUOTATION') setDisplayTypes((d) => ({ ...d, quotation: true }));
          if (created?.documentType === 'PROFORMA') setDisplayTypes((d) => ({ ...d, proforma: true }));
          if (created?.documentType === 'CREDIT_INVOICE') setDisplayTypes((d) => ({ ...d, creditInvoice: true }));
          if (created?.id) setSelectedInvoiceId(created.id);
        }}
        onSavedAndPrint={(created) => {
          setIsInvoiceModalOpen(false);
          setInvoiceToEdit(null);
          if (searchParams.get('new')) {
            setSearchParams({});
          }
          if (created?.documentType === 'QUOTATION') setDisplayTypes((d) => ({ ...d, quotation: true }));
          if (created?.documentType === 'PROFORMA') setDisplayTypes((d) => ({ ...d, proforma: true }));
          if (created?.documentType === 'CREDIT_INVOICE') setDisplayTypes((d) => ({ ...d, creditInvoice: true }));
          if (created?.id) setSelectedInvoiceId(created.id);
          setPreviewInvoice(created);
          setAutoPrintPreview(true);
        }}
      />

      {/* Invoice Document Print & Preview Modal */}
      <InvoicePrintModal
        isOpen={!!previewInvoice}
        invoice={previewInvoice}
        autoPrint={autoPrintPreview}
        onClose={() => {
          setPreviewInvoice(null);
          setAutoPrintPreview(false);
        }}
        onRecordPayment={() => {
          if (previewInvoice) {
            const target = previewInvoice;
            setPreviewInvoice(null);
            setPaymentModalInvoice(target);
          }
        }}
      />

      {paymentModalInvoice && (
        <RecordPaymentModal
          isOpen={true}
          invoice={paymentModalInvoice}
          onClose={() => setPaymentModalInvoice(null)}
        />
      )}
    </div>
  );
};
