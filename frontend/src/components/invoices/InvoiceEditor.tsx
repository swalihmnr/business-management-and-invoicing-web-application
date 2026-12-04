import React, { useState, useEffect } from 'react';
import {
  Plus, Trash2, Building2,
  Tag, Truck, Coins, CheckCircle2,
  X, FileText, ArrowLeft, Check, Printer
} from 'lucide-react';
import { useInvoiceStore, type InvoiceRecord, type InvoiceLineItem, type DocumentType } from '../../store/invoice.store';
import { useCustomerStore, type Customer } from '../../store/customer.store';
import { useProductStore } from '../../store/product.store';
import { useInvoiceSettingsStore } from '../../store/invoiceSettings.store';
import { toast } from 'sonner';
import {
  isMeaningfulName,
  isValidPhone,
  isValidGstin,
  isValidDateStr,
  isDateOnOrAfter,
} from '../../utils/validation';

interface InvoiceEditorProps {
  mode: 'page' | 'modal';
  invoiceToEdit?: InvoiceRecord | null;
  documentType?: DocumentType;
  onClose: () => void;
  onSaved?: (invoice: InvoiceRecord) => void;
  onSavedAndPrint?: (invoice: InvoiceRecord) => void;
}

const DOC_TYPE_LABELS: Record<DocumentType, string> = {
  INVOICE: 'Invoice',
  QUOTATION: 'Quotation',
  PROFORMA: 'Proforma Invoice',
  CREDIT_INVOICE: 'Credit Invoice',
};

type AddressTab = 'billing' | 'shipping';

