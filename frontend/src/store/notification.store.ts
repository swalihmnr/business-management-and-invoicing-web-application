import { create } from 'zustand';

export type NotificationType = 'info' | 'success' | 'warning' | 'error' | 'confirm';

export interface NotificationModalOptions {
  type?: NotificationType;
  title: string;
  message: string;
  details?: string;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
}

interface NotificationStore {
  isOpen: boolean;
  options: NotificationModalOptions | null;
  showAlert: (options: Omit<NotificationModalOptions, 'cancelText'>) => void;
  showConfirm: (options: Required<Pick<NotificationModalOptions, 'title' | 'message' | 'onConfirm'>> & Partial<NotificationModalOptions>) => void;
  closeNotification: () => void;
}

export const useNotificationStore = create<NotificationStore>((set, get) => ({
  isOpen: false,
  options: null,

  showAlert: (options) => {
    set({
      isOpen: true,
      options: {
        type: options.type || 'info',
        confirmText: options.confirmText || 'OK',
        ...options,
      },
    });
  },

  showConfirm: (options) => {
    set({
      isOpen: true,
      options: {
        type: options.type || 'confirm',
        confirmText: options.confirmText || 'Confirm',
        cancelText: options.cancelText || 'Cancel',
        isDestructive: options.isDestructive ?? false,
        ...options,
      },
    });
  },

  closeNotification: () => {
    const current = get().options;
    if (current?.onCancel) {
      current.onCancel();
    }
    set({ isOpen: false, options: null });
  },
}));
