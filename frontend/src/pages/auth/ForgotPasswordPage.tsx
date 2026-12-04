import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ReceiptText } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { apiClient } from '../../api/axios';
import { ForgotPasswordOtpPanel } from '../../components/auth/ForgotPasswordOtpPanel';

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        background: 'radial-gradient(ellipse at top, #1a233b 0%, var(--bg-app) 70%)',
      }}
    >
      <div style={{ width: '100%', maxWidth: '440px' }}>
        <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: 'var(--radius-lg)',
              background: 'linear-gradient(135deg, var(--primary-500), var(--primary-700))',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              marginBottom: '0.75rem',
              boxShadow: '0 4px 14px rgba(99, 102, 241, 0.4)',
            }}
          >
            <ReceiptText size={26} />
          </div>
          <h2>Account Recovery</h2>
          <p style={{ marginTop: '0.25rem' }}>Verify your email OTP to reset your password</p>
        </div>

        <Card>
          <ForgotPasswordOtpPanel
            scope="app_login_forgot_password"
            title="Forgot Password"
            subtitle="OTP verification is sent via admin mail (swalimohd048@gmail.com)."
            emailPlaceholder="swalimohd048@gmail.com"
            onRequestOtp={async (email) => {
              const res = await apiClient.post('/auth/forgot-password', { email });
              return res.data.data;
            }}
            onVerifyOtp={async (email, otp) => {
              const res = await apiClient.post('/auth/verify-reset-otp', { email, otp });
              return res.data.data;
            }}
            onResetPassword={async (input) => {
              const res = await apiClient.post('/auth/reset-password', input);
              return res.data.data;
            }}
            onBackToSignIn={() => navigate('/login')}
            onSuccess={() => navigate('/login')}
          />
        </Card>
      </div>
    </div>
  );
};

