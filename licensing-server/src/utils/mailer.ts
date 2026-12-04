import net from 'net';
import tls from 'tls';
import { env } from '../config/environment';
import { logger } from './logger';

interface SmtpResponse {
  code: number;
  message: string;
}

function readSmtpResponse(socket: net.Socket | tls.TLSSocket, timeoutMs = 15000): Promise<SmtpResponse> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('SMTP connection timed out'));
    }, timeoutMs);

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      // Check all complete lines (all except trailing incomplete line)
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
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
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
}): Promise<{ delivered: boolean; mode: 'smtp' | 'dev_preview' }> {
  const fromEmail = env.SMTP_USER || 'swalimohd048@gmail.com';
  const fromHeader = env.SMTP_FROM || `BizInvoice Admin <${fromEmail}>`;

  if (!isSmtpConfigured()) {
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
    return { delivered: false, mode: 'dev_preview' };
  }

  const host = env.SMTP_HOST;
  const port = env.SMTP_PORT;
  const user = env.SMTP_USER;
  const pass = env.SMTP_PASS!;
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
    await sendSmtpCommand(socket, `RCPT TO:<${input.to}>`, [250, 251]);
    await sendSmtpCommand(socket, 'DATA', [354]);

    const body = [
      `From: ${fromHeader}`,
      `To: <${input.to}>`,
      `Subject: ${input.subjectPrefix} (${input.otp})`,
      `MIME-Version: 1.0`,
      `Content-Type: text/html; charset=UTF-8`,
      ``,
      `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:20px;border:1px solid #e5e7eb;border-radius:10px;">`,
      `<h2 style="margin:0 0 12px;color:#111827;">${input.heading}</h2>`,
      `<p style="color:#4b5563;font-size:14px;">Hi ${input.recipientName},</p>`,
      `<p style="color:#4b5563;font-size:14px;">${input.intro} This OTP is valid for <strong>${input.expiresMinutes} minutes</strong>.</p>`,
      `<div style="margin:20px 0;padding:14px;background:#f3f4f6;border-radius:8px;text-align:center;font-size:28px;font-weight:700;letter-spacing:6px;color:#111827;">${input.otp}</div>`,
      `<p style="color:#6b7280;font-size:12px;">${input.footer}</p>`,
      `</div>`,
      `.`,
    ].join('\r\n');

    await sendSmtpCommand(socket, body, [250]);
    await sendSmtpCommand(socket, 'QUIT', [221]);

    return { delivered: true, mode: 'smtp' };
  } finally {
    socket.destroy();
  }
}

export async function sendPasswordResetOtpEmail(input: {
  to: string;
  recipientName: string;
  otp: string;
  expiresMinutes: number;
}): Promise<{ delivered: boolean; mode: 'smtp' | 'dev_preview' }> {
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
}): Promise<{ delivered: boolean; mode: 'smtp' | 'dev_preview' }> {
  return sendOtpEmail({
    ...input,
    subjectPrefix: 'BizInvoice Verify Your Email OTP',
    heading: 'Verify Your Email Address',
    intro: 'Use the one-time verification code below to verify your email before creating your BizInvoice account.',
    footer: 'If you did not initiate this account registration, you can safely ignore this message.',
  });
}

