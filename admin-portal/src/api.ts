import axios from 'axios';

const BASE_URL = import.meta.env.VITE_LICENSING_API_URL || 'http://127.0.0.1:6060/api';

export const licensingAdminClient = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15_000,
});

licensingAdminClient.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('biz_admin_access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshInFlight: Promise<string | null> | null = null;

async function refreshAdminAccessToken(): Promise<string | null> {
  const refreshToken = sessionStorage.getItem('biz_admin_refresh_token');
  if (!refreshToken) return null;
  if (!refreshInFlight) {
    refreshInFlight = axios
      .post(`${BASE_URL}/auth/refresh`, { refreshToken }, { headers: { 'Content-Type': 'application/json' } })
      .then((res) => {
        const tokens = res.data?.data;
        if (tokens?.accessToken) {
          sessionStorage.setItem('biz_admin_access_token', tokens.accessToken);
          if (tokens.refreshToken) {
            sessionStorage.setItem('biz_admin_refresh_token', tokens.refreshToken);
          }
          return tokens.accessToken as string;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

licensingAdminClient.interceptors.response.use(
  (r) => r,
  async (err) => {
    const original = err?.config as any;
    if (err?.response?.status === 401 && original && !original._retry) {
      original._retry = true;
      const newToken = await refreshAdminAccessToken();
      if (newToken) {
        original.headers = original.headers || {};
        original.headers.Authorization = `Bearer ${newToken}`;
        return licensingAdminClient.request(original);
      }
      sessionStorage.removeItem('biz_admin_access_token');
      sessionStorage.removeItem('biz_admin_refresh_token');
      sessionStorage.removeItem('biz_admin_user');
    }
    return Promise.reject(err);
  }
);

