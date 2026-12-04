import { create } from 'zustand';
import { apiClient } from '../api/axios';

export type UserRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'MANAGER'
  | 'ACCOUNTANT'
  | 'EMPLOYEE'
  | 'READONLY';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  businessId?: string;
}

const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  SUPER_ADMIN: ['*'],
  ADMIN: ['*'],
  MANAGER: [
    'sales.view', 'sales.create', 'sales.update', 'sales.delete', 'sales.print',
    'customers.view', 'customers.create', 'customers.update', 'customers.delete',
    'products.view', 'products.create', 'products.update', 'products.delete',
    'categories.view', 'categories.create', 'categories.update', 'categories.delete',
    'inventory.view', 'inventory.adjust',
    'payments.view', 'payments.create',
    'reports.view', 'reports.export',
    'settings.view',
  ],
  ACCOUNTANT: [
    'sales.view', 'sales.create', 'sales.update', 'sales.print',
    'customers.view', 'customers.create', 'customers.update',
    'products.view', 'categories.view', 'inventory.view',
    'payments.view', 'payments.create',
    'reports.view', 'reports.export',
    'settings.view',
  ],
  EMPLOYEE: [
    'sales.view', 'sales.create', 'sales.print',
    'customers.view', 'customers.create',
    'products.view', 'categories.view', 'inventory.view',
    'payments.view', 'payments.create',
  ],
  READONLY: [
    'sales.view', 'sales.print',
    'customers.view',
    'products.view', 'categories.view', 'inventory.view',
    'payments.view',
    'reports.view',
  ],
};

function loadStoredUser(): User | null {
  try {
    const raw = localStorage.getItem('bizinvoice_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

interface AuthState {
  user: User | null;
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  setAuth: (user: User, token: string, refreshToken?: string) => void;
  logout: () => Promise<void>;
  hydrateMe: () => Promise<void>;
  hasPermission: (permission: string) => boolean;
  isAdmin: () => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: loadStoredUser(),
  token: localStorage.getItem('bizinvoice_token'),
  refreshToken: localStorage.getItem('bizinvoice_refresh_token'),
  isAuthenticated: !!localStorage.getItem('bizinvoice_token'),

  setAuth: (user: User, token: string, refreshToken?: string) => {
    localStorage.setItem('bizinvoice_token', token);
    localStorage.setItem('bizinvoice_user', JSON.stringify(user));
    if (refreshToken) {
      localStorage.setItem('bizinvoice_refresh_token', refreshToken);
    }
    set({
      user,
      token,
      refreshToken: refreshToken ?? get().refreshToken,
      isAuthenticated: true,
    });
  },

  logout: async () => {
    const refreshToken = localStorage.getItem('bizinvoice_refresh_token');
    try {
      if (localStorage.getItem('bizinvoice_token')) {
        await apiClient.post('/auth/logout', { refreshToken });
      }
    } catch {
      // Ignore network errors on logout
    } finally {
      localStorage.removeItem('bizinvoice_token');
      localStorage.removeItem('bizinvoice_refresh_token');
      localStorage.removeItem('bizinvoice_user');
      set({ user: null, token: null, refreshToken: null, isAuthenticated: false });
    }
  },

  hydrateMe: async () => {
    const token = localStorage.getItem('bizinvoice_token');
    if (!token) return;
    try {
      const res = await apiClient.get('/auth/me');
      const data = res.data?.data;
      if (data) {
        const user: User = {
          id: data.id,
          name: data.name,
          email: data.email,
          role: data.role,
          businessId: data.business?.id,
        };
        localStorage.setItem('bizinvoice_user', JSON.stringify(user));
        set({ user, isAuthenticated: true });
      }
    } catch {
      // Interceptor handles 401
    }
  },

  hasPermission: (permission: string) => {
    const role = get().user?.role;
    if (!role) return false;
    const perms = ROLE_PERMISSIONS[role] || [];
    return perms.includes('*') || perms.includes(permission);
  },

  isAdmin: () => {
    const role = get().user?.role;
    return role === 'SUPER_ADMIN' || role === 'ADMIN';
  },
}));
