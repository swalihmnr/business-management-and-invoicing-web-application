import net from 'net';
import tls from 'tls';
import { env } from '../config/environment';
import { logger } from './logger';

interface SmtpResponse {
  code: number;
  message: string;
}

export type MailDeliveryResult = {
  delivered: boolean;
  mode: 'smtp' | 'dev_preview';
  provider?: 'webhook' | 'brevo' | 'resend' | 'smtp' | 'dev_preview';
};

export type FetchLike = typeof fetch;
let mailFetch: FetchLike = fetch;

export function setMailFetchForTest(fn: FetchLike): void {
  mailFetch = fn;
}

function readSmtpResponse(socket: net.Socket | tls.TLSSocket, timeoutMs = 12_000): Promise<SmtpResponse> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('SMTP connection timed out'));
    }, timeoutMs);

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      for (let i = 0; i < lines.length - 1; i += 1) {
        const line = lines[i];
        if (/^\d{3} /.test(line)) {
          cleanup();
          resolve({ code: Number(line.slice(0, 3)), message: buffer.trim() });
          return;
        }
      }
    };

    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };

    const cleanup = () => {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
    };

    socket.on('data', onData);
    socket.on('error', onError);
  });
}

async function sendSmtpCommand(
  socket: net.Socket | tls.TLSSocket,
  command: string,
  expectedCodes: number[]
): Promise<SmtpResponse> {
  socket.write(`${command}\r\n`);
  const resp = await readSmtpResponse(socket);
  if (!expectedCodes.includes(resp.code)) {
    throw new Error(`SMTP error on "${command.split(' ')[0]}": ${resp.code} ${resp.message}`);
  }
  return resp;
}

export function isSmtpConfigured(): boolean {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS?.trim());
}

export function isHttpsEmailConfigured(): boolean {
  return Boolean(
    env.EMAIL_WEBHOOK_URL?.trim() || env.BREVO_API_KEY?.trim() || env.RESEND_API_KEY?.trim()
  );
}

function buildHtmlEmail(input: {
  recipientName: string;
  otp: string;
  expiresMinutes: number;
  heading: string;
  intro: string;
  footer: string;
}): string {
  const safeName = input.recipientName.replace(/[<>&]/g, '');
  return [
    `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:20px;border:1px solid #e5e7eb;border-radius:10px;">`,
    `<h2 style="margin:0 0 12px;color:#111827;">${input.heading}</h2>`,
    `<p style="color:#4b5563;font-size:14px;">Hi ${safeName},</p>`,
    `<p style="color:#4b5563;font-size:14px;">${input.intro} This OTP is valid for <strong>${input.expiresMinutes} minutes</strong>.</p>`,
    `<div style="margin:20px 0;padding:14px;background:#f3f4f6;border-radius:8px;text-align:center;font-size:28px;font-weight:700;letter-spacing:6px;color:#111827;">${input.otp}</div>`,
    `<p style="color:#6b7280;font-size:12px;">${input.footer}</p>`,
    `</div>`,
  ].join('');
}

function parseFromHeader(fromHeader: string, fallbackEmail: string): { name: string; email: string } {
  const match = fromHeader.match(/^(.*?)<([^>]+)>$/);
  if (match) {
    return { name: match[1].trim() || 'BizInvoice Admin', email: match[2].trim() };
  }
  return { name: 'BizInvoice Admin', email: fromHeader.trim() || fallbackEmail };
}

async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs = 20_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await mailFetch(url, { ...init, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

async function sendViaWebhook(payload: {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromHeader: string;
}): Promise<MailDeliveryResult> {
  const webhookUrl = (process.env['EMAIL_WEBHOOK_URL'] ?? env.EMAIL_WEBHOOK_URL).trim();
  const secret = (process.env['EMAIL_WEBHOOK_SECRET'] ?? env.EMAIL_WEBHOOK_SECRET).trim();

  const res = await fetchJsonWithTimeout(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      from: payload.fromHeader,
    }),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`Email webhook returned HTTP ${res.status}: ${rawText.slice(0, 200)}`);
  }

  // Google Apps Script returns JSON `{ ok: true }` or throws error JSON `{ ok: false, error }`
  try {
    const parsed = JSON.parse(rawText) as { ok?: boolean; error?: string };
    if (parsed && parsed.ok === false) {
      throw new Error(`Email webhook failed: ${parsed.error || 'unknown error'}`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Email webhook failed:')) {
      throw err;
    }
  }

  return { delivered: true, mode: 'smtp', provider: 'webhook' };
}

