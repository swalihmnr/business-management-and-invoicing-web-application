import React, { useState, useMemo } from 'react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { useProductStore, type ProductItem } from '../../store/product.store';
import { useCategoryStore } from '../../store/category.store';
import { useNavigate } from 'react-router-dom';
import { Plus, Package, Edit2, Trash2, Search, AlertTriangle, Layers, CheckCircle2, ArrowRightLeft } from 'lucide-react';
import { toast } from 'sonner';
import { isMeaningfulName, isValidSku } from '../../utils/validation';

export const ProductsPage: React.FC = () => {
  const navigate = useNavigate();
  const { products, addProduct, updateProduct, deleteProduct } = useProductStore();
  const { categories: storeCategories, addCategory } = useCategoryStore();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  // Form states
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [sellingPrice, setSellingPrice] = useState<number>(0);
  const [purchasePrice, setPurchasePrice] = useState<number>(0);
  const [stock, setStock] = useState<number>(10);
  const [taxRate, setTaxRate] = useState<number>(18);
  const [unit, setUnit] = useState<string>('pcs');
  const [category, setCategory] = useState<string>('General');
  const [addingCat, setAddingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  // Categories list
  const categories = useMemo(() => {
    const fromStore = storeCategories.map((c) => c.name);
    const fromProducts = products.map((p) => p.category || 'General');
    const list = Array.from(new Set([...fromStore, ...fromProducts]));
    return ['All', ...list];
  }, [storeCategories, products]);

  // Filtered products
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchSearch =
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.sku.toLowerCase().includes(search.toLowerCase());
      const matchCat = selectedCategory === 'All' || (p.category || 'General') === selectedCategory;
      return matchSearch && matchCat;
    });
  }, [products, search, selectedCategory]);

  // Metrics
  const totalStockValue = useMemo(() => {
    return products.reduce((acc, p) => acc + p.sellingPrice * p.stock, 0);
  }, [products]);

  const lowStockCount = useMemo(() => {
    return products.filter((p) => p.stock <= (p.lowStockThreshold || 10)).length;
  }, [products]);

  // Open modal for creating a new product
  const handleOpenCreateModal = () => {
    setEditingProduct(null);
    setName('');
    setSku(`SKU-${Date.now().toString().slice(-4)}`);
    setSellingPrice(0);
    setPurchasePrice(0);
    setStock(10);
    setTaxRate(18);
    setUnit('pcs');
    setCategory('General');
    setModalOpen(true);
  };

  // Open modal for editing an existing product
  const handleOpenEditModal = (p: ProductItem) => {
    setEditingProduct(p);
    setName(p.name);
    setSku(p.sku);
    setSellingPrice(p.sellingPrice);
    setPurchasePrice(p.purchasePrice || 0);
    setStock(p.stock);
    setTaxRate(p.taxRate);
    setUnit(p.unit);
    setCategory(p.category || 'General');
    setModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedSku = (sku || `SKU-${Date.now().toString().slice(-4)}`).trim();

    if (!isMeaningfulName(trimmedName, 2)) {
      toast.error('Product name must be at least 2 characters and contain letters');
      return;
    }
    if (!isValidSku(trimmedSku)) {
      toast.error('SKU must be at least 2 characters (letters, numbers, hyphens, underscores only)');
      return;
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
      toast.error('Selling price must be greater than ₹0.00');
      return;
    }
    if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
      toast.error('Purchase price must be a valid non-negative number');
      return;
    }
    if (!Number.isInteger(stock) || stock < 0) {
      toast.error('Stock quantity must be a non-negative whole number');
      return;
    }
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      toast.error('Tax rate must be between 0% and 100%');
      return;
    }

    const dupSku = products.some(
      (p) => p.sku.toLowerCase() === trimmedSku.toLowerCase() && p.id !== editingProduct?.id
    );
    if (dupSku) {
      toast.error(`A product with SKU "${trimmedSku}" already exists`);
      return;
    }

    try {
      if (editingProduct) {
        await updateProduct(editingProduct.id, {
          name: trimmedName,
          sku: trimmedSku,
          sellingPrice,
          purchasePrice,
          stock,
          taxRate,
          unit,
          category,
        });

        toast.success('Product updated successfully!', {
          description: `${trimmedName} has been updated.`,
          icon: <CheckCircle2 size={18} color="var(--success)" />,
        });
      } else {
        await addProduct({
          name: trimmedName,
          sku: trimmedSku,
          sellingPrice,
          purchasePrice,
          stock,
          taxRate,
          unit,
          category,
        });

        toast.success('Product created successfully!', {
          description: `${trimmedName} has been added to your catalog.`,
          icon: <CheckCircle2 size={18} color="var(--success)" />,
        });
      }

      setModalOpen(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save product');
    }
  };

  const handleDeleteProduct = (p: ProductItem) => {
    toast(`Delete "${p.name}"?`, {
      description: 'This item will be removed from your product catalog.',
      action: {
        label: 'Delete',
        onClick: () => {
          deleteProduct(p.id);
          toast.success(`Product "${p.name}" removed successfully`);
        },
      },
      cancel: {
        label: 'Cancel',
        onClick: () => {},
      },
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* ── Page Header ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Products &amp; Services
          </h1>
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Manage commercial catalog, pricing tiers, GST tax rates, and inventory stock
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            icon={<ArrowRightLeft size={15} />}
            onClick={() => navigate('/data-transfer?entity=products')}
          >
            Import / Export CSV
          </Button>
          <Button
            variant="secondary"
            icon={<Layers size={15} />}
            onClick={() => navigate('/categories')}
          >
            Manage Categories
          </Button>
          <Button
            variant="primary"
            icon={<Plus size={16} />}
            onClick={handleOpenCreateModal}
          >
            Add Product
          </Button>
        </div>
      </div>

      {/* ── KPI Metric Cards ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.15rem 1.4rem',
            display: 'flex',
            alignItems: 'center',
            gap: '1rem',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 'var(--radius-md)',
              background: 'color-mix(in srgb, var(--primary-500) 14%, var(--bg-card))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--primary-400)',
            }}
          >
            <Package size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL CATALOG ITEMS</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '0.1rem' }}>
              {products.length} Products
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.15rem 1.4rem',
            display: 'flex',
            alignItems: 'center',
            gap: '1rem',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 'var(--radius-md)',
              background: 'color-mix(in srgb, var(--success) 14%, var(--bg-card))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--success)',
            }}
          >
            <Layers size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL STOCK VALUE</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '0.1rem' }}>
              ₹{totalStockValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.15rem 1.4rem',
            display: 'flex',
            alignItems: 'center',
            gap: '1rem',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 'var(--radius-md)',
              background: lowStockCount > 0 ? 'color-mix(in srgb, var(--warning) 14%, var(--bg-card))' : 'var(--bg-card)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: lowStockCount > 0 ? 'var(--warning)' : 'var(--text-muted)',
            }}
          >
            <AlertTriangle size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>LOW STOCK ALERTS</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: lowStockCount > 0 ? 'var(--warning)' : 'var(--text-primary)', marginTop: '0.1rem' }}>
              {lowStockCount} {lowStockCount === 1 ? 'item' : 'items'}
            </div>
          </div>
        </div>
      </div>

      {/* ── Filters & Search Bar ── */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
          background: 'var(--bg-surface)',
          padding: '0.75rem 1.15rem',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 300px', maxWidth: '460px' }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU..."
            style={{
              width: '100%',
              padding: '0.55rem 0.85rem 0.55rem 2.4rem',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-app)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)',
              fontSize: '0.875rem',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Category Filter Pills */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', overflowX: 'auto', maxWidth: '100%' }}>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              style={{
                padding: '0.4rem 0.85rem',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: '1px solid',
                borderColor: selectedCategory === cat ? 'var(--primary-500)' : 'var(--border-subtle)',
                background: selectedCategory === cat
                  ? 'color-mix(in srgb, var(--primary-500) 18%, transparent)'
                  : 'transparent',
                color: selectedCategory === cat ? 'var(--primary-400)' : 'var(--text-secondary)',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {filteredProducts.length === 0 ? (
        <Card>
          <div style={{ textAlign: 'center', padding: '3rem 1rem' }}>
            <Package size={48} color="var(--text-muted)" style={{ marginBottom: '1rem' }} />
            <h3>No products found</h3>
            <p style={{ marginTop: '0.5rem', marginBottom: '1.5rem', color: 'var(--text-muted)' }}>
              {search ? 'No products match your search query.' : 'Define products with SKUs and unit prices to add them to sales invoices.'}
            </p>
            <Button
              variant="secondary"
              icon={<Plus size={16} />}
              onClick={handleOpenCreateModal}
            >
              Create Product
            </Button>
          </div>
        </Card>
      ) : (
        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr
                  style={{
                    background: 'color-mix(in srgb, var(--primary-500) 5%, var(--bg-card))',
                    borderBottom: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                    fontSize: '0.78rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    fontWeight: 700,
                  }}
                >
                  <th style={{ padding: '0.9rem 1.4rem' }}>Product Details</th>
                  <th style={{ padding: '0.9rem 1rem', width: '140px' }}>SKU</th>
                  <th style={{ padding: '0.9rem 1rem', width: '150px' }}>Category</th>
                  <th style={{ padding: '0.9rem 1rem', textAlign: 'right', width: '120px' }}>Selling Price</th>
                  <th style={{ padding: '0.9rem 1rem', textAlign: 'center', width: '90px' }}>GST Rate</th>
                  <th style={{ padding: '0.9rem 1rem', width: '110px' }}>In Stock</th>
                  <th style={{ padding: '0.9rem 1rem', width: '120px' }}>Status</th>
                  <th style={{ padding: '0.9rem 1.4rem', textAlign: 'right', width: '100px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((p) => {
                  const isLow = p.stock <= (p.lowStockThreshold || 10);
                  const isOut = p.stock <= 0;

                  return (
                    <tr
                      key={p.id}
                      style={{
                        borderBottom: '1px solid var(--border-subtle)',
                        transition: 'background-color 0.12s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'var(--bg-card-hover)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <td style={{ padding: '0.9rem 1.4rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                          <div
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 'var(--radius-md)',
                              background: 'var(--bg-card)',
                              border: '1px solid var(--border-subtle)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: 'var(--text-muted)',
                              flexShrink: 0,
                            }}
                          >
                            <Package size={17} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                              {p.name}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                              Cost: ₹{(p.purchasePrice || 0).toFixed(2)} • Unit: {p.unit}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '0.9rem 1rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', fontSize: '0.82rem' }}>
                        {p.sku}
                      </td>
                      <td style={{ padding: '0.9rem 1rem' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '0.2rem 0.6rem',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--text-secondary)',
                            fontSize: '0.78rem',
                            fontWeight: 500,
                          }}
                        >
                          {p.category || 'General'}
                        </span>
                      </td>
                      <td style={{ padding: '0.9rem 1rem', fontWeight: 700, textAlign: 'right', fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                        ₹{p.sellingPrice.toFixed(2)}
                      </td>
                      <td style={{ padding: '0.9rem 1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        {p.taxRate}%
                      </td>
                      <td style={{ padding: '0.9rem 1rem' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem', color: isOut ? 'var(--danger)' : isLow ? 'var(--warning)' : 'var(--text-primary)' }}>
                          {p.stock} <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-muted)' }}>{p.unit}</span>
                        </div>
                      </td>
                      <td style={{ padding: '0.9rem 1rem' }}>
                        {isOut ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '0.25rem 0.65rem',
                              borderRadius: 'var(--radius-full)',
                              background: 'color-mix(in srgb, var(--danger) 14%, var(--bg-card))',
                              border: '1px solid var(--danger)',
                              color: 'var(--danger)',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                            }}
                          >
                            OUT OF STOCK
                          </span>
                        ) : isLow ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '0.25rem 0.65rem',
                              borderRadius: 'var(--radius-full)',
                              background: 'color-mix(in srgb, var(--warning) 14%, var(--bg-card))',
                              border: '1px solid var(--warning)',
                              color: 'var(--warning)',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                            }}
                          >
                            LOW STOCK
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '0.25rem 0.65rem',
                              borderRadius: 'var(--radius-full)',
                              background: 'color-mix(in srgb, var(--success) 14%, var(--bg-card))',
                              border: '1px solid var(--success)',
                              color: 'var(--success)',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                            }}
                          >
                            IN STOCK
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '0.9rem 1.4rem', textAlign: 'right' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.45rem' }}>
                          <button
                            onClick={() => handleOpenEditModal(p)}
                            title="Edit Product"
                            style={{
                              padding: '0.45rem',
                              borderRadius: 'var(--radius-md)',
                              backgroundColor: 'var(--bg-card)',
                              border: '1px solid var(--border-subtle)',
                              color: 'var(--text-secondary)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              transition: 'all 0.15s ease',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.color = 'var(--primary-400)';
                              e.currentTarget.style.borderColor = 'var(--primary-500)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.color = 'var(--text-secondary)';
                              e.currentTarget.style.borderColor = 'var(--border-subtle)';
                            }}
                          >
                            <Edit2 size={14} />
                          </button>

                          <button
                            onClick={() => handleDeleteProduct(p)}
                            title="Delete Product"
                            style={{
                              padding: '0.45rem',
                              borderRadius: 'var(--radius-md)',
                              backgroundColor: 'var(--bg-card)',
                              border: '1px solid var(--border-subtle)',
                              color: 'var(--text-secondary)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              transition: 'all 0.15s ease',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.color = 'var(--danger)';
                              e.currentTarget.style.borderColor = 'var(--danger)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.color = 'var(--text-secondary)';
                              e.currentTarget.style.borderColor = 'var(--border-subtle)';
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingProduct ? `Edit Product — ${editingProduct.name}` : 'Create New Product'}
      >
        <form onSubmit={handleSaveProduct} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div>
            <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Product Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Ergonomic Office Chair"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{
                width: '100%',
                marginTop: '0.35rem',
                padding: '0.65rem 0.8rem',
              }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>SKU Code *</label>
              <input
                type="text"
                required
                placeholder="SKU-CHAIR-01"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.65rem 0.8rem',
                }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Category</label>
                <button
                  type="button"
                  onClick={() => { setAddingCat((v) => !v); setNewCatName(''); }}
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--primary-500)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  {addingCat ? 'Cancel' : '+ New Category'}
                </button>
              </div>
              {addingCat ? (
                <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.35rem' }}>
                  <input
                    type="text"
                    placeholder="New category name"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    style={{ flex: 1, padding: '0.55rem 0.7rem', fontSize: '0.84rem' }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={async () => {
                      const trimmed = newCatName.trim();
                      if (!trimmed) {
                        toast.error('Category name is required');
                        return;
                      }
                      if (storeCategories.some((c) => c.name.toLowerCase() === trimmed.toLowerCase())) {
                        toast.error(`Category "${trimmed}" already exists`);
                        return;
                      }
                      try {
                        await addCategory({ name: trimmed, color: '#6366f1' });
                        setCategory(trimmed);
                        setAddingCat(false);
                        setNewCatName('');
                        toast.success(`Category "${trimmed}" created!`);
                      } catch (err: any) {
                        toast.error(err?.response?.data?.message || 'Failed to create category');
                      }
                    }}
                  >
                    Add
                  </Button>
                </div>
              ) : (
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  style={{
                    width: '100%',
                    marginTop: '0.35rem',
                    padding: '0.65rem 0.8rem',
                  }}
                >
                  {Array.from(new Set([...storeCategories.map((c) => c.name), 'General', category].filter(Boolean))).map((catName) => (
                    <option key={catName} value={catName}>
                      {catName}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Selling Price (₹) *</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(parseFloat(e.target.value) || 0)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.65rem 0.8rem',
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Purchase / Cost Price (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(parseFloat(e.target.value) || 0)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.65rem 0.8rem',
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Stock Quantity</label>
              <input
                type="number"
                min="0"
                value={stock}
                onChange={(e) => setStock(parseInt(e.target.value) || 0)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.65rem 0.8rem',
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Unit</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.65rem 0.8rem',
                }}
              >
                <option value="pcs">pcs</option>
                <option value="box">box</option>
                <option value="kg">kg</option>
                <option value="ltr">ltr</option>
                <option value="meter">meter</option>
                <option value="set">set</option>
              </select>
            </div>

            <div>
              <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>GST Tax Rate</label>
              <select
                value={taxRate}
                onChange={(e) => setTaxRate(parseFloat(e.target.value) || 0)}
                style={{
                  width: '100%',
                  marginTop: '0.35rem',
                  padding: '0.65rem 0.8rem',
                }}
              >
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
                <option value="28">28%</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editingProduct ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
