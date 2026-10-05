const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = localStorage.getItem('token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || data.message || 'Request failed');
  }

  return (data.data !== undefined ? data.data : data) as T;
}

export const auth = {
  login: (email: string, password: string) =>
    request<{ token: string; user: import('../types').User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (name: string, email: string, password: string, role: string, rollNumber: string) =>
    request<{ token: string; user: import('../types').User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, role, rollNumber }),
    }),

  getProfile: () => request<import('../types').User>('/auth/profile'),

  googleLogin: (code: string, redirectUri: string) =>
    request<{
      token: string;
      user: import('../types').User;
      profileComplete: boolean;
      isNewUser: boolean;
    }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ code, redirectUri }),
    }),

  completeProfile: (rollNumber: string) =>
    request<import('../types').User>('/auth/complete-profile', {
      method: 'POST',
      body: JSON.stringify({ rollNumber }),
    }),

  forgotPassword: (email: string) =>
    request<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  verifyOTP: (email: string, otp: string) =>
    request<{ resetToken: string }>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    }),

  resetPassword: (resetToken: string, newPassword: string) =>
    request<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ resetToken, newPassword }),
    }),
};

export const menu = {
  getAll: () => request<import('../types').MenuItem[]>('/menu'),
  getById: (id: string) => request<import('../types').MenuItem>(`/menu/${id}`),
  create: (data: Partial<import('../types').MenuItem>) =>
    request<import('../types').MenuItem>('/menu', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: string, data: Partial<import('../types').MenuItem>) =>
    request<import('../types').MenuItem>(`/menu/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  delete: (id: string) =>
    request<{ message: string }>(`/menu/${id}`, { method: 'DELETE' }),
};

export const orders = {
  create: (items: { menuItemId: string; quantity: number }[], options?: { paymentMethod?: string; pickupSlot?: string }) =>
    request<import('../types').Order>('/orders', {
      method: 'POST',
      body: JSON.stringify({ items, ...options }),
    }),

  getAll: () => request<import('../types').Order[]>('/orders'),

  getById: (id: string) => request<import('../types').Order>(`/orders/${id}`),

  getByToken: (token: string) =>
    request<import('../types').Order>(`/orders/token/${encodeURIComponent(token)}`),

  getActive: () => request<import('../types').Order[]>('/orders/active/all'),

  updateStatus: (id: string, status: import('../types').OrderStatus) =>
    request<import('../types').Order>(`/orders/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    }),

  collectItem: (orderId: string, orderItemId: string) =>
    request<import('../types').Order>(`/orders/${orderId}/items/${orderItemId}/collect`, {
      method: 'PUT',
    }),

  pickUp: (id: string) =>
    request<import('../types').Order>(`/orders/${id}/pickup`, {
      method: 'PUT',
    }),

  cancel: (id: string) =>
    request<import('../types').Order>(`/orders/${id}/cancel`, {
      method: 'PUT',
    }),
};

export const queue = {
  getStatus: () => request<import('../types').QueueStatus>('/queue'),
};

export interface DashboardStats {
  activeOrders: number;
  avgWaitTime: number;
  queueLength: number;
  kitchenLoad: number;
}

export interface BatchAggregatorItem {
  menuItemId: string;
  name: string;
  totalQuantity: number;
  orderCount: number;
}

export interface BatchAggregatorResponse {
  windowMinutes: number;
  totalUnits: number;
  uniqueDishTypes: number;
  ordersInWindow: number;
  items: BatchAggregatorItem[];
}

export interface StockRequest {
  id: string;
  menuItemId: string;
  menuItem?: import('../types').MenuItem;
  requestedBy: string;
  requester?: import('../types').User;
  quantity: number;
  reason?: string;
  status: string;
  reviewedBy?: string;
  reviewer?: import('../types').User;
  reviewedAt?: string;
  createdAt: string;
}

export const dashboard = {
  getStats: () => request<DashboardStats>('/dashboard/stats'),
  getBatch: (windowMinutes: number = 5) =>
    request<BatchAggregatorResponse>(`/dashboard/batch?window=${windowMinutes}`),
};

export const stockRequests = {
  create: (data: { menuItemId: string; quantity: number; reason?: string }) =>
    request<StockRequest>('/stock-requests', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getPending: () => request<StockRequest[]>('/stock-requests/pending'),
  getMine: () => request<StockRequest[]>('/stock-requests/mine'),
  approve: (id: string) =>
    request<StockRequest>(`/stock-requests/${id}/approve`, { method: 'PUT' }),
  reject: (id: string) =>
    request<StockRequest>(`/stock-requests/${id}/reject`, { method: 'PUT' }),
};
