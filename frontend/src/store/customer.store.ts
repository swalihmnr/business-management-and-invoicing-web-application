import { create } from 'zustand';

export interface Customer {
  id: string;
  name: string;
  type?: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  phone: string;
  email: string;
  taxNumber: string;
  address?: string;
  city?: string;
  state?: string;
  createdAt: string;
}

interface CustomerStore {
  customers: Customer[];
  addCustomer: (data: Omit<Customer, 'id' | 'createdAt'>) => Customer;
  updateCustomer: (id: string, data: Partial<Omit<Customer, 'id' | 'createdAt'>>) => void;
  deleteCustomer: (id: string) => void;
  getCustomer: (id: string) => Customer | undefined;
}

const STORAGE_KEY = 'bizinvoice_customers_data_v2';

const initialCustomers: Customer[] = [
  {
    id: 'cust-1',
    name: 'HAMZA HAJI',
    phone: '+91 98471 23456',
    email: 'hamza@example.com',
    taxNumber: '',
    address: 'Main Road, Valanchery',
    city: 'Malappuram',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-2',
    name: 'NARIPPARAMBU HIFZ COLLEGE',
    phone: '+91 98472 34567',
    email: 'hifz@college.edu',
    taxNumber: '',
    address: 'Naripparambu, Edappal',
    city: 'Malappuram',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-3',
    name: "DARUL QUR'AN PURANGU",
    phone: '+91 98473 45678',
    email: 'darulquran@gmail.com',
    taxNumber: '',
    address: 'Purangu PO',
    city: 'Ponnani',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-4',
    name: 'VATTAMKULAM SODHESHI RAINCH',
    type: 'SUPPLIER',
    phone: '+91 98474 56789',
    email: 'vattamkulam@gmail.com',
    taxNumber: '',
    address: 'Vattamkulam',
    city: 'Edappal',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-5',
    name: 'MALABAR SCHOOL',
    type: 'CUSTOMER',
    phone: '+91 98475 67890',
    email: 'contact@malabarschool.org',
    taxNumber: '',
    address: 'Malabar School Campus',
    city: 'Kuttippuram',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-6',
    name: 'KELTRON KUTTIPPURAM',
    type: 'SUPPLIER',
    phone: '+91 98476 78901',
    email: 'admin@keltronkuttippuram.com',
    taxNumber: '32AABCK1234F1Z8',
    address: 'Keltron Complex',
    city: 'Kuttippuram',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-7',
    name: 'PERUMUKKU DARSS',
    type: 'CUSTOMER',
    phone: '+91 98477 89012',
    email: 'perumukkudarss@gmail.com',
    taxNumber: '',
    address: 'Perumukku',
    city: 'Changaramkulam',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-8',
    name: 'MINHAJL HUDA THALAMUNDA',
    type: 'CUSTOMER',
    phone: '+91 98478 90123',
    email: 'minhajulhuda@gmail.com',
    taxNumber: '',
    address: 'Thalamunda',
    city: 'Kuttippuram',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-9',
    name: 'IRSHADU SWIBIYAN MADRASA BANGALORE',
    type: 'CUSTOMER',
    phone: '+91 98479 01234',
    email: 'irshaduswibiyan@gmail.com',
    taxNumber: '',
    address: 'Shivajinagar',
    city: 'Bangalore',
    state: 'Karnataka',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-10',
    name: 'THANGALPADIMAJLISUNNOOR',
    type: 'BOTH',
    phone: '+91 98480 12345',
    email: 'majlisunnoor@gmail.com',
    taxNumber: '',
    address: 'Thangal Padi',
    city: 'Kuttippuram',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-11',
    name: 'KABEER PANTHAVOOR',
    type: 'CUSTOMER',
    phone: '+91 98481 23456',
    email: 'kabeerpanthavoor@gmail.com',
    taxNumber: '',
    address: 'Panthavoor',
    city: 'Edappal',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'cust-12',
    name: 'aylakkad madrasa',
    type: 'CUSTOMER',
    phone: '+91 98482 34567',
    email: 'aylakkadmadrasa@gmail.com',
    taxNumber: '',
    address: 'Aylakkad',
    city: 'Edappal',
    state: 'Kerala',
    createdAt: '2026-08-01T00:00:00Z',
  },
];

const loadFromStorage = (): Customer[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: Customer[] = JSON.parse(raw);
      // Ensure each contact has a type set
      return parsed.map((c) => ({
        ...c,
        type: c.type || (c.id === 'cust-4' || c.id === 'cust-6' ? 'SUPPLIER' : 'CUSTOMER'),
      }));
    }
  } catch (e) {
    console.error('Failed to parse customers from localStorage', e);
  }
  return initialCustomers;
};

const saveToStorage = (customers: Customer[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(customers));
  } catch (e) {
    console.error('Failed to save customers to localStorage', e);
  }
};

export const useCustomerStore = create<CustomerStore>((set, get) => ({
  customers: loadFromStorage(),

  addCustomer: (data) => {
    const customer: Customer = {
      type: data.type || 'CUSTOMER',
      ...data,
      id: `cust-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    const updated = [customer, ...get().customers];
    saveToStorage(updated);
    set({ customers: updated });
    return customer;
  },

  updateCustomer: (id, data) => {
    const updated = get().customers.map((c) => (c.id === id ? { ...c, ...data } : c));
    saveToStorage(updated);
    set({ customers: updated });
  },

  deleteCustomer: (id) => {
    const updated = get().customers.filter((c) => c.id !== id);
    saveToStorage(updated);
    set({ customers: updated });
  },

  getCustomer: (id) => get().customers.find((c) => c.id === id),
}));
