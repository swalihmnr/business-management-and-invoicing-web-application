import './setup-env';
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Customer, PasswordResetOtp } from '../src/models';
import {
  sendEmailVerificationOtpEmail,
  setMailFetchForTest,
} from '../src/utils/mailer';
import {
  requestRegistrationOtp,
  setRegistrationOtpDispatcher,
} from '../src/services/auth.service';

afterEach(() => {
  delete process.env['EMAIL_WEBHOOK_URL'];
  delete process.env['EMAIL_WEBHOOK_SECRET'];
  delete process.env['BREVO_API_KEY'];
  delete process.env['RESEND_API_KEY'];
  setMailFetchForTest(fetch);
  setRegistrationOtpDispatcher(sendEmailVerificationOtpEmail);
});

describe('HTTPS Email Transports & OTP Delivery Rollback', () => {
  it('delivers OTP email via HTTPS webhook when EMAIL_WEBHOOK_URL is set', async () => {
    process.env['EMAIL_WEBHOOK_URL'] = 'https://script.google.com/macros/s/test-deploy/exec';
    process.env['EMAIL_WEBHOOK_SECRET'] = 'super-secret-relay-key';

    let capturedUrl = '';
    let capturedBody: any = null;

    setMailFetchForTest(async (url, init) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await sendEmailVerificationOtpEmail({
      to: 'friend@example.com',
      recipientName: 'Anees',
      otp: '123456',
      expiresMinutes: 5,
    });

    assert.equal(result.delivered, true);
    assert.equal(result.mode, 'smtp');
    assert.equal(result.provider, 'webhook');
    assert.equal(capturedUrl, 'https://script.google.com/macros/s/test-deploy/exec');
    assert.equal(capturedBody.secret, 'super-secret-relay-key');
    assert.equal(capturedBody.to, 'friend@example.com');
    assert.match(capturedBody.subject, /123456/);
  });

  it('delivers OTP email via Brevo HTTPS API when BREVO_API_KEY is configured', async () => {
    process.env['BREVO_API_KEY'] = 'xkeysib-test-key';
    let capturedHeaders: Record<string, string> = {};

    setMailFetchForTest(async (_url, init) => {
      capturedHeaders = (init?.headers as Record<string, string>) || {};
      return new Response(JSON.stringify({ messageId: 'msg-1' }), { status: 201 });
    });

    const result = await sendEmailVerificationOtpEmail({
      to: 'friend@example.com',
      recipientName: 'Anees',
      otp: '654321',
      expiresMinutes: 5,
    });

    assert.equal(result.delivered, true);
    assert.equal(result.provider, 'brevo');
    assert.equal(capturedHeaders['api-key'], 'xkeysib-test-key');
  });

  it('marks OTP record consumed on delivery failure so retries are not blocked by 60s cooldown', async () => {
    const origFindOne = Customer.findOne;
    const origOtpFindOne = PasswordResetOtp.findOne;
    const origOtpUpdateMany = PasswordResetOtp.updateMany;
    const origOtpCreate = PasswordResetOtp.create;

    const createdDocs: any[] = [];
    (Customer as any).findOne = async () => null;
    (PasswordResetOtp as any).findOne = () => ({ sort: async () => null });
    (PasswordResetOtp as any).updateMany = async () => ({ modifiedCount: 0 });
    (PasswordResetOtp as any).create = async (doc: any) => {
      const rec = {
        ...doc,
        consumedAt: null,
        save: async function save() {
          return this;
        },
      };
      createdDocs.push(rec);
      return rec;
    };

    setRegistrationOtpDispatcher(async () => {
      throw new Error('SMTP connection timed out');
    });

    try {
      await assert.rejects(
        () => requestRegistrationOtp({ email: 'retry@example.com', name: 'Retry' }),
        (err: any) => err?.statusCode === 502 && err?.code === 'EMAIL_DELIVERY_FAILED'
      );
      assert.equal(createdDocs.length, 1);
      assert.ok(createdDocs[0].consumedAt instanceof Date);
    } finally {
      Customer.findOne = origFindOne;
      PasswordResetOtp.findOne = origOtpFindOne;
      PasswordResetOtp.updateMany = origOtpUpdateMany;
      PasswordResetOtp.create = origOtpCreate;
    }
  });
});

