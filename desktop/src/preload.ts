import { contextBridge, ipcRenderer } from 'electron';

export interface IpcResult<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string };
}

contextBridge.exposeInMainWorld('bizDesktop', {
  platform: process.platform,
  arch: process.arch,
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('app:version'),
  getPaths: (): Promise<{ userData: string; logs: string }> => ipcRenderer.invoke('app:paths'),
});

contextBridge.exposeInMainWorld('licenseAPI', {
  getStatus: (): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:getStatus'),
  requestRegistrationOtp: (payload: { name?: string; email: string }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:requestRegistrationOtp', payload),
  verifyRegistrationOtp: (payload: { email: string; otp: string }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:verifyRegistrationOtp', payload),
  register: (payload: {
    name: string;
    email: string;
    password: string;
    otp?: string;
    verificationToken?: string;
  }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:register', payload),
  login: (payload: { email: string; password: string }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:login', payload),
  verifyEmail: (payload: { email: string; token: string }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:verifyEmail', payload),
  forgotPassword: (payload: { email: string }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:forgotPassword', payload),
  verifyResetOtp: (payload: { email: string; otp: string }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:verifyResetOtp', payload),
  resetPassword: (payload: {
    email: string;
    otp?: string;
    resetToken?: string;
    newPassword: string;
  }): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:resetPassword', payload),
  resendVerification: (): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:resendVerification'),
  activateTrial: (payload?: { deviceLabel?: string }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:activateTrial', payload ?? {}),
  refreshLicense: (): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:refreshLicense'),
  syncNow: (): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:syncNow'),
  onStatusChanged: (listener: (status: unknown) => void): (() => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, status: unknown) => listener(status);
    ipcRenderer.on('license:statusChanged', wrapped);
    return () => ipcRenderer.removeListener('license:statusChanged', wrapped);
  },
  deactivateDevice: (): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:deactivateDevice'),
  logout: (): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:logout'),
  getPlans: (): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:getPlans'),
  createCheckout: (payload: {
    planCode: string;
    billingInterval?: 'month' | 'year';
    openInBrowser?: boolean;
  }): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:createCheckout', payload),
  cancelSubscription: (payload?: { reason?: string }): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:cancelSubscription', payload ?? {}),
  getPaymentMode: (): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:getPaymentMode'),
  getSubscriptionOverview: (): Promise<IpcResult<unknown>> =>
    ipcRenderer.invoke('license:getSubscriptionOverview'),
  requestPlanApproval: (payload: {
    planCode: string;
    billingInterval?: 'month' | 'year';
    notes?: string;
  }): Promise<IpcResult<unknown>> => ipcRenderer.invoke('license:requestPlanApproval', payload),
});

