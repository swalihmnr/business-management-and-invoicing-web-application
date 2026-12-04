import React, { useState, useMemo } from 'react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { useCategoryStore, type CategoryItem } from '../../store/category.store';
import { useProductStore } from '../../store/product.store';
import {
  Layers,
  Plus,
  Edit2,
  Trash2,
  Search,
  Package,
  Boxes,
  CheckCircle2,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { isMeaningfulName } from '../../utils/validation';
import { useNavigate } from 'react-router-dom';

const PRESET_COLORS = [
  '#6366f1', // Indigo
  '#06b6d4', // Cyan
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ef4444', // Red
  '#8b5cf6', // Purple
  '#ec4899', // Pink
  '#3b82f6', // Blue
  '#64748b', // Slate
];

export const CategoriesPage: React.FC = () => {
  const navigate = useNavigate();
  const { categories, addCategory, updateCategory, deleteCategory } = useCategoryStore();
  const { products } = useProductStore();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#6366f1');

  // Compute category statistics from products
  const categoryStats = useMemo(() => {
    const stats: Record<string, { productCount: number; totalStock: number }> = {};
    products.forEach((p) => {
      const cat = p.category || 'General';
      if (!stats[cat]) {
        stats[cat] = { productCount: 0, totalStock: 0 };
      }
      stats[cat].productCount += 1;
      stats[cat].totalStock += p.stock || 0;
    });
    return stats;
  }, [products]);

  // Filtered categories
  const filteredCategories = useMemo(() => {
    return categories.filter((c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.description || '').toLowerCase().includes(search.toLowerCase())
    );
  }, [categories, search]);

  const handleOpenCreateModal = () => {
    setEditingCategory(null);
    setName('');
    setDescription('');
    setColor(PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)]);
    setModalOpen(true);
  };

  const handleOpenEditModal = (cat: CategoryItem) => {
    setEditingCategory(cat);
    setName(cat.name);
    setDescription(cat.description || '');
    setColor(cat.color || '#6366f1');
    setModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!isMeaningfulName(trimmed, 2)) {
      toast.error('Category name must be at least 2 characters and contain letters');
      return;
    }

    // Check duplicate
    const exists = categories.some(
      (c) => c.name.toLowerCase() === trimmed.toLowerCase() && c.id !== editingCategory?.id
    );
    if (exists) {
      toast.error('A category with this name already exists');
      return;
    }

    if (editingCategory) {
      updateCategory(editingCategory.id, {
        name: trimmed,
        description: description.trim(),
        color,
      });
      toast.success('Category updated successfully!', {
        description: `Category "${trimmed}" has been updated.`,
        icon: <CheckCircle2 size={16} color="var(--success)" />,
      });
    } else {
      addCategory({
        name: trimmed,
        description: description.trim(),
        color,
      });
      toast.success('Category created successfully!', {
        description: `New category "${trimmed}" is ready to use in your product catalog.`,
        icon: <CheckCircle2 size={16} color="var(--success)" />,
      });
    }
    setModalOpen(false);
  };

  const handleDeleteCategory = (cat: CategoryItem) => {
    const linked = categoryStats[cat.name]?.productCount || 0;
    if (linked > 0) {
      toast.error(`Cannot delete "${cat.name}" — ${linked} product(s) are assigned to it. Reassign them first.`);
      return;
    }
    toast(`Delete category "${cat.name}"?`, {
      action: {
        label: 'Delete',
        onClick: async () => {
          try {
            await deleteCategory(cat.id);
            toast.success(`Category "${cat.name}" deleted.`);
          } catch (err: any) {
            toast.error(err?.response?.data?.message || 'Failed to delete category');
          }
        },
      },
      cancel: { label: 'Cancel', onClick: () => {} },
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Layers size={22} style={{ color: 'var(--primary-500)' }} />
            <span>Product Categories</span>
          </h1>
          <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.825rem', color: 'var(--text-secondary)' }}>
            Create and organize product classification segments for catalog management and reporting
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate('/reports/categories')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem' }}
          >
            <TrendingUp size={14} />
            Category Sales Report
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenCreateModal}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem' }}
          >
            <Plus size={15} />
            Create Category
          </Button>
        </div>
      </div>

      {/* Metric Cards Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '0.85rem',
        }}
      >
        <Card style={{ padding: '0.9rem 1.1rem', background: 'var(--bg-card)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            Total Categories
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '0.25rem' }}>
            {categories.length}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Active classification segments
          </div>
        </Card>

        <Card style={{ padding: '0.9rem 1.1rem', background: 'var(--bg-card)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            Catalog Products
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, color: 'var(--primary-500)', marginTop: '0.25rem' }}>
            {products.length}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Items mapped to categories
          </div>
        </Card>

        <Card style={{ padding: '0.9rem 1.1rem', background: 'var(--bg-card)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            Physical Stock
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, color: 'var(--success)', marginTop: '0.25rem' }}>
            {products.reduce((acc, p) => acc + (p.stock || 0), 0)} units
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Across all categories
          </div>
        </Card>
      </div>

      {/* Search Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          padding: '0.75rem 1rem',
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%', maxWidth: '300px' }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: '10px',
              color: 'var(--text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            placeholder="Search categories..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: '100%',
              padding: '0.4rem 0.75rem 0.4rem 2rem',
              fontSize: '0.8rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-medium)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <span style={{ fontSize: '0.775rem', color: 'var(--text-secondary)' }}>
          Showing <strong>{filteredCategories.length}</strong> of {categories.length} categories
        </span>
      </div>

      {/* Category Cards Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
          gap: '1rem',
        }}
      >
        {filteredCategories.map((cat) => {
          const stats = categoryStats[cat.name] || { productCount: 0, totalStock: 0 };
          const catColor = cat.color || '#6366f1';

          return (
            <div
              key={cat.id}
              style={{
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                padding: '1.1rem',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.85rem',
                transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-medium)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-subtle)';
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.65rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        backgroundColor: catColor,
                        display: 'inline-block',
                      }}
                    />
                    <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                      {cat.name}
                    </h3>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <button
                      onClick={() => handleOpenEditModal(cat)}
                      title="Edit Category"
                      style={{
                        padding: '0.35rem',
                        borderRadius: 'var(--radius-sm)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface)',
                      }}
                    >
                      <Edit2 size={13} />
                    </button>
                    <button
                      onClick={() => handleDeleteCategory(cat)}
                      title="Delete Category"
                      style={{
                        padding: '0.35rem',
                        borderRadius: 'var(--radius-sm)',
                        color: 'var(--danger)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface)',
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <p style={{ fontSize: '0.785rem', color: 'var(--text-secondary)', margin: 0, minHeight: '2.2rem', lineHeight: '1.4' }}>
                  {cat.description || 'No description provided.'}
                </p>
              </div>

              {/* Stats Footer */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingTop: '0.75rem',
                  borderTop: '1px solid var(--border-subtle)',
                  fontSize: '0.775rem',
                  color: 'var(--text-muted)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Package size={13} style={{ color: 'var(--primary-500)' }} />
                  <span><strong>{stats.productCount}</strong> products</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Boxes size={13} style={{ color: 'var(--success)' }} />
                  <span><strong>{stats.totalStock}</strong> units in stock</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Category Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingCategory ? `Edit Category — ${editingCategory.name}` : 'Create New Category'}
      >
        <form onSubmit={handleSaveCategory} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div>
            <label style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
              Category Name *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Raw Material, Packaging, Beverages"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{
                width: '100%',
                marginTop: '0.35rem',
                padding: '0.6rem 0.8rem',
                fontSize: '0.85rem',
              }}
            />
          </div>

          <div>
            <label style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
              Description
            </label>
            <textarea
              rows={3}
              placeholder="Brief description of what products belong in this category..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={{
                width: '100%',
                marginTop: '0.35rem',
                padding: '0.6rem 0.8rem',
                fontSize: '0.85rem',
                resize: 'vertical',
              }}
            />
          </div>

          <div>
            <label style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.4rem' }}>
              Color Tag
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    backgroundColor: c,
                    border: color === c ? '3px solid #ffffff' : '2px solid transparent',
                    boxShadow: color === c ? '0 0 0 2px var(--primary-500)' : 'none',
                    cursor: 'pointer',
                    transition: 'transform 0.12s ease',
                    transform: color === c ? 'scale(1.1)' : 'scale(1)',
                  }}
                />
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editingCategory ? 'Save Changes' : 'Create Category'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
