import { create } from 'zustand';

export interface CategoryItem {
  id: string;
  name: string;
  description?: string;
  color?: string;
  createdAt: string;
}

interface CategoryStore {
  categories: CategoryItem[];
  addCategory: (item: Omit<CategoryItem, 'id' | 'createdAt'>) => CategoryItem;
  updateCategory: (id: string, updates: Partial<CategoryItem>) => void;
  deleteCategory: (id: string) => void;
}

const STORAGE_KEY = 'bizinvoice_categories_data';

const initialCategories: CategoryItem[] = [
  {
    id: 'cat-1',
    name: 'Electronics',
    description: 'Hardware, monitors, audio devices, and computer peripherals',
    color: '#6366f1',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cat-2',
    name: 'Accessories',
    description: 'Cables, adapters, mounts, and device accessories',
    color: '#06b6d4',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cat-3',
    name: 'Furniture',
    description: 'Office chairs, desks, lighting, and interior fixtures',
    color: '#8b5cf6',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cat-4',
    name: 'Stationery',
    description: 'Paper reams, writing instruments, and office consumables',
    color: '#f59e0b',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cat-5',
    name: 'Cleaning & Hygiene',
    description: 'Sanitizers, sprays, and sanitation supplies',
    color: '#10b981',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cat-6',
    name: 'General',
    description: 'Uncategorized or miscellaneous items',
    color: '#64748b',
    createdAt: new Date().toISOString(),
  },
];

const loadCategories = (): CategoryItem[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.error('Failed to load categories from storage', e);
  }
  return initialCategories;
};

const saveCategories = (categories: CategoryItem[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(categories));
  } catch (e) {
    console.error('Failed to save categories to storage', e);
  }
};

export const useCategoryStore = create<CategoryStore>((set, get) => ({
  categories: loadCategories(),

  addCategory: (item) => {
    const id = `cat-${Date.now()}`;
    const newCat: CategoryItem = {
      ...item,
      id,
      createdAt: new Date().toISOString(),
    };
    const updated = [...get().categories, newCat];
    saveCategories(updated);
    set({ categories: updated });
    return newCat;
  },

  updateCategory: (id, updates) => {
    const updated = get().categories.map((c) => (c.id === id ? { ...c, ...updates } : c));
    saveCategories(updated);
    set({ categories: updated });
  },

  deleteCategory: (id) => {
    const updated = get().categories.filter((c) => c.id !== id);
    saveCategories(updated);
    set({ categories: updated });
  },
}));
