import { create } from 'zustand';
import { apiClient } from '../api/axios';

export interface CategoryItem {
  id: string;
  name: string;
  description?: string;
  color?: string;
  productCount?: number;
  createdAt: string;
}

interface CategoryStore {
  categories: CategoryItem[];
  isLoading: boolean;
  error: string | null;
  fetchCategories: () => Promise<void>;
  addCategory: (item: Omit<CategoryItem, 'id' | 'createdAt'>) => Promise<CategoryItem>;
  updateCategory: (id: string, updates: Partial<CategoryItem>) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
}

export const useCategoryStore = create<CategoryStore>((set, get) => ({
  categories: [],
  isLoading: false,
  error: null,

  fetchCategories: async () => {
    set({ isLoading: true, error: null });
    try {
      const res = await apiClient.get('/categories');
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      set({ categories: list, isLoading: false });
    } catch (err: any) {
      set({
        isLoading: false,
        error: err?.response?.data?.message || 'Failed to load categories',
      });
    }
  },

  addCategory: async (item) => {
    const res = await apiClient.post('/categories', {
      name: item.name,
      description: item.description || null,
      color: item.color || '#6366f1',
    });
    const newCat: CategoryItem = res.data.data;
    set({ categories: [...get().categories, newCat] });
    return newCat;
  },

  updateCategory: async (id, updates) => {
    const existing = get().categories.find((c) => c.id === id);
    const merged = { ...existing, ...updates };
    const res = await apiClient.put(`/categories/${id}`, {
      name: merged.name,
      description: merged.description || null,
      color: merged.color || '#6366f1',
    });
    const updatedCat: CategoryItem = res.data.data;
    set({
      categories: get().categories.map((c) => (c.id === id ? updatedCat : c)),
    });
  },

  deleteCategory: async (id) => {
    await apiClient.delete(`/categories/${id}`);
    set({ categories: get().categories.filter((c) => c.id !== id) });
  },
}));