async function sendViaBrevo(payload: {
  to: string;
  recipientName: string;
  subject: string;
  html: string;
  from: { name: string; email: string };
}): Promise<MailDeliveryResult> {
  const apiKey = (process.env['BREVO_API_KEY'] ?? env.BREVO_API_KEY).trim();
  const res = await fetchJsonWithTimeout('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { name: payload.from.name, email: payload.from.email },
      to: [{ email: payload.to, name: payload.recipientName }],
      subject: payload.subject,
      htmlContent: payload.html,
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Brevo API returned HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  return { delivered: true, mode: 'smtp', provider: 'brevo' };
}

async function sendViaResend(payload: {
  to: string;
  subject: string;
  html: string;
  fromHeader: string;
}): Promise<MailDeliveryResult> {
  const apiKey = (process.env['RESEND_API_KEY'] ?? env.RESEND_API_KEY).trim();
  const res = await fetchJsonWithTimeout('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      from: payload.fromHeader,
      to: [payload.to],
      subject: payload.subject,
      html: payload.html,
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Resend API returned HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  return { delivered: true, mode: 'smtp', provider: 'resend' };
}

async function sendViaSmtp(payload: {
  to: string;
  subject: string;
  html: string;
  fromHeader: string;
}): Promise<MailDeliveryResult> {
  const host = env.SMTP_HOST;
  const port = env.SMTP_PORT;
  const user = env.SMTP_USER;
  const pass = env.SMTP_PASS!.trim();
  const secure = port === 465;

  let socket: net.Socket | tls.TLSSocket = secure
    ? tls.connect({ host, port, servername: host })
    : net.connect({ host, port });

  try {
    const greeting = await readSmtpResponse(socket);
    if (greeting.code !== 220) {
      throw new Error(`Unexpected SMTP greeting: ${greeting.code}`);
    }

    await sendSmtpCommand(socket, `EHLO localhost`, [250]);

    if (!secure) {
      await sendSmtpCommand(socket, 'STARTTLS', [220]);
      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect(
          { socket: socket as net.Socket, servername: host },
          () => resolve(tlsSock)
        );
        tlsSock.once('error', reject);
      });
      await sendSmtpCommand(socket, `EHLO localhost`, [250]);
    }

    await sendSmtpCommand(socket, 'AUTH LOGIN', [334]);
    await sendSmtpCommand(socket, Buffer.from(user, 'utf8').toString('base64'), [334]);
    await sendSmtpCommand(socket, Buffer.from(pass, 'utf8').toString('base64'), [235]);
    await sendSmtpCommand(socket, `MAIL FROM:<${user}>`, [250]);
    await sendSmtpCommand(socket, `RCPT TO:<${payload.to}>`, [250, 251]);
    await sendSmtpCommand(socket, 'DATA', [354]);

    const body = [
      `From: ${payload.fromHeader}`,
      `To: <${payload.to}>`,
      `Subject: ${payload.subject}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/html; charset=UTF-8`,
      ``,
      payload.html,
      `.`,
    ].join('\r\n');

    await sendSmtpCommand(socket, body, [250]);
    await sendSmtpCommand(socket, 'QUIT', [221]);

    return { delivered: true, mode: 'smtp', provider: 'smtp' };
  } finally {
    socket.destroy();
  }
}

async function sendOtpEmail(input: {
  to: string;
  recipientName: string;
  otp: string;
  expiresMinutes: number;
  subjectPrefix: string;
  heading: string;
  intro: string;
  footer: string;
}): Promise<MailDeliveryResult> {
  const fromEmail = env.SMTP_USER || 'swalimohd048@gmail.com';
  const fromHeader = env.SMTP_FROM || `BizInvoice Admin <${fromEmail}>`;
  const subject = `${input.subjectPrefix} (${input.otp})`;
  const html = buildHtmlEmail(input);
  const text = `${input.heading}: Your OTP is ${input.otp}. Valid for ${input.expiresMinutes} minutes.`;

  const webhookUrl = (process.env['EMAIL_WEBHOOK_URL'] ?? env.EMAIL_WEBHOOK_URL).trim();
  const brevoKey = (process.env['BREVO_API_KEY'] ?? env.BREVO_API_KEY).trim();
  const resendKey = (process.env['RESEND_API_KEY'] ?? env.RESEND_API_KEY).trim();

  // Prefer HTTPS APIs (port 443) because cloud free tiers like Render block outbound SMTP ports 25/465/587.
  if (webhookUrl) {
    return sendViaWebhook({ to: input.to, subject, html, text, fromHeader });
  }
  if (brevoKey) {
    return sendViaBrevo({
      to: input.to,
      recipientName: input.recipientName,
      subject,
      html,
      from: parseFromHeader(fromHeader, fromEmail),
    });
  }
  if (resendKey) {
    return sendViaResend({ to: input.to, subject, html, fromHeader });
  }
  if (isSmtpConfigured()) {
    return sendViaSmtp({ to: input.to, subject, html, fromHeader });
  }

  logger.info(
    {
      to: input.to,
      from: fromHeader,
      otp: env.NODE_ENV === 'development' ? input.otp : '[REDACTED]',
      expiresMinutes: input.expiresMinutes,
    },
    `[DEV OTP] ${input.heading} OTP generated for ${input.to}`
  );
  if (env.NODE_ENV === 'development') {
    console.info(
      `\n[BizInvoice Licensing OTP] Admin Mail (${fromEmail}) -> ${input.to}: OTP = ${input.otp} (valid ${input.expiresMinutes} min)\n`
    );
  }
  return { delivered: false, mode: 'dev_preview', provider: 'dev_preview' };
}

export async function sendPasswordResetOtpEmail(input: {
  to: string;
  recipientName: string;
  otp: string;
  expiresMinutes: number;
}): Promise<MailDeliveryResult> {
  return sendOtpEmail({
    ...input,
    subjectPrefix: 'BizInvoice Password Reset OTP',
    heading: 'Password Reset Verification',
    intro: 'Use the one-time verification code below to reset your BizInvoice password.',
    footer: 'If you did not request a password reset, you can safely ignore this message.',
  });
}

export async function sendEmailVerificationOtpEmail(input: {
  to: string;
  recipientName: string;
  otp: string;
  expiresMinutes: number;
}): Promise<MailDeliveryResult> {
  return sendOtpEmail({
    ...input,
    subjectPrefix: 'BizInvoice Verify Your Email OTP',
    heading: 'Verify Your Email Address',
    intro: 'Use the one-time verification code below to verify your email before creating your BizInvoice account.',
    footer: 'If you did not initiate this account registration, you can safely ignore this message.',
  });
}
