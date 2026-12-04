import { create } from 'zustand';
import { apiClient } from '../api/axios';
import { useCategoryStore } from './category.store';

export interface ProductItem {
  id: string;
  name: string;
  sku: string;
  description?: string;
  sellingPrice: number;
  purchasePrice?: number;
  stock: number;
  lowStockThreshold?: number;
  taxRate: number;
  unit: string;
  category?: string;
  categoryId?: string | null;
}

interface ProductStore {
  products: ProductItem[];
  isLoading: boolean;
  error: string | null;
  fetchProducts: (search?: string) => Promise<void>;
  addProduct: (product: Omit<ProductItem, 'id'>) => Promise<ProductItem>;
  updateProduct: (id: string, updates: Partial<ProductItem>) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
}

function mapApiProduct(p: any): ProductItem {
  return {
    id: p.id,
    name: p.name,
    sku: p.sku,
    description: p.description || '',
    sellingPrice: Number(p.sellingPrice ?? 0),
    purchasePrice: p.purchasePrice !== null && p.purchasePrice !== undefined ? Number(p.purchasePrice) : undefined,
    stock: Number(p.stockQuantity ?? p.stock ?? 0),
    lowStockThreshold: Number(p.lowStockThreshold ?? 10),
    taxRate: Number(p.taxRate ?? 0),
    unit: p.unit || 'pcs',
    category: p.category?.name || undefined,
    categoryId: p.categoryId || p.category?.id || null,
  };
}

function resolveCategoryId(categoryNameOrId?: string | null): string | null {
  if (!categoryNameOrId) return null;
  const cats = useCategoryStore.getState().categories;
  const byId = cats.find((c) => c.id === categoryNameOrId);
  if (byId) return byId.id;
  const byName = cats.find((c) => c.name.toLowerCase() === categoryNameOrId.toLowerCase());
  return byName ? byName.id : null;
}

export const useProductStore = create<ProductStore>((set, get) => ({
  products: [],
  isLoading: false,
  error: null,

  fetchProducts: async (search?: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await apiClient.get('/products', {
        params: { limit: 2000, ...(search ? { search } : {}) },
      });
      const list = Array.isArray(res.data?.data) ? res.data.data.map(mapApiProduct) : [];
      set({ products: list, isLoading: false });
    } catch (err: any) {
      set({
        isLoading: false,
        error: err?.response?.data?.message || 'Failed to load products',
      });
    }
  },

  addProduct: async (newProduct) => {
    const categoryId = newProduct.categoryId ?? resolveCategoryId(newProduct.category);
    const res = await apiClient.post('/products', {
      name: newProduct.name,
      sku: newProduct.sku,
      description: newProduct.description || null,
      categoryId,
      sellingPrice: newProduct.sellingPrice,
      purchasePrice: newProduct.purchasePrice ?? null,
      taxRate: newProduct.taxRate ?? 0,
      unit: newProduct.unit || 'pcs',
      stockQuantity: newProduct.stock ?? 0,
      lowStockThreshold: newProduct.lowStockThreshold ?? 10,
    });
    const record = mapApiProduct(res.data.data);
    // Re-fetch to get accurate list from server (reflects server-side stock, category etc.)
    await get().fetchProducts();
    return record;
  },

  updateProduct: async (id, updates) => {
    const existing = get().products.find((p) => p.id === id);
    const merged = { ...existing, ...updates };
    const categoryId = updates.categoryId !== undefined
      ? updates.categoryId
      : updates.category !== undefined
      ? resolveCategoryId(updates.category)
      : existing?.categoryId ?? null;

    const res = await apiClient.put(`/products/${id}`, {
      name: merged.name,
      sku: merged.sku,
      description: merged.description || null,
      categoryId,
      sellingPrice: merged.sellingPrice,
      purchasePrice: merged.purchasePrice ?? null,
      taxRate: merged.taxRate ?? 0,
      unit: merged.unit || 'pcs',
      stockQuantity: merged.stock ?? 0,
      lowStockThreshold: merged.lowStockThreshold ?? 10,
    });
    const updatedProduct = mapApiProduct(res.data.data);
    set({
      products: get().products.map((p) => (p.id === id ? updatedProduct : p)),
    });
  },

  deleteProduct: async (id) => {
    await apiClient.delete(`/products/${id}`);
    set({ products: get().products.filter((p) => p.id !== id) });
  },
}));