export const InvoiceEditor: React.FC<InvoiceEditorProps> = ({
  mode,
  invoiceToEdit,
  documentType = 'INVOICE',
  onClose,
  onSaved,
  onSavedAndPrint,
}) => {
  const activeDocType: DocumentType = invoiceToEdit?.documentType || documentType;
  const { addInvoice, updateInvoice, invoices } = useInvoiceStore();
  const { customers, addCustomer } = useCustomerStore();
  const { products } = useProductStore();
  const { fieldSettings } = useInvoiceSettingsStore();

  /* ── Address tabs ── */
  const [addrTab, setAddrTab] = useState<AddressTab>('billing');
  const [middleTab, setMiddleTab] = useState<'items' | 'notes'>('items');

  /* ── Customer fields ── */
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerTaxId, setCustomerTaxId] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [billingCity, setBillingCity] = useState('');
  const [billingState, setBillingState] = useState('');
  const [billingPincode, setBillingPincode] = useState('');

  /* ── Shipping fields ── */
  const [shippingRecipient, setShippingRecipient] = useState('');
  const [shippingPhone, setShippingPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingCity, setShippingCity] = useState('');
  const [shippingState, setShippingState] = useState('');
  const [shippingPincode, setShippingPincode] = useState('');
  const [carrier, setCarrier] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [shippingCharge, setShippingCharge] = useState(0);

  /* ── Invoice details ── */
  const todayFormatted = () => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}-${month}-${d.getFullYear()}`;
  };

  const dueFormatted = (days = 7) => {
    const d = new Date(Date.now() + days * 86400000);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}-${month}-${d.getFullYear()}`;
  };

  const nextNumber = () => {
    const existing = new Set(invoices.map((inv) => inv.invoiceNumber));
    const prefixMap: Record<DocumentType, string> = {
      INVOICE: '',
      QUOTATION: 'QTN-',
      PROFORMA: 'PRO-',
      CREDIT_INVOICE: 'CN-',
    };
    const prefix = prefixMap[activeDocType] || '';
    const sameTypeCount = invoices.filter((inv) => (inv.documentType || 'INVOICE') === activeDocType).length;
    let n = sameTypeCount + 1;
    const formatCand = (num: number) => prefix ? `${prefix}${String(num).padStart(4, '0')}` : `00${String(num).padStart(3, '0')}`;
    let candidate = formatCand(n);
    while (existing.has(candidate)) {
      n += 1;
      candidate = formatCand(n);
    }
    return candidate;
  };

  const [invoiceNumber, setInvoiceNumber] = useState(nextNumber());
  const [isEditingNum, setIsEditingNum] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState(todayFormatted());
  const [dueDate, setDueDate] = useState(dueFormatted(7));
  const [purchaseOrder, setPurchaseOrder] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [salesperson, setSalesperson] = useState('');

  /* ── Line items ── */
  const [items, setItems] = useState<InvoiceLineItem[]>([
    {
      id: '1',
      name: '',
      quantity: 1,
      unitPrice: 0,
      taxRate: 0,
      discountType: 'FLAT',
      discountValue: 0,
      lineTotal: 0,
    },
  ]);

  /* ── Notes & Adjustments ── */
  const [message, setMessage] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('Payment is due within payment terms. Thank you for your business!');
  const [invDiscount, setInvDiscount] = useState(0);
  const [stampDuty, setStampDuty] = useState(0);
  const [amountPaidManual, setAmountPaidManual] = useState<number | null>(null);

  /* ── Customer quick add modal ── */
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustCity, setNewCustCity] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');

  /* ── Custom prompt dialog (replaces browser prompt()) ── */
  const [promptDialog, setPromptDialog] = useState<{
    open: boolean;
    title: string;
    label: string;
    value: string;
    onConfirm: (val: number) => void;
  }>({
    open: false,
    title: '',
    label: '',
    value: '0',
    onConfirm: () => {},
  });

  const openPromptDialog = (
    title: string,
    label: string,
    currentValue: number,
    onConfirm: (val: number) => void
  ) => {
    setPromptDialog({ open: true, title, label, value: String(currentValue), onConfirm });
  };

  const closePromptDialog = () =>
    setPromptDialog((prev) => ({ ...prev, open: false }));

  /* ── Load existing invoice for editing ── */
  useEffect(() => {
    if (invoiceToEdit) {
      setInvoiceNumber(invoiceToEdit.invoiceNumber);
      setInvoiceDate(invoiceToEdit.invoiceDate);
      setDueDate(invoiceToEdit.dueDate);
      setPurchaseOrder(invoiceToEdit.purchaseOrder || '');
      setPaymentMethod(invoiceToEdit.paymentMethod || 'Cash');
      setSalesperson(invoiceToEdit.salesperson || '');
      setCustomerName(invoiceToEdit.customerName || '');
      setCustomerPhone(invoiceToEdit.customerPhone || '');
      setCustomerTaxId(invoiceToEdit.customerTaxId || '');
      setBillingAddress(invoiceToEdit.billingAddress || '');
      setBillingCity(invoiceToEdit.billingCity || '');
      setBillingState(invoiceToEdit.billingState || '');
      setBillingPincode(invoiceToEdit.billingPincode || '');
      setShippingRecipient(invoiceToEdit.shippingRecipient || '');
      setShippingPhone(invoiceToEdit.shippingPhone || '');
      setShippingAddress(invoiceToEdit.shippingAddress || '');
      setShippingCity(invoiceToEdit.shippingCity || '');
      setShippingState(invoiceToEdit.shippingState || '');
      setShippingPincode(invoiceToEdit.shippingPincode || '');
      setCarrier(invoiceToEdit.carrier || '');
      setTrackingNumber(invoiceToEdit.trackingNumber || '');
      setShippingCharge(invoiceToEdit.shippingCharge || 0);
      setItems(
        invoiceToEdit.items && invoiceToEdit.items.length > 0
          ? invoiceToEdit.items
          : [
              {
                id: '1',
                name: '',
                quantity: 1,
                unitPrice: 0,
                taxRate: 0,
                discountType: 'FLAT',
                discountValue: 0,
                lineTotal: 0,
              },
            ]
      );
      setMessage(invoiceToEdit.message || '');
      setAdditionalNotes(invoiceToEdit.additionalNotes || invoiceToEdit.notes || '');
      setInvDiscount(invoiceToEdit.invoiceDiscountAmount || 0);
      setStampDuty(invoiceToEdit.stampDuty || 0);
      setAmountPaidManual(invoiceToEdit.amountPaid);
    } else {
      setInvoiceNumber(nextNumber());
      setInvoiceDate(todayFormatted());
      setDueDate(dueFormatted(7));
      setPurchaseOrder('');
      setPaymentMethod('Cash');
      setSalesperson('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerTaxId('');
      setBillingAddress('');
      setBillingCity('');
      setBillingState('');
      setBillingPincode('');
      setShippingRecipient('');
      setShippingPhone('');
      setShippingAddress('');
      setShippingCity('');
      setShippingState('');
      setShippingPincode('');
      setCarrier('');
      setTrackingNumber('');
      setShippingCharge(0);
      setItems([
        {
          id: '1',
          name: '',
          quantity: 1,
          unitPrice: 0,
          taxRate: 0,
          discountType: 'FLAT',
          discountValue: 0,
          lineTotal: 0,
        },
      ]);
      setMessage('');
      setAdditionalNotes('Payment is due within payment terms. Thank you for your business!');
      setInvDiscount(0);
      setStampDuty(0);
      setAmountPaidManual(null);
    }
  }, [invoiceToEdit]);

  /* ── Math calculations ── */
  const calcItemSubtotal = (it: InvoiceLineItem) => {
    const gross = (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0);
    const disc =
      it.discountType === 'PERCENTAGE'
        ? (gross * (Number(it.discountValue) || 0)) / 100
        : Math.min(gross, Number(it.discountValue) || 0);
    return Math.max(0, gross - disc);
  };

  const calcItemTax = (it: InvoiceLineItem) => {
    const sub = calcItemSubtotal(it);
    return (sub * (Number(it.taxRate) || 0)) / 100;
  };

  const calcItemTotal = (it: InvoiceLineItem) => {
    return calcItemSubtotal(it) + calcItemTax(it);
  };

  const itemsSubtotal = items.reduce((s, it) => s + calcItemSubtotal(it), 0);
  const itemsTax = items.reduce((s, it) => s + calcItemTax(it), 0);
  const invoiceTotal = Math.max(
    0,
    itemsSubtotal +
      itemsTax -
      (Number(invDiscount) || 0) +
      (Number(shippingCharge) || 0) +
      (Number(stampDuty) || 0)
  );

  const totalPaid =
    amountPaidManual !== null
      ? amountPaidManual
      : invoiceToEdit
      ? invoiceToEdit.amountPaid || 0
      : 0;

  const balance = Math.max(0, invoiceTotal - totalPaid);

  /* ── Item operations ── */
  const handleAddItem = () => {
    setItems([
      ...items,
      {
        id: String(Date.now()),
        name: '',
        quantity: 1,
        unitPrice: 0,
        taxRate: 0,
        discountType: 'FLAT',
        discountValue: 0,
        lineTotal: 0,
      },
    ]);
  };

  const handleDeleteItem = (id: string) => {
    if (items.length <= 1) {
      setItems([
        {
          id: String(Date.now()),
          name: '',
          quantity: 1,
          unitPrice: 0,
          taxRate: 0,
          discountType: 'FLAT',
          discountValue: 0,
          lineTotal: 0,
        },
      ]);
      return;
    }
    setItems(items.filter((it) => it.id !== id));
  };

  const updateItem = (id: string, partial: Partial<InvoiceLineItem>) => {
    setItems(
      items.map((it) => {
        if (it.id !== id) return it;
        const updated = { ...it, ...partial };
        updated.lineTotal = calcItemTotal(updated);
        return updated;
      })
    );
  };

  const handleSelectProduct = (id: string, prodName: string) => {
    const p = products.find((pr) => pr.name.toLowerCase() === prodName.toLowerCase());
    if (p) {
      updateItem(id, {
        name: p.name,
        unitPrice: p.sellingPrice,
        taxRate: p.taxRate,
      });
    } else {
      updateItem(id, { name: prodName });
    }
  };

  const handlePaidInFull = () => {
    setAmountPaidManual(invoiceTotal);
    toast.success('Marked as paid in full (Balance: ₹0.00)', {
      icon: <CheckCircle2 size={16} color="var(--success)" />,
    });
  };

  /* ── Customer selection ── */
  const selectCustomer = (c: Customer) => {
    setCustomerName(c.name);
    setCustomerPhone(c.phone || '');
    setCustomerTaxId(c.taxNumber || '');
    setBillingAddress(c.address || '');
    setBillingCity(c.city || '');
    setBillingState(c.state || '');
    setShippingRecipient(c.name);
    setShippingAddress(c.address || '');
    setShippingCity(c.city || '');
    setShippingState(c.state || '');
  };

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMeaningfulName(newCustName, 2)) {
      toast.error('Customer name must be at least 2 characters and contain letters');
      return;
    }
    if (newCustPhone.trim() && !isValidPhone(newCustPhone)) {
      toast.error('Please enter a valid phone number (7–20 digits)');
      return;
    }
    try {
      const added = await addCustomer({
        name: newCustName.trim(),
        phone: newCustPhone.trim(),
        email: '',
        taxNumber: '',
        address: newCustAddress.trim(),
        city: newCustCity.trim(),
        state: '',
      });
      selectCustomer(added);
      setShowAddCustomerModal(false);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustCity('');
      setNewCustAddress('');
      toast.success(`Customer "${added.name}" added and selected!`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to add customer');
    }
  };

  /* ── Save invoice ── */
  const handleSave = async (andPrint: boolean = false) => {
    if (isSaving) return;

    if (!isMeaningfulName(customerName, 2)) {
      toast.error('Customer name must be at least 2 characters and contain letters (cannot be only numbers)');
      return;
    }

    if (fieldSettings.customerPhone.form && customerPhone.trim() && !isValidPhone(customerPhone)) {
      toast.error('Please enter a valid customer phone number (7–20 digits)');
      return;
    }

    if (fieldSettings.customerGstin.form && customerTaxId.trim() && !isValidGstin(customerTaxId)) {
      toast.error('Invalid Customer GSTIN format (expected 15-character GSTIN)');
      return;
    }

    if (!isValidDateStr(invoiceDate)) {
      toast.error('Please select a valid invoice date');
      return;
    }
    if (dueDate && !isDateOnOrAfter(dueDate, invoiceDate)) {
      toast.error('Due date cannot be earlier than invoice date');
      return;
    }

    if (!items.length) {
      toast.error('Please add at least one line item');
      return;
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.name.trim()) {
        toast.error(`Item #${i + 1}: item name is required`);
        return;
      }
      if (!Number.isFinite(it.quantity) || !Number.isInteger(it.quantity) || it.quantity <= 0) {
        toast.error(`Item #${i + 1}: quantity must be a whole number greater than zero`);
        return;
      }
      if (!Number.isFinite(it.unitPrice) || it.unitPrice <= 0) {
        toast.error(`Item #${i + 1}: unit price must be greater than ₹0.00`);
        return;
      }
      if (!Number.isFinite(it.taxRate) || it.taxRate < 0 || it.taxRate > 100) {
        toast.error(`Item #${i + 1}: tax rate must be between 0% and 100%`);
        return;
      }
    }

    if (invoiceTotal <= 0) {
      toast.error('Invoice total must be greater than ₹0.00');
      return;
    }

    if (totalPaid > invoiceTotal + 0.01) {
      toast.error(`Amount paid (₹${totalPaid.toFixed(2)}) cannot exceed invoice total (₹${invoiceTotal.toFixed(2)})`);
      return;
    }

    const calculatedItems = items.map((it) => ({
      ...it,
      name: it.name.trim(),
      lineTotal: calcItemTotal(it),
    }));

    setIsSaving(true);
    try {
      if (invoiceToEdit) {
        const updatedData = {
          invoiceNumber,
          documentType: activeDocType,
          invoiceDate,
          dueDate,
          purchaseOrder,
          paymentMethod,
          salesperson,
          customerName: customerName.trim(),
          customerPhone,
          customerTaxId,
          billingAddress,
          billingCity,
          billingState,
          billingPincode,
          shippingRecipient,
          shippingPhone,
          shippingAddress,
          shippingCity,
          shippingState,
          shippingPincode,
          carrier,
          trackingNumber,
          shippingCharge,
          items: calculatedItems,
          subtotal: itemsSubtotal,
          invoiceDiscountAmount: invDiscount,
          stampDuty,
          taxAmount: itemsTax,
          totalAmount: invoiceTotal,
          amountPaid: totalPaid,
          amountDue: balance,
          message,
          additionalNotes,
          status: (balance <= 0 ? 'PAID' : totalPaid > 0 ? 'PARTIALLY_PAID' : 'ISSUED') as InvoiceRecord['status'],
        };
        await updateInvoice(invoiceToEdit.id, updatedData);
        const fullRecord: InvoiceRecord = { ...invoiceToEdit, ...updatedData };
        toast.success(`${DOC_TYPE_LABELS[activeDocType]} ${invoiceNumber} updated!`);
        if (andPrint && onSavedAndPrint) {
          onSavedAndPrint(fullRecord);
        } else if (onSaved) {
          onSaved(fullRecord);
        }
        onClose();
      } else {
        const created = await addInvoice({
          invoiceNumber,
          documentType: activeDocType,
          invoiceDate,
          dueDate,
          purchaseOrder,
          paymentMethod,
          salesperson,
          customerName: customerName.trim(),
          customerPhone,
          customerTaxId,
          billingAddress,
          billingCity,
          billingState,
          billingPincode,
          shippingRecipient,
          shippingPhone,
          shippingAddress,
          shippingCity,
          shippingState,
          shippingPincode,
          carrier,
          trackingNumber,
          shippingCharge,
          items: calculatedItems,
          subtotal: itemsSubtotal,
          lineDiscountAmount: 0,
          invoiceDiscountType: 'FLAT',
          invoiceDiscountValue: invDiscount,
          invoiceDiscountAmount: invDiscount,
          stampDuty,
          taxAmount: itemsTax,
          totalAmount: invoiceTotal,
          amountPaid: totalPaid,
          amountDue: balance,
          notes: additionalNotes,
          message,
          additionalNotes,
          status: balance <= 0 ? 'PAID' : totalPaid > 0 ? 'PARTIALLY_PAID' : 'ISSUED',
        });
        toast.success(`${DOC_TYPE_LABELS[activeDocType]} ${created.invoiceNumber} created successfully!`, {
          action: {
            label: 'Print Now',
            onClick: () => {
              if (onSavedAndPrint) onSavedAndPrint(created);
            },
          },
        });
        if (andPrint && onSavedAndPrint) {
          onSavedAndPrint(created);
        } else if (onSaved) {
          onSaved(created);
        }
        onClose();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save invoice');
    } finally {
      setIsSaving(false);
    }
  };

  /* ── Modern Design Styles ── */
  const isModal = mode === 'modal';

  const cardStyle: React.CSSProperties = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-subtle)',
    borderRadius: isModal ? 'var(--radius-md)' : 'var(--radius-lg)',
    boxShadow: 'var(--shadow-sm)',
    padding: isModal ? '0.75rem 0.9rem' : '1.25rem',
  };

  const inputStyle: React.CSSProperties = {
    padding: isModal ? '0.38rem 0.6rem' : '0.55rem 0.8rem',
    background: 'var(--bg-app)',
    border: '1px solid var(--border-medium)',
    borderRadius: 'var(--radius-md)',
    color: 'var(--text-primary)',
    fontSize: isModal ? '0.81rem' : '0.875rem',
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box',
    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
  };

  const labelStyle: React.CSSProperties = {
    fontSize: isModal ? '0.68rem' : '0.74rem',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    color: 'var(--text-muted)',
    marginBottom: isModal ? '0.2rem' : '0.35rem',
    display: 'block',
  };

  /* ─── MODAL-mode tab for the content area ─── */
  const [contentTab, setContentTab] = useState<'items' | 'payments' | 'message' | 'notes'>('items');
  /* which toolbar field is currently showing an inline input */
  const [activeToolField, setActiveToolField] = useState<'discount' | 'shipment' | 'stampduty' | null>(null);
  const [toolFieldDraft, setToolFieldDraft] = useState('');

  const commitToolField = () => {
    const val = parseFloat(toolFieldDraft) || 0;
    if (activeToolField === 'discount') setInvDiscount(val);
    else if (activeToolField === 'shipment') setShippingCharge(val);
    else if (activeToolField === 'stampduty') setStampDuty(val);
    setActiveToolField(null);
    setToolFieldDraft('');
  };

  const openToolField = (field: 'discount' | 'shipment' | 'stampduty', current: number) => {
    setActiveToolField(field);
    setToolFieldDraft(current > 0 ? String(current) : '');
  };

  if (isModal) {
    /* ═══════════════════════════════════════════════════════
       MODAL MODE — Reference desktop-software layout
       ═══════════════════════════════════════════════════════ */
    const sectionStyle: React.CSSProperties = {
      border: '1px solid var(--border-medium)',
      borderRadius: 'var(--radius-md)',
      overflow: 'hidden',
    };
    const sectionHead: React.CSSProperties = {
      background: 'var(--bg-surface)',
      borderBottom: '1px solid var(--border-medium)',
      padding: '0.22rem 0.6rem',
      fontSize: '0.75rem',
      fontWeight: 700,
      color: 'var(--text-primary)',
      textTransform: 'uppercase',
      letterSpacing: '0.04em',
    };
    const fieldRow: React.CSSProperties = {
      display: 'flex',
      alignItems: 'center',
      gap: '0.4rem',
      padding: '0.18rem 0.5rem',
      fontSize: '0.78rem',
      color: 'var(--text-secondary)',
    };
    const fieldLabel: React.CSSProperties = {
      flexShrink: 0,
      minWidth: 95,
      fontWeight: 600,
      color: 'var(--text-muted)',
      fontSize: '0.72rem',
    };
    const toolBtn: React.CSSProperties = {
      display: 'flex',
      alignItems: 'center',
      gap: '0.25rem',
      padding: '0.28rem 0.65rem',
      borderRadius: 'var(--radius-sm)',
      border: '1px solid var(--border-medium)',
      background: 'var(--bg-card)',
      color: 'var(--text-secondary)',
      fontSize: '0.75rem',
      fontWeight: 600,
      cursor: 'pointer',
      whiteSpace: 'nowrap',
    };
    const tabBtnStyle = (active: boolean): React.CSSProperties => ({
      padding: '0.3rem 0.85rem',
      fontSize: '0.78rem',
      fontWeight: 600,
      cursor: 'pointer',
      background: active ? 'var(--bg-card)' : 'var(--bg-surface)',
      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
      border: 'none',
      borderRight: '1px solid var(--border-medium)',
      borderBottom: active ? '2px solid var(--primary-500)' : '1px solid var(--border-medium)',
    });

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>

        {/* ── ROW 1: Customer | Details ──────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>

          {/* Customer section */}
          <div style={sectionStyle}>
            <div style={sectionHead}>Customer</div>
            <div style={{ background: 'var(--bg-card)' }}>
              {/* Billing / Shipping address tabs */}
              <div style={{ display: 'flex', borderBottom: '1px solid var(--border-medium)' }}>
                {(['billing', ...(fieldSettings.shippingAddress.form ? ['shipping'] : [])] as AddressTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setAddrTab(tab)}
                    style={tabBtnStyle(addrTab === tab)}
                  >
                    {tab === 'billing' ? 'Billing address' : 'Shipping address'}
                  </button>
                ))}
              </div>

              {addrTab === 'billing' ? (
                <div style={{ padding: '0.35rem 0' }}>
                  <div style={fieldRow}>
                    <span style={fieldLabel}>Name:</span>
                    <div style={{ flex: 1, position: 'relative' }}>
                      <input
                        type="text"
                        list="customer-suggestions"
                        value={customerName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomerName(val);
                          const c = customers.find((cu) => cu.name.toLowerCase() === val.toLowerCase());
                          if (c) selectCustomer(c);
                        }}
                        placeholder="Search or type customer name..."
                        style={{ ...inputStyle, padding: '0.25rem 0.4rem' }}
                      />
                      <datalist id="customer-suggestions">
                        {customers.map((c) => (
                          <option key={c.id} value={c.name} />
                        ))}
                      </datalist>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAddCustomerModal(true)}
                      style={{ ...toolBtn, fontSize: '0.68rem', padding: '0.22rem 0.45rem', flexShrink: 0 }}
                    >
                      <Plus size={11} /> New
                    </button>
                  </div>
                  {(fieldSettings.customerPhone.form || fieldSettings.customerGstin.form) && (
                    <div style={fieldRow}>
                      {fieldSettings.customerPhone.form && (
                        <>
                          <span style={fieldLabel}>Phone:</span>
                          <input
                            type="text"
                            value={customerPhone}
                            onChange={(e) => setCustomerPhone(e.target.value)}
                            placeholder="+91 98471 23456"
                            style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                          />
                        </>
                      )}
                      {fieldSettings.customerGstin.form && (
                        <>
                          <span style={{ ...fieldLabel, minWidth: 55 }}>GSTIN:</span>
                          <input
                            type="text"
                            value={customerTaxId}
                            onChange={(e) => setCustomerTaxId(e.target.value)}
                            placeholder="32AABCK..."
                            style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                          />
                        </>
                      )}
                    </div>
                  )}
                  {fieldSettings.billingAddress.form && (
                    <div style={fieldRow}>
                      <span style={fieldLabel}>Address:</span>
                      <textarea
                        rows={2}
                        value={billingAddress}
                        onChange={(e) => setBillingAddress(e.target.value)}
                        placeholder="Street, locality, city..."
                        style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem', resize: 'none', height: 42 }}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ padding: '0.35rem 0' }}>
                  <div style={fieldRow}>
                    <span style={fieldLabel}>Recipient:</span>
                    <input
                      type="text"
                      value={shippingRecipient}
                      onChange={(e) => setShippingRecipient(e.target.value)}
                      placeholder="Recipient / Company"
                      style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                    />
                    <span style={{ ...fieldLabel, minWidth: 45 }}>Phone:</span>
                    <input
                      type="text"
                      value={shippingPhone}
                      onChange={(e) => setShippingPhone(e.target.value)}
                      placeholder="Contact"
                      style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                    />
                  </div>
                  <div style={fieldRow}>
                    <span style={fieldLabel}>Address:</span>
                    <textarea
                      rows={2}
                      value={shippingAddress}
                      onChange={(e) => setShippingAddress(e.target.value)}
                      placeholder="Delivery address..."
                      style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem', resize: 'none', height: 42 }}
                    />
                  </div>
                  <div style={fieldRow}>
                    <span style={fieldLabel}>Carrier:</span>
                    <input
                      type="text"
                      value={carrier}
                      onChange={(e) => setCarrier(e.target.value)}
                      placeholder="Blue Dart, Porter..."
                      style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Details section */}
          <div style={sectionStyle}>
            <div style={sectionHead}>Details</div>
            <div style={{ background: 'var(--bg-card)', padding: '0.3rem 0' }}>
              <div style={fieldRow}>
                <span style={fieldLabel}>Number:</span>
                <input
                  type="text"
                  disabled={!isEditingNum}
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem', fontWeight: 700, color: 'var(--primary-400)' }}
                />
                <button
                  type="button"
                  onClick={() => setIsEditingNum(!isEditingNum)}
                  style={{ ...toolBtn, padding: '0.22rem 0.45rem', fontSize: '0.68rem' }}
                >
                  {isEditingNum ? '🔒' : '✏️'}
                </button>
                <span style={{ ...fieldLabel, minWidth: 72, textAlign: 'right' }}>
                  {activeDocType === 'QUOTATION'
                    ? 'Quote Date:'
                    : activeDocType === 'PROFORMA'
                    ? 'Proforma Date:'
                    : activeDocType === 'CREDIT_INVOICE'
                    ? 'Credit Date:'
                    : 'Invoice Date:'}
                </span>
                <input
                  type="text"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                  placeholder="DD-MM-YYYY"
                />
              </div>
              {(fieldSettings.purchaseOrder.form || fieldSettings.dueDate.form) && (
                <div style={fieldRow}>
                  {fieldSettings.purchaseOrder.form && (
                    <>
                      <span style={fieldLabel}>Purchase Order:</span>
                      <input
                        type="text"
                        value={purchaseOrder}
                        onChange={(e) => setPurchaseOrder(e.target.value)}
                        placeholder="PO-2026-001"
                        style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                      />
                    </>
                  )}
                  {fieldSettings.dueDate.form && (
                    <>
                      <span style={{ ...fieldLabel, minWidth: 56, textAlign: 'right' }}>
                        {activeDocType === 'QUOTATION' || activeDocType === 'PROFORMA' ? 'Valid Until:' : 'Due Date:'}
                      </span>
                      <div style={{ display: 'flex', flex: 1, gap: '2px' }}>
                        <input
                          type="text"
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                          placeholder="DD-MM-YYYY"
                        />
                        {[0,7,15,30].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setDueDate(dueFormatted(d))}
                            style={{ ...toolBtn, padding: '0.15rem 0.28rem', fontSize: '0.62rem', border: '1px solid var(--border-subtle)' }}
                          >
                            {d === 0 ? 'T' : `+${d}`}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
              {(fieldSettings.paymentMethod.form || fieldSettings.salesperson.form) && (
                <div style={fieldRow}>
                  {fieldSettings.paymentMethod.form && activeDocType !== 'QUOTATION' && (
                    <>
                      <span style={fieldLabel}>Payment Method:</span>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                      >
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI / GPay / PhonePe</option>
                        <option value="Bank Transfer">Bank Transfer (NEFT/RTGS)</option>
                        <option value="Card">Debit / Credit Card</option>
                        <option value="Cheque">Cheque</option>
                        <option value="Other">Other</option>
                      </select>
                    </>
                  )}
                  {fieldSettings.salesperson.form && (
                    <>
                      <span style={{ ...fieldLabel, minWidth: 75, textAlign: 'right' }}>Salesperson:</span>
                      <input
                        type="text"
                        value={salesperson}
                        onChange={(e) => setSalesperson(e.target.value)}
                        placeholder="Agent..."
                        style={{ ...inputStyle, flex: 1, padding: '0.25rem 0.4rem' }}
                      />
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ── ROW 2: Action toolbar ──────────────────────────────── */}
        <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" onClick={handleAddItem} style={{ ...toolBtn, color: 'var(--primary-400)', borderColor: 'var(--primary-500)' }}>
            <Plus size={13} color="var(--primary-400)" /> Add item
          </button>
          <button
            type="button"
            onClick={() => {
              const lastItem = items[items.length - 1];
              if (lastItem) handleDeleteItem(lastItem.id);
            }}
            style={{ ...toolBtn, color: 'var(--danger)', borderColor: 'var(--danger)' }}
          >
            <Trash2 size={13} color="var(--danger)" /> Delete
          </button>
          {/* Discount - inline toggle */}
          {fieldSettings.invoiceDiscount.form && (activeToolField === 'discount' ? (
            <input
              type="number"
              min="0"
              step="0.01"
              autoFocus
              value={toolFieldDraft}
              placeholder="Discount"
              onChange={(e) => setToolFieldDraft(e.target.value)}
              onBlur={commitToolField}
              onKeyDown={(e) => { if (e.key === 'Enter') commitToolField(); if (e.key === 'Escape') { setActiveToolField(null); setToolFieldDraft(''); } }}
              style={{
                ...toolBtn,
                border: '1.5px solid var(--primary-500)',
                color: 'var(--primary-400)',
                background: 'color-mix(in srgb, var(--primary-500) 8%, var(--bg-card))',
                width: 110,
                textAlign: 'right',
                fontWeight: 700,
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => openToolField('discount', invDiscount)}
              style={{ ...toolBtn, color: invDiscount ? 'var(--primary-400)' : undefined, borderColor: invDiscount ? 'var(--primary-500)' : undefined }}
            >
              <Tag size={13} /> Discount{invDiscount > 0 ? ` ₹${invDiscount}` : ''}
            </button>
          ))}

          {/* Shipment - inline toggle */}
          {fieldSettings.shipment.form && (activeToolField === 'shipment' ? (
            <input
              type="number"
              min="0"
              step="0.01"
              autoFocus
              value={toolFieldDraft}
              placeholder="Shipment"
              onChange={(e) => setToolFieldDraft(e.target.value)}
              onBlur={commitToolField}
              onKeyDown={(e) => { if (e.key === 'Enter') commitToolField(); if (e.key === 'Escape') { setActiveToolField(null); setToolFieldDraft(''); } }}
              style={{
                ...toolBtn,
                border: '1.5px solid var(--info)',
                color: 'var(--info)',
                background: 'color-mix(in srgb, var(--info) 8%, var(--bg-card))',
                width: 110,
                textAlign: 'right',
                fontWeight: 700,
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => openToolField('shipment', shippingCharge)}
              style={{ ...toolBtn, color: shippingCharge ? 'var(--info)' : undefined, borderColor: shippingCharge ? 'var(--info)' : undefined }}
            >
              <Truck size={13} /> Shipment{shippingCharge > 0 ? ` ₹${shippingCharge}` : ''}
            </button>
          ))}

          {/* Stamp Duty - inline toggle */}
          {fieldSettings.stampDuty.form && (activeToolField === 'stampduty' ? (
            <input
              type="number"
              min="0"
              step="0.01"
              autoFocus
              value={toolFieldDraft}
              placeholder="Stamp Duty"
              onChange={(e) => setToolFieldDraft(e.target.value)}
              onBlur={commitToolField}
              onKeyDown={(e) => { if (e.key === 'Enter') commitToolField(); if (e.key === 'Escape') { setActiveToolField(null); setToolFieldDraft(''); } }}
              style={{
                ...toolBtn,
                border: '1.5px solid var(--warning)',
                color: 'var(--warning)',
                background: 'color-mix(in srgb, var(--warning) 8%, var(--bg-card))',
                width: 120,
                textAlign: 'right',
                fontWeight: 700,
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => openToolField('stampduty', stampDuty)}
              style={{ ...toolBtn, color: stampDuty ? 'var(--warning)' : undefined, borderColor: stampDuty ? 'var(--warning)' : undefined }}
            >
              <CheckCircle2 size={13} /> Stamp Duty{stampDuty > 0 ? ` ₹${stampDuty}` : ''}
            </button>
          ))}
          {activeDocType !== 'QUOTATION' && (
            <button
              type="button"
              onClick={handlePaidInFull}
              style={{ ...toolBtn, color: 'var(--success)', borderColor: 'var(--success)' }}
            >
              <Coins size={13} color="var(--success)" /> {activeDocType === 'CREDIT_INVOICE' ? 'Refunded in full' : 'Paid in full'}
            </button>
          )}
        </div>

        {/* ── ROW 3: Content tabs + table/notes area ─────────────── */}
        <div style={{ border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
          {/* Tab bar */}
          <div style={{ display: 'flex', background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-medium)' }}>
            {(activeDocType === 'QUOTATION'
              ? (['items', 'message', 'notes'] as const)
              : (['items', 'payments', 'message', 'notes'] as const)
            ).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setContentTab(tab)}
                style={tabBtnStyle(contentTab === tab)}
              >
                {tab === 'items' ? `Items (${items.length})` :
                 tab === 'payments' ? 'Payments' :
                 tab === 'message' ? 'Message' : 'Additional notes'}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div style={{ background: 'var(--bg-card)' }}>
            {contentTab === 'items' && (
              <div style={{ overflowX: 'auto', maxHeight: '195px', overflowY: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: 820, fontSize: '0.78rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-medium)', color: 'var(--text-muted)', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.04em', position: 'sticky', top: 0, zIndex: 2 }}>
                      <th style={{ padding: '0.38rem 0.35rem', width: 28, textAlign: 'center' }}>#</th>
                      <th style={{ padding: '0.38rem 0.5rem', width: '25%' }}>Item</th>
                      <th style={{ padding: '0.38rem 0.4rem', width: '18%' }}>Description</th>
                      <th style={{ padding: '0.38rem 0.35rem', width: 60, textAlign: 'right' }}>Quantity</th>
                      {fieldSettings.units.form && <th style={{ padding: '0.38rem 0.35rem', width: 55, textAlign: 'center' }}>Units</th>}
                      <th style={{ padding: '0.38rem 0.4rem', width: 90, textAlign: 'right' }}>Unit price</th>
                      {fieldSettings.discount.form && <th style={{ padding: '0.38rem 0.35rem', width: 75, textAlign: 'right' }}>Discount</th>}
                      {fieldSettings.taxPercent.form && <th style={{ padding: '0.38rem 0.35rem', width: 55, textAlign: 'right' }}>Tax %</th>}
                      {fieldSettings.taxAmount.form && <th style={{ padding: '0.38rem 0.4rem', width: 75, textAlign: 'right' }}>Tax amount</th>}
                      <th style={{ padding: '0.38rem 0.4rem', width: 85, textAlign: 'right' }}>Sub-Total</th>
                      <th style={{ padding: '0.38rem 0.4rem', width: 85, textAlign: 'right' }}>Total</th>
                      <th style={{ padding: '0.38rem 0.25rem', width: 26, textAlign: 'center' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, idx) => {
                      const tax = calcItemTax(it);
                      const lineTot = calcItemTotal(it);
                      const lineSub = lineTot - tax;
                      return (
                        <tr
                          key={it.id}
                          style={{
                            borderBottom: '1px solid var(--border-subtle)',
                            background: idx % 2 === 0 ? 'transparent' : 'color-mix(in srgb, var(--text-primary) 1.5%, transparent)',
                          }}
                        >
                          <td style={{ padding: '0.3rem 0.25rem', textAlign: 'center', color: 'var(--text-muted)' }}>{idx + 1}</td>
                          <td style={{ padding: '0.3rem 0.4rem' }}>
                            <input
                              type="text"
                              list={`item-list-${it.id}`}
                              value={it.name}
                              onChange={(e) => handleSelectProduct(it.id, e.target.value)}
                              placeholder="Item name..."
                              style={{ ...inputStyle, padding: '0.2rem 0.35rem', fontWeight: 600 }}
                            />
                            <datalist id={`item-list-${it.id}`}>
                              {products.map((p) => (
                                <option key={p.id} value={p.name}>
                                  ₹{p.sellingPrice} (GST {p.taxRate}%)
                                </option>
                              ))}
                            </datalist>
                          </td>
                          <td style={{ padding: '0.3rem 0.35rem' }}>
                            <input
                              type="text"
                              value={it.description || ''}
                              onChange={(e) => updateItem(it.id, { description: e.target.value })}
                              placeholder="Remarks"
                              style={{ ...inputStyle, padding: '0.2rem 0.35rem', color: 'var(--text-secondary)' }}
                            />
                          </td>
                          <td style={{ padding: '0.3rem 0.25rem' }}>
                            <input
                              type="number"
                              min="1"
                              value={it.quantity}
                              onChange={(e) => updateItem(it.id, { quantity: parseFloat(e.target.value) || 1 })}
                              style={{ ...inputStyle, padding: '0.2rem 0.3rem', textAlign: 'right', width: 55 }}
                            />
                          </td>
                          {fieldSettings.units.form && (
                            <td style={{ padding: '0.3rem 0.25rem', textAlign: 'center' }}>
                              <select
                                value={it.units || 'pcs'}
                                onChange={(e) => updateItem(it.id, { units: e.target.value })}
                                style={{ ...inputStyle, padding: '0.2rem 0.25rem', width: 50, textAlign: 'center' }}
                              >
                                {['pcs', 'kg', 'g', 'lt', 'ml', 'mtr', 'sqft', 'hr', 'day', 'set', 'box', 'nos'].map((u) => (
                                  <option key={u} value={u}>{u}</option>
                                ))}
                              </select>
                            </td>
                          )}
                          <td style={{ padding: '0.3rem 0.3rem' }}>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={it.unitPrice}
                              onChange={(e) => updateItem(it.id, { unitPrice: parseFloat(e.target.value) || 0 })}
                              style={{ ...inputStyle, padding: '0.2rem 0.3rem', textAlign: 'right', width: 80 }}
                            />
                          </td>
                          {fieldSettings.discount.form && (
                            <td style={{ padding: '0.3rem 0.25rem' }}>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={it.discountValue || 0}
                                onChange={(e) => updateItem(it.id, { discountValue: parseFloat(e.target.value) || 0 })}
                                style={{ ...inputStyle, padding: '0.2rem 0.3rem', textAlign: 'right', width: 65 }}
                              />
                            </td>
                          )}
                          {fieldSettings.taxPercent.form && (
                            <td style={{ padding: '0.3rem 0.25rem' }}>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.1"
                                value={it.taxRate}
                                onChange={(e) => updateItem(it.id, { taxRate: parseFloat(e.target.value) || 0 })}
                                style={{ ...inputStyle, padding: '0.2rem 0.25rem', textAlign: 'right', width: 48 }}
                              />
                            </td>
                          )}
                          {fieldSettings.taxAmount.form && (
                            <td style={{ padding: '0.3rem 0.35rem', textAlign: 'right', color: 'var(--text-secondary)' }}>₹{tax.toFixed(2)}</td>
                          )}
                          <td style={{ padding: '0.3rem 0.35rem', textAlign: 'right', color: 'var(--text-secondary)' }}>₹{lineSub.toFixed(2)}</td>
                          <td style={{ padding: '0.3rem 0.4rem', textAlign: 'right', fontWeight: 700, color: 'var(--primary-400)' }}>₹{lineTot.toFixed(2)}</td>
                          <td style={{ padding: '0.3rem 0.2rem', textAlign: 'center' }}>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(it.id)}
                              style={{ background: 'transparent', border: 'none', color: 'var(--danger)', cursor: 'pointer', padding: '0.15rem', display: 'inline-flex' }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {/* Empty rows to fill space */}
                    {Array.from({ length: Math.max(0, 4 - items.length) }).map((_, i) => (
                      <tr key={`empty-${i}`} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '0.55rem', color: 'var(--text-muted)', textAlign: 'center' }}>{items.length + i + 1}</td>
                        <td colSpan={11} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {contentTab === 'payments' && (
              <div style={{ padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: 120 }}>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>Payment tracking — use the Amount Paid field in the bottom bar to record payments.</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.83rem' }}>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Invoice Total:</span>
                  <strong>₹{invoiceTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                  <span style={{ color: 'var(--text-muted)' }}>|</span>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Paid:</span>
                  <strong>₹{totalPaid.toFixed(2)}</strong>
                  <span style={{ color: 'var(--text-muted)' }}>|</span>
                  <span style={{ color: balance <= 0 ? 'var(--success)' : 'var(--danger)', fontWeight: 700 }}>
                    {balance <= 0 ? '✓ Fully Paid' : `₹${balance.toFixed(2)} remaining`}
                  </span>
                </div>
              </div>
            )}

            {contentTab === 'message' && (
              <div style={{ padding: '0.55rem' }}>
                <label style={{ ...labelStyle, marginBottom: '0.3rem', display: 'block' }}>Customer Message (Printed on invoice)</label>
                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Thank you for your business! Mention bank/UPI details or payment links here..."
                  style={{ ...inputStyle, resize: 'none', height: 100 }}
                />
              </div>
            )}

            {contentTab === 'notes' && (
              <div style={{ padding: '0.55rem' }}>
                <label style={{ ...labelStyle, marginBottom: '0.3rem', display: 'block' }}>Terms &amp; Conditions / Internal Remarks</label>
                <textarea
                  rows={4}
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  placeholder="Goods once sold will not be taken back. Interest charged after due date..."
                  style={{ ...inputStyle, resize: 'none', height: 100 }}
                />
              </div>
            )}
          </div>
        </div>

        {/* ── ROW 4: Bottom financial strip ──────────────────────── */}
        <div style={{ border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', overflow: 'hidden', background: 'var(--bg-card)' }}>
          {/* Row 1 of bottom strip */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 0, borderBottom: '1px solid var(--border-medium)', padding: '0.22rem 0.6rem', flexWrap: 'nowrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', flex: 1 }}>
              <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Sub-Total:</span>
              <span style={{ fontWeight: 700, background: 'var(--bg-app)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: '0.1rem 0.5rem', minWidth: 80, textAlign: 'right', display: 'inline-block' }}>
                ₹ {itemsSubtotal.toFixed(2)}
              </span>
              <span style={{ color: 'var(--text-muted)', fontWeight: 600, marginLeft: '0.5rem' }}>
                {activeDocType === 'QUOTATION'
                  ? 'Quote total:'
                  : activeDocType === 'PROFORMA'
                  ? 'Proforma total:'
                  : activeDocType === 'CREDIT_INVOICE'
                  ? 'Credit total:'
                  : 'Invoice total:'}
              </span>
              <span style={{ fontWeight: 700, background: 'var(--bg-app)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: '0.1rem 0.5rem', minWidth: 80, textAlign: 'right', display: 'inline-block' }}>
                ₹ {invoiceTotal.toFixed(2)}
              </span>
              {activeDocType !== 'QUOTATION' && (
                <>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 600, marginLeft: '0.5rem' }}>
                    {activeDocType === 'CREDIT_INVOICE' ? 'Refunded:' : 'Paid:'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={totalPaid}
                    onChange={(e) => setAmountPaidManual(Math.max(0, parseFloat(e.target.value) || 0))}
                    style={{ ...inputStyle, width: 90, padding: '0.1rem 0.4rem', textAlign: 'right', fontWeight: 700 }}
                  />
                </>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: '0.3rem 1.1rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                title="Save invoice and open print preview"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.3rem 0.95rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'color-mix(in srgb, var(--primary-500) 15%, var(--bg-card))',
                  color: 'var(--primary-500)',
                  border: '1px solid var(--primary-500)',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Printer size={13} />
                <span>Save & Print</span>
              </button>
              <button
                type="button"
                onClick={() => handleSave(false)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.3rem 1.25rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'linear-gradient(135deg, var(--primary-500), var(--primary-600))',
                  color: '#fff',
                  border: 'none',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(99,102,241,0.35)',
                }}
              >
                <Check size={13} />
                {invoiceToEdit ? 'Save' : 'Save'}
              </button>
            </div>
          </div>
          {/* Row 2 of bottom strip (hidden for Quotations since no payment is due) */}
          {activeDocType !== 'QUOTATION' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', padding: '0.22rem 0.6rem' }}>
            <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
              {activeDocType === 'CREDIT_INVOICE' ? 'Credit due:' : 'Total due:'}
            </span>
            <span
              style={{
                fontWeight: 700,
                background: balance <= 0 ? 'color-mix(in srgb, var(--success) 18%, var(--bg-app))' : 'var(--bg-app)',
                border: `1px solid ${balance <= 0 ? 'var(--success)' : 'var(--border-subtle)'}`,
                borderRadius: 'var(--radius-sm)',
                padding: '0.1rem 0.5rem',
                minWidth: 80,
                textAlign: 'right',
                display: 'inline-block',
                color: balance <= 0 ? 'var(--success)' : 'var(--text-primary)',
              }}
            >
              ₹ {balance.toFixed(2)}
            </span>
            <span style={{ color: 'var(--text-muted)', fontWeight: 600, marginLeft: '0.5rem' }}>Balance:</span>
            <span
              style={{
                fontWeight: 700,
                background: balance <= 0 ? 'color-mix(in srgb, var(--success) 18%, var(--bg-app))' : 'var(--bg-app)',
                border: `1px solid ${balance <= 0 ? 'var(--success)' : 'var(--border-subtle)'}`,
                borderRadius: 'var(--radius-sm)',
                padding: '0.1rem 0.5rem',
                minWidth: 80,
                textAlign: 'right',
                display: 'inline-block',
                color: balance <= 0 ? 'var(--success)' : 'var(--text-primary)',
              }}
            >
              ₹ {balance.toFixed(2)}
            </span>
            <span style={{ color: 'var(--text-muted)', fontWeight: 600, marginLeft: '0.5rem' }}>Previous balance:</span>
            <span
              style={{
                fontWeight: 600,
                background: 'var(--bg-app)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.1rem 0.5rem',
                minWidth: 80,
                textAlign: 'right',
                display: 'inline-block',
                color: 'var(--text-muted)',
              }}
            >
              ₹ 0.00
            </span>
          </div>
          )}
        </div>

        {/* ── Add New Customer Quick Modal ────────────────────────── */}
        {showAddCustomerModal && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              background: 'rgba(0, 0, 0, 0.6)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-lg)', padding: '1.5rem', width: 380 }}>
              <h3 style={{ margin: '0 0 1rem 0', fontSize: '1rem', fontWeight: 700 }}>Add New Customer</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div>
                  <label style={labelStyle}>Customer Name *</label>
                  <input type="text" value={newCustName} onChange={(e) => setNewCustName(e.target.value)} placeholder="Full name or company" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Phone</label>
                  <input type="text" value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)} placeholder="+91 98471 23456" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>City</label>
                  <input type="text" value={newCustCity} onChange={(e) => setNewCustCity(e.target.value)} placeholder="City" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Address</label>
                  <textarea rows={2} value={newCustAddress} onChange={(e) => setNewCustAddress(e.target.value)} placeholder="Street address..." style={{ ...inputStyle, resize: 'vertical' }} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowAddCustomerModal(false)} style={{ padding: '0.5rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 600 }}>Cancel</button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!newCustName.trim()) return;
                    try {
                      const created = await addCustomer({ name: newCustName.trim(), phone: newCustPhone, city: newCustCity, address: newCustAddress, email: '', taxNumber: '' });
                      selectCustomer(created);
                      setShowAddCustomerModal(false);
                      setNewCustName(''); setNewCustPhone(''); setNewCustCity(''); setNewCustAddress('');
                      toast.success(`Customer "${created.name}" added`);
                    } catch (err: any) {
                      toast.error(err?.response?.data?.message || 'Failed to add customer');
                    }
                  }}
                  style={{ padding: '0.5rem 1.25rem', borderRadius: 'var(--radius-md)', background: 'linear-gradient(135deg, var(--primary-500), var(--primary-600))', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 700 }}
                >
                  Add Customer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ══ Custom Prompt Dialog (modal mode) ══ */}
        {promptDialog.open && (
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onClick={closePromptDialog}
          >
            <div
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-lg)', boxShadow: '0 20px 60px rgba(0,0,0,0.4)', padding: '1.5rem', width: 340, display: 'flex', flexDirection: 'column', gap: '1rem' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{ width: 32, height: 32, borderRadius: 'var(--radius-md)', background: 'color-mix(in srgb, var(--primary-500) 15%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ fontSize: '1rem' }}>₹</span>
                  </div>
                  <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>{promptDialog.title}</h3>
                </div>
                <button type="button" onClick={closePromptDialog} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0.2rem', lineHeight: 1, fontSize: '1.3rem' }}>×</button>
              </div>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: '0.45rem' }}>{promptDialog.label}</label>
                <div style={{ position: 'relative' }}>
                  <span style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', fontSize: '0.9rem', color: 'var(--text-muted)', fontWeight: 600 }}>₹</span>
                  <input
                    type="number" min="0" step="0.01" autoFocus
                    value={promptDialog.value}
                    onChange={(e) => setPromptDialog((p) => ({ ...p, value: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { promptDialog.onConfirm(parseFloat(promptDialog.value) || 0); closePromptDialog(); }
                      else if (e.key === 'Escape') { closePromptDialog(); }
                    }}
                    style={{ width: '100%', padding: '0.65rem 0.75rem 0.65rem 2rem', background: 'var(--bg-app)', border: '2px solid var(--primary-500)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', fontSize: '1.1rem', fontWeight: 700, outline: 'none', boxSizing: 'border-box', textAlign: 'right' }}
                  />
                </div>
                <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.72rem', color: 'var(--text-muted)' }}>Press Enter to confirm or Escape to cancel</p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                <button type="button" onClick={closePromptDialog} style={{ padding: '0.55rem 1.1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-medium)', background: 'var(--bg-app)', color: 'var(--text-secondary)', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer' }}>Cancel</button>
                <button
                  type="button"
                  onClick={() => { promptDialog.onConfirm(parseFloat(promptDialog.value) || 0); closePromptDialog(); }}
                  style={{ padding: '0.55rem 1.4rem', borderRadius: 'var(--radius-md)', background: 'linear-gradient(135deg, var(--primary-500), var(--primary-600))', color: '#fff', border: 'none', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', boxShadow: '0 3px 10px rgba(99,102,241,0.35)' }}
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }


  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', paddingBottom: '2rem' }}>

      {/* ── Top Header & Actions (Page Mode Only) ─────────────────── */}
      {!isModal && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            paddingBottom: '0.5rem',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button
              onClick={onClose}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 36,
                height: 36,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
              title="Back to Sales"
            >
              <ArrowLeft size={16} />
            </button>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700 }}>
                  {invoiceToEdit ? 'Edit Invoice' : 'New Tax Invoice'}
                </h1>
                <span
                  style={{
                    padding: '0.2rem 0.6rem',
                    borderRadius: 'var(--radius-full)',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    background: 'color-mix(in srgb, var(--primary-500) 15%, transparent)',
                    color: 'var(--primary-400)',
                  }}
                >
                  #{invoiceNumber}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                SIGNAL Advertising Experts • Invoicing &amp; Billing Studio
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '0.55rem 1rem',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-medium)',
                color: 'var(--text-secondary)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={() => handlePaidInFull()}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.55rem 1rem',
                borderRadius: 'var(--radius-md)',
                background: 'color-mix(in srgb, var(--success) 14%, var(--bg-card))',
                border: '1px solid var(--success)',
                color: 'var(--success)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Coins size={14} />
              <span>Mark Paid in Full</span>
            </button>

            <button
              type="button"
              onClick={() => handleSave(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.55rem 1.25rem',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-medium)',
                fontSize: '0.875rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Printer size={16} color="var(--primary-500)" />
              <span>Save & Print</span>
            </button>

            <button
              type="button"
              onClick={() => handleSave(false)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.55rem 1.4rem',
                borderRadius: 'var(--radius-md)',
                background: 'linear-gradient(135deg, var(--primary-500), var(--primary-600))',
                color: '#ffffff',
                border: 'none',
                fontSize: '0.875rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(99, 102, 241, 0.35)',
              }}
            >
              <Check size={16} />
              <span>{invoiceToEdit ? 'Save Changes' : 'Save & Issue Invoice'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Top Grid: Customer Panel & Invoice Details Panel ───────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem' }}>

        {/* ── Customer Card ── */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Building2 size={18} color="var(--primary-400)" />
              <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>Customer Details</span>
            </div>
            <div style={{ display: 'flex', background: 'var(--bg-app)', padding: '2px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
              {(['billing', 'shipping'] as AddressTab[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setAddrTab(tab)}
                  style={{ padding: '0.28rem 0.75rem', borderRadius: 'var(--radius-sm)', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer', background: addrTab === tab ? 'var(--bg-card)' : 'transparent', color: addrTab === tab ? 'var(--text-primary)' : 'var(--text-muted)', boxShadow: addrTab === tab ? 'var(--shadow-sm)' : 'none', transition: 'all 0.15s', border: 'none' }}
                >
                  {tab === 'billing' ? 'Billing Address' : 'Shipping Address'}
                </button>
              ))}
            </div>
          </div>

          {addrTab === 'billing' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label style={labelStyle}>Customer Name *</label>
                  <button
                    type="button"
                    onClick={() => setShowAddCustomerModal(true)}
                    style={{ fontSize: '0.7rem', color: 'var(--primary-400)', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '2px', marginBottom: '0.35rem', background: 'none', border: 'none' }}
                  >
                    <Plus size={11} /> New Customer
                  </button>
                </div>
                <div style={{ position: 'relative' }}>
                  <input
                    type="text"
                    list="customer-suggestions-page"
                    value={customerName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomerName(val);
                      const c = customers.find((cu) => cu.name.toLowerCase() === val.toLowerCase());
                      if (c) selectCustomer(c);
                    }}
                    placeholder="Search or type customer name..."
                    style={inputStyle}
                  />
                  <datalist id="customer-suggestions-page">
                    {customers.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={labelStyle}>Phone Number</label>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+91 98471 23456"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>GSTIN / Tax ID</label>
                  <input
                    type="text"
                    value={customerTaxId}
                    onChange={(e) => setCustomerTaxId(e.target.value)}
                    placeholder="e.g. 32AABCK1234F1Z8"
                    style={inputStyle}
                  />
                </div>
              </div>

              {isModal ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '0.35rem' }}>
                  <div>
                    <label style={labelStyle}>Street Address</label>
                    <input
                      type="text"
                      value={billingAddress}
                      onChange={(e) => setBillingAddress(e.target.value)}
                      placeholder="Street, locality..."
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>City / PIN</label>
                    <input
                      type="text"
                      value={billingCity ? `${billingCity}${billingPincode ? ' - ' + billingPincode : ''}` : ''}
                      onChange={(e) => {
                        const parts = e.target.value.split('-');
                        setBillingCity(parts[0]?.trim() || '');
                        if (parts[1]) setBillingPincode(parts[1].trim());
                      }}
                      placeholder="City - PIN"
                      style={inputStyle}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <label style={labelStyle}>Billing Street Address</label>
                    <textarea
                      rows={2}
                      value={billingAddress}
                      onChange={(e) => setBillingAddress(e.target.value)}
                      placeholder="Street, locality, building..."
                      style={{ ...inputStyle, resize: 'vertical' }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.6rem' }}>
                    <div>
                      <label style={labelStyle}>City</label>
                      <input
                        type="text"
                        value={billingCity}
                        onChange={(e) => setBillingCity(e.target.value)}
                        placeholder="City"
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>State</label>
                      <input
                        type="text"
                        value={billingState}
                        onChange={(e) => setBillingState(e.target.value)}
                        placeholder="State"
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>PIN Code</label>
                      <input
                        type="text"
                        value={billingPincode}
                        onChange={(e) => setBillingPincode(e.target.value)}
                        placeholder="676552"
                        style={inputStyle}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: isModal ? '0.35rem' : '0.85rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isModal ? '0.35rem' : '0.75rem' }}>
                <div>
                  <label style={labelStyle}>Recipient Name</label>
                  <input
                    type="text"
                    value={shippingRecipient}
                    onChange={(e) => setShippingRecipient(e.target.value)}
                    placeholder="Recipient / Company"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Delivery Phone</label>
                  <input
                    type="text"
                    value={shippingPhone}
                    onChange={(e) => setShippingPhone(e.target.value)}
                    placeholder="Contact number"
                    style={inputStyle}
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Shipping Address</label>
                <input
                  type="text"
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="Delivery address..."
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isModal ? '0.35rem' : '0.75rem' }}>
                <div>
                  <label style={labelStyle}>Carrier / Transport</label>
                  <input
                    type="text"
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                    placeholder="e.g. Blue Dart, Porter"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Shipping Charge (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={shippingCharge}
                    onChange={(e) => setShippingCharge(parseFloat(e.target.value) || 0)}
                    style={inputStyle}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── Invoice Details Card ── */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: isModal ? '0.35rem' : '1rem' }}>
            <FileText size={isModal ? 15 : 18} color="var(--primary-400)" />
            <span style={{ fontSize: isModal ? '0.86rem' : '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>Invoice Metadata</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            <div>
              <label style={labelStyle}>Invoice Number</label>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                <input
                  type="text"
                  disabled={!isEditingNum}
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  style={{
                    ...inputStyle,
                    fontWeight: 700,
                    color: 'var(--primary-400)',
                    background: isEditingNum ? 'var(--bg-app)' : 'color-mix(in srgb, var(--primary-500) 8%, var(--bg-app))',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setIsEditingNum(!isEditingNum)}
                  style={{
                    padding: '0 0.6rem',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-medium)',
                    background: 'var(--bg-app)',
                    color: 'var(--text-secondary)',
                    fontSize: '0.75rem',
                    cursor: 'pointer',
                  }}
                >
                  {isEditingNum ? 'Lock' : 'Edit'}
                </button>
              </div>
            </div>

            <div>
              <label style={labelStyle}>Purchase Order (PO)</label>
              <input
                type="text"
                value={purchaseOrder}
                onChange={(e) => setPurchaseOrder(e.target.value)}
                placeholder="PO-2026-001"
                style={inputStyle}
              />
            </div>

            <div>
              <label style={labelStyle}>Invoice Date</label>
              <input
                type="text"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                style={inputStyle}
                placeholder="DD-MM-YYYY"
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={labelStyle}>Due Date</label>
                <div style={{ display: 'flex', gap: '4px', marginBottom: '0.35rem' }}>
                  {[
                    { label: 'Today', days: 0 },
                    { label: '+7d', days: 7 },
                    { label: '+15d', days: 15 },
                    { label: '+30d', days: 30 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setDueDate(dueFormatted(p.days))}
                      style={{
                        fontSize: '0.68rem',
                        padding: '1px 5px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-app)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="text"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                style={inputStyle}
                placeholder="DD-MM-YYYY"
              />
            </div>

            <div>
              <label style={labelStyle}>Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                style={inputStyle}
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI / GPay / PhonePe</option>
                <option value="Bank Transfer">Bank Transfer (NEFT/RTGS)</option>
                <option value="Card">Debit / Credit Card</option>
                <option value="Cheque">Cheque</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label style={labelStyle}>Salesperson / Agent</label>
              <input
                type="text"
                value={salesperson}
                onChange={(e) => setSalesperson(e.target.value)}
                placeholder="e.g. In-Store / Standard"
                style={inputStyle}
              />
            </div>
          </div>
        </div>

      </div>

      {/* ── Line Items Spreadsheet Card (World-Class UX) ──────────── */}
      <div style={cardStyle}>
        {isModal ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem', flexWrap: 'wrap', gap: '0.35rem' }}>
            <div style={{ display: 'flex', gap: '3px', background: 'var(--bg-app)', padding: '2px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
              <button
                type="button"
                onClick={() => setMiddleTab('items')}
                style={{
                  padding: '0.2rem 0.65rem',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  background: middleTab === 'items' ? 'var(--bg-card)' : 'transparent',
                  color: middleTab === 'items' ? 'var(--text-primary)' : 'var(--text-muted)',
                  border: 'none',
                  cursor: 'pointer',
                  boxShadow: middleTab === 'items' ? 'var(--shadow-sm)' : 'none',
                }}
              >
                Line Items ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setMiddleTab('notes')}
                style={{
                  padding: '0.2rem 0.65rem',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  background: middleTab === 'notes' ? 'var(--bg-card)' : 'transparent',
                  color: middleTab === 'notes' ? 'var(--text-primary)' : 'var(--text-muted)',
                  border: 'none',
                  cursor: 'pointer',
                  boxShadow: middleTab === 'notes' ? 'var(--shadow-sm)' : 'none',
                }}
              >
                Notes &amp; Terms {message ? '•' : ''}
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleAddItem}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.22rem 0.6rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'color-mix(in srgb, var(--primary-500) 12%, var(--bg-card))',
                  border: '1px solid var(--primary-500)',
                  color: 'var(--primary-400)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Plus size={12} /> Add Item
              </button>
              <button
                type="button"
                onClick={() => openPromptDialog('Invoice Discount', 'Discount amount (₹)', invDiscount, setInvDiscount)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.22rem 0.55rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Tag size={12} color="var(--primary-400)" />
                Discount {invDiscount ? `(₹${invDiscount})` : ''}
              </button>
              <button
                type="button"
                onClick={() => openPromptDialog('Shipment Charge', 'Freight / shipping charge (₹)', shippingCharge, setShippingCharge)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.22rem 0.55rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Truck size={12} color="var(--info)" />
                Shipping {shippingCharge ? `(₹${shippingCharge})` : ''}
              </button>
              <button
                type="button"
                onClick={() => handlePaidInFull()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.22rem 0.55rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'color-mix(in srgb, var(--success) 14%, var(--bg-card))',
                  border: '1px solid var(--success)',
                  color: 'var(--success)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Coins size={12} />
                Paid in Full
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Line Items &amp; Services</h2>
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Add items, quantities, discounts, and GST rates. Press Enter or click + Add to insert new rows.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => openPromptDialog('Invoice Discount', 'Discount amount (₹)', invDiscount, setInvDiscount)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.38rem 0.8rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Tag size={13} color="var(--primary-400)" />
                <span>Discount ({invDiscount ? `₹${invDiscount}` : 'None'})</span>
              </button>

              <button
                type="button"
                onClick={() => openPromptDialog('Shipment Charge', 'Freight / shipping charge (₹)', shippingCharge, setShippingCharge)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.38rem 0.8rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-medium)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Truck size={13} color="var(--info)" />
                <span>Shipping ({shippingCharge ? `₹${shippingCharge}` : 'None'})</span>
              </button>
            </div>
          </div>
        )}

        {/* Spreadsheet Table or Notes */}
        {isModal && middleTab === 'notes' ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem', height: '175px', padding: '0.4rem', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', boxSizing: 'border-box' }}>
            <div>
              <label style={labelStyle}>Customer Message (Printed on invoice)</label>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Thank you for your business! Bank/UPI details..."
                style={{ ...inputStyle, height: '115px', resize: 'none' }}
              />
            </div>
            <div>
              <label style={labelStyle}>Terms &amp; Conditions / Internal Remarks</label>
              <textarea
                rows={4}
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="Payment is due within payment terms..."
                style={{ ...inputStyle, height: '115px', resize: 'none' }}
              />
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto', maxHeight: isModal ? '175px' : undefined, overflowY: isModal ? 'auto' : undefined, border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: 840, fontSize: isModal ? '0.8rem' : '0.85rem' }}>
            <thead>
              <tr style={{ background: 'var(--bg-app)', borderBottom: '1px solid var(--border-medium)', color: 'var(--text-muted)', fontSize: isModal ? '0.68rem' : '0.74rem', textTransform: 'uppercase', letterSpacing: '0.04em', position: isModal ? 'sticky' : undefined, top: 0, zIndex: 2 }}>
                <th style={{ padding: '0.5rem 0.4rem', width: 34, textAlign: 'center' }}>#</th>
                <th style={{ padding: '0.5rem 0.6rem', width: '28%' }}>Item / Product</th>
                <th style={{ padding: '0.5rem 0.5rem', width: '18%' }}>Description</th>
                <th style={{ padding: '0.5rem 0.4rem', width: 75, textAlign: 'right' }}>Qty</th>
                <th style={{ padding: '0.5rem 0.4rem', width: 65, textAlign: 'center' }}>Units</th>
                <th style={{ padding: '0.5rem 0.5rem', width: 110, textAlign: 'right' }}>Unit Price (₹)</th>
                <th style={{ padding: '0.5rem 0.4rem', width: 90, textAlign: 'right' }}>Discount</th>
                <th style={{ padding: '0.5rem 0.4rem', width: 75, textAlign: 'right' }}>GST %</th>
                <th style={{ padding: '0.5rem 0.5rem', width: 95, textAlign: 'right' }}>Tax (₹)</th>
                <th style={{ padding: '0.5rem 0.6rem', width: 115, textAlign: 'right' }}>Total (₹)</th>
                <th style={{ padding: '0.5rem 0.4rem', width: 36, textAlign: 'center' }}></th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => {
                const tax = calcItemTax(it);
                const lineTot = calcItemTotal(it);

                return (
                  <tr
                    key={it.id}
                    style={{
                      borderBottom: '1px solid var(--border-subtle)',
                      background: idx % 2 === 0 ? 'transparent' : 'color-mix(in srgb, var(--text-primary) 1.5%, transparent)',
                    }}
                  >
                    <td style={{ padding: '0.45rem 0.3rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                      {idx + 1}
                    </td>

                    {/* Product Name Autocomplete */}
                    <td style={{ padding: '0.45rem 0.5rem' }}>
                      <input
                        type="text"
                        list={`item-list-${it.id}`}
                        value={it.name}
                        onChange={(e) => handleSelectProduct(it.id, e.target.value)}
                        placeholder="Item name or service..."
                        style={{ ...inputStyle, padding: '0.42rem 0.6rem', fontWeight: 600 }}
                      />
                      <datalist id={`item-list-${it.id}`}>
                        {products.map((p) => (
                          <option key={p.id} value={p.name}>
                            ₹{p.sellingPrice} (GST {p.taxRate}%)
                          </option>
                        ))}
                      </datalist>
                    </td>

                    {/* Description */}
                    <td style={{ padding: '0.45rem 0.5rem' }}>
                      <input
                        type="text"
                        value={it.description || ''}
                        onChange={(e) => updateItem(it.id, { description: e.target.value })}
                        placeholder="Optional remarks"
                        style={{ ...inputStyle, padding: '0.42rem 0.6rem', color: 'var(--text-secondary)' }}
                      />
                    </td>

                    {/* Qty */}
                    <td style={{ padding: '0.45rem 0.3rem' }}>
                      <input
                        type="number"
                        min="1"
                        value={it.quantity}
                        onChange={(e) => updateItem(it.id, { quantity: Math.max(1, parseInt(e.target.value) || 1) })}
                        style={{ ...inputStyle, padding: '0.42rem 0.4rem', textAlign: 'right' }}
                      />
                    </td>

                    {/* Units */}
                    <td style={{ padding: '0.45rem 0.3rem' }}>
                      <input
                        type="text"
                        value={it.units || 'pcs'}
                        onChange={(e) => updateItem(it.id, { units: e.target.value })}
                        style={{ ...inputStyle, padding: '0.42rem 0.3rem', textAlign: 'center' }}
                      />
                    </td>

                    {/* Unit Price */}
                    <td style={{ padding: '0.45rem 0.3rem' }}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={it.unitPrice}
                        onChange={(e) => updateItem(it.id, { unitPrice: parseFloat(e.target.value) || 0 })}
                        style={{ ...inputStyle, padding: '0.42rem 0.5rem', textAlign: 'right' }}
                      />
                    </td>

                    {/* Discount */}
                    <td style={{ padding: '0.45rem 0.3rem' }}>
                      <div style={{ display: 'flex', gap: '2px' }}>
                        <input
                          type="number"
                          min="0"
                          value={it.discountValue}
                          onChange={(e) => updateItem(it.id, { discountValue: parseFloat(e.target.value) || 0 })}
                          style={{ ...inputStyle, padding: '0.42rem 0.3rem', textAlign: 'right', flex: 1 }}
                        />
                        <button
                          type="button"
                          onClick={() => updateItem(it.id, { discountType: it.discountType === 'FLAT' ? 'PERCENTAGE' : 'FLAT' })}
                          style={{
                            padding: '0 4px',
                            background: 'var(--bg-app)',
                            border: '1px solid var(--border-medium)',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.72rem',
                            cursor: 'pointer',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {it.discountType === 'FLAT' ? '₹' : '%'}
                        </button>
                      </div>
                    </td>

                    {/* GST % */}
                    <td style={{ padding: '0.45rem 0.3rem' }}>
                      <select
                        value={it.taxRate}
                        onChange={(e) => updateItem(it.id, { taxRate: parseFloat(e.target.value) || 0 })}
                        style={{ ...inputStyle, padding: '0.42rem 0.2rem', textAlign: 'right' }}
                      >
                        <option value="0">0%</option>
                        <option value="5">5%</option>
                        <option value="12">12%</option>
                        <option value="18">18%</option>
                        <option value="28">28%</option>
                      </select>
                    </td>

                    {/* Tax Amount */}
                    <td style={{ padding: '0.45rem 0.6rem', textAlign: 'right', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                      ₹{tax.toFixed(2)}
                    </td>

                    {/* Line Total */}
                    <td style={{ padding: '0.45rem 0.75rem', textAlign: 'right', fontWeight: 700, fontSize: '0.9rem', color: 'var(--primary-400)' }}>
                      ₹{lineTot.toFixed(2)}
                    </td>

                    {/* Delete */}
                    <td style={{ padding: '0.45rem 0.3rem', textAlign: 'center' }}>
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(it.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--danger)',
                          cursor: 'pointer',
                          padding: '0.2rem',
                          borderRadius: 'var(--radius-sm)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        title="Delete line"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        )}

        {/* Add item row CTA (Page mode only, modal has toolbar button) */}
        {!isModal && (
          <div style={{ marginTop: '0.75rem' }}>
            <button
              type="button"
              onClick={handleAddItem}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.5rem 1.1rem',
                borderRadius: 'var(--radius-md)',
                background: 'color-mix(in srgb, var(--primary-500) 12%, var(--bg-card))',
                border: '1px solid var(--primary-500)',
                color: 'var(--primary-400)',
                fontWeight: 600,
                fontSize: '0.83rem',
                cursor: 'pointer',
              }}
            >
              <Plus size={15} />
              <span>Add Line Item</span>
            </button>
          </div>
        )}
      </div>

      {/* ── Bottom Section: In Modal Mode: Single Horizontal Summary & Save Bar (Zero scroll needed!) ── */}
      {isModal ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.65rem',
            padding: '0.42rem 0.85rem',
            background: 'var(--bg-card)',
            border: '1px solid var(--border-medium)',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
            flexWrap: 'nowrap',
          }}
        >
          {/* Left / Center: Financial Details */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: '0.78rem', flexWrap: 'nowrap', minWidth: 0 }}>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Sub-Total: </span>
              <strong style={{ color: 'var(--text-primary)' }}>₹{itemsSubtotal.toFixed(2)}</strong>
            </div>

            {invDiscount > 0 && (
              <div style={{ color: 'var(--danger)' }}>
                <span>Disc: </span>
                <strong>-₹{Number(invDiscount).toFixed(2)}</strong>
              </div>
            )}

            <div>
              <span style={{ color: 'var(--text-muted)' }}>GST: </span>
              <strong style={{ color: 'var(--text-primary)' }}>+₹{itemsTax.toFixed(2)}</strong>
            </div>

            {shippingCharge > 0 && (
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Ship: </span>
                <strong style={{ color: 'var(--text-primary)' }}>+₹{Number(shippingCharge).toFixed(2)}</strong>
              </div>
            )}

            {/* Prominent Grand Total */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.2rem 0.65rem',
                borderRadius: 'var(--radius-sm)',
                background: 'color-mix(in srgb, var(--primary-500) 14%, transparent)',
                border: '1px solid var(--primary-500)',
              }}
            >
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total:</span>
              <span style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--primary-400)' }}>
                ₹{invoiceTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            {/* Inline Paid Amount */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Paid:</span>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', left: '6px', top: '50%', transform: 'translateY(-50%)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>₹</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={totalPaid}
                  onChange={(e) => setAmountPaidManual(Math.max(0, parseFloat(e.target.value) || 0))}
                  style={{
                    ...inputStyle,
                    width: '85px',
                    padding: '0.2rem 0.4rem 0.2rem 1.1rem',
                    textAlign: 'right',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                  }}
                />
              </div>
            </div>

            {/* Balance Badge */}
            <span
              style={{
                padding: '0.18rem 0.55rem',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.72rem',
                fontWeight: 700,
                background: balance <= 0 ? 'color-mix(in srgb, var(--success) 16%, transparent)' : 'color-mix(in srgb, var(--danger) 16%, transparent)',
                color: balance <= 0 ? 'var(--success)' : 'var(--danger)',
                border: `1px solid ${balance <= 0 ? 'var(--success)' : 'var(--danger)'}`,
              }}
            >
              {balance <= 0 ? '✓ Paid in Full' : `₹${balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })} Due`}
            </span>
          </div>

          {/* Right: Actions (Cancel, Save & Issue) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '0.42rem 0.85rem',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-app)',
                border: '1px solid var(--border-medium)',
                color: 'var(--text-secondary)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={() => handleSave(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.55rem 1.25rem',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-medium)',
                fontSize: '0.875rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Printer size={16} color="var(--primary-500)" />
              <span>Save & Print</span>
            </button>

            <button
              type="button"
              onClick={() => handleSave(false)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.45rem 1.25rem',
                borderRadius: 'var(--radius-md)',
                background: 'linear-gradient(135deg, var(--primary-500), var(--primary-600))',
                color: '#ffffff',
                border: 'none',
                fontSize: '0.84rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 3px 10px rgba(99, 102, 241, 0.35)',
              }}
            >
              <Check size={14} />
              <span>{invoiceToEdit ? 'Save Changes' : 'Save & Issue Invoice'}</span>
            </button>
          </div>
        </div>
      ) : (
        /* Full Page Mode: Original 2-card layout */
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem' }}>
          {/* Notes & Terms */}
          <div style={cardStyle}>
            <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Notes &amp; Payment Terms
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div>
                <label style={labelStyle}>Customer Message (Printed on invoice)</label>
                <textarea
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Thank you for your business! Mention bank/UPI details or payment links here..."
                  style={{ ...inputStyle, resize: 'vertical' }}
                />
              </div>

              <div>
                <label style={labelStyle}>Terms &amp; Conditions / Internal Remarks</label>
                <textarea
                  rows={3}
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  placeholder="Goods once sold will not be taken back. Interest charged after due date..."
                  style={{ ...inputStyle, resize: 'vertical' }}
                />
              </div>
            </div>
          </div>

          {/* Financial Summary Card */}
          <div
            style={{
              ...cardStyle,
              background: 'linear-gradient(145deg, var(--bg-card) 0%, color-mix(in srgb, var(--primary-500) 4%, var(--bg-card)) 100%)',
              border: '1px solid var(--border-medium)',
            }}
          >
            <h3 style={{ margin: '0 0 0.85rem 0', fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Invoice Summary
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                <span>Items Sub-Total:</span>
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>₹{itemsSubtotal.toFixed(2)}</span>
              </div>

              {invDiscount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', color: 'var(--danger)' }}>
                  <span>Invoice Discount:</span>
                  <span style={{ fontWeight: 600 }}>-₹{Number(invDiscount).toFixed(2)}</span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                <span>GST Tax Amount:</span>
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>+₹{itemsTax.toFixed(2)}</span>
              </div>

              {shippingCharge > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                  <span>Shipping &amp; Freight:</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>+₹{Number(shippingCharge).toFixed(2)}</span>
                </div>
              )}

              <div
                style={{
                  height: 1,
                  background: 'var(--border-medium)',
                  margin: '0.35rem 0',
                }}
              />

              {/* Grand Total */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>Grand Total:</span>
                <span style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--primary-400)' }}>
                  ₹{invoiceTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              {/* Amount Paid & Balance Tracking */}
              <div
                style={{
                  marginTop: '0.6rem',
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Amount Paid (₹):</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={totalPaid}
                    onChange={(e) => setAmountPaidManual(Math.max(0, parseFloat(e.target.value) || 0))}
                    style={{
                      ...inputStyle,
                      width: '110px',
                      padding: '0.32rem 0.5rem',
                      textAlign: 'right',
                      fontWeight: 600,
                    }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>Balance Due:</span>
                  <span
                    style={{
                      padding: '0.22rem 0.65rem',
                      borderRadius: 'var(--radius-full)',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      background: balance <= 0 ? 'color-mix(in srgb, var(--success) 16%, transparent)' : 'color-mix(in srgb, var(--danger) 16%, transparent)',
                      color: balance <= 0 ? 'var(--success)' : 'var(--danger)',
                      border: `1px solid ${balance <= 0 ? 'var(--success)' : 'var(--danger)'}`,
                    }}
                  >
                    {balance <= 0 ? '✓ Fully Settled' : `₹${balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })} Pending`}
                  </span>
                </div>
              </div>

              {/* Bottom Final CTA */}
              <button
                type="button"
                onClick={() => handleSave(false)}
                style={{
                  marginTop: '0.5rem',
                  padding: '0.75rem 1rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'linear-gradient(135deg, var(--primary-500), var(--primary-600))',
                  color: '#ffffff',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '0.92rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  boxShadow: '0 4px 14px rgba(99, 102, 241, 0.4)',
                }}
              >
                <Check size={18} />
                <span>{invoiceToEdit ? 'Update Invoice' : 'Issue Invoice Now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add New Customer Modal ──────────────────────────────────── */}
      {showAddCustomerModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            background: 'rgba(0, 0, 0, 0.6)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <form
            onSubmit={handleQuickAddCustomer}
            style={{
              width: '100%',
              maxWidth: '440px',
              background: 'var(--bg-card)',
              border: '1px solid var(--border-medium)',
              borderRadius: 'var(--radius-lg)',
              boxShadow: 'var(--shadow-lg)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '1rem 1.25rem',
                borderBottom: '1px solid var(--border-subtle)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Add New Customer</h3>
              <button
                type="button"
                onClick={() => setShowAddCustomerModal(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <label style={labelStyle}>Customer Name *</label>
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="e.g. MALABAR ENTERPRISES"
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Phone Number</label>
                <input
                  type="text"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  placeholder="+91 98471 00000"
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>City / Town</label>
                <input
                  type="text"
                  value={newCustCity}
                  onChange={(e) => setNewCustCity(e.target.value)}
                  placeholder="e.g. Edappal"
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Street Address</label>
                <textarea
                  rows={2}
                  value={newCustAddress}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                  placeholder="Main Road..."
                  style={{ ...inputStyle, resize: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(false)}
                  style={{
                    padding: '0.5rem 1rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-app)',
                    border: '1px solid var(--border-medium)',
                    color: 'var(--text-secondary)',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{
                    padding: '0.5rem 1.25rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--primary-500)',
                    color: '#fff',
                    border: 'none',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Save Customer
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      {/* ══ Custom Prompt Dialog (shared, replaces browser prompt) ══ */}
      {promptDialog.open && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(0,0,0,0.45)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onClick={closePromptDialog}
        >
          <div
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-medium)',
              borderRadius: 'var(--radius-lg)',
              boxShadow: '0 20px 60px rgba(0,0,0,0.4)',
              padding: '1.5rem',
              width: 340,
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{
                  width: 32, height: 32,
                  borderRadius: 'var(--radius-md)',
                  background: 'color-mix(in srgb, var(--primary-500) 15%, transparent)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <span style={{ fontSize: '1rem' }}>₹</span>
                </div>
                <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {promptDialog.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={closePromptDialog}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0.2rem', lineHeight: 1, fontSize: '1.1rem' }}
              >
                ×
              </button>
            </div>

            {/* Input */}
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: '0.45rem' }}>
                {promptDialog.label}
              </label>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', fontSize: '0.9rem', color: 'var(--text-muted)', fontWeight: 600 }}>₹</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  autoFocus
                  value={promptDialog.value}
                  onChange={(e) => setPromptDialog((p) => ({ ...p, value: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      promptDialog.onConfirm(parseFloat(promptDialog.value) || 0);
                      closePromptDialog();
                    } else if (e.key === 'Escape') {
                      closePromptDialog();
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '0.65rem 0.75rem 0.65rem 2rem',
                    background: 'var(--bg-app)',
                    border: '2px solid var(--primary-500)',
                    borderRadius: 'var(--radius-md)',
                    color: 'var(--text-primary)',
                    fontSize: '1.1rem',
                    fontWeight: 700,
                    outline: 'none',
                    boxSizing: 'border-box',
                    textAlign: 'right',
                  }}
                />
              </div>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.72rem', color: 'var(--text-muted)' }}>Press Enter to confirm or Escape to cancel</p>
            </div>

            {/* Actions */}
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={closePromptDialog}
                style={{
                  padding: '0.55rem 1.1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-medium)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-secondary)',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  promptDialog.onConfirm(parseFloat(promptDialog.value) || 0);
                  closePromptDialog();
                }}
                style={{
                  padding: '0.55rem 1.4rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'linear-gradient(135deg, var(--primary-500), var(--primary-600))',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  cursor: 'pointer',
                  boxShadow: '0 3px 10px rgba(99,102,241,0.35)',
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
