import { useCallback, useEffect, useState } from 'react';

export type OtpResetStep = 'request' | 'verify' | 'reset';

export interface OtpTimerSessionEntry {
  email: string;
  step: OtpResetStep;
  expiresAtMs: number;
  resendAvailableAtMs: number;
  resetToken?: string;
  devOtp?: string;
  deliveryMode?: 'smtp' | 'dev_preview';
}

interface OtpTimerBucket {
  activeEmail: string;
  entries: Record<string, OtpTimerSessionEntry>;
}

const STORAGE_PREFIX = 'biz_otp_session_v1:';

function readBucket(scope: string): OtpTimerBucket {
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${scope}`);
    if (!raw) return { activeEmail: '', entries: {} };
    const parsed = JSON.parse(raw) as Partial<OtpTimerBucket>;
    return {
      activeEmail: typeof parsed.activeEmail === 'string' ? parsed.activeEmail : '',
      entries: parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {},
    };
  } catch {
    return { activeEmail: '', entries: {} };
  }
}

function writeBucket(scope: string, bucket: OtpTimerBucket): void {
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${scope}`, JSON.stringify(bucket));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatSecondsMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function useOtpSessionTimer(scope: string, initialEmail = '') {
  const normalizedInitial = initialEmail.trim().toLowerCase();

  const [bucket, setBucket] = useState<OtpTimerBucket>(() => readBucket(scope));
  const [email, setEmailState] = useState<string>(() => {
    const b = readBucket(scope);
    const candidate = b.activeEmail || normalizedInitial;
    return candidate;
  });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const activeKey = email.trim().toLowerCase();
  const currentEntry: OtpTimerSessionEntry | null = activeKey ? bucket.entries[activeKey] ?? null : null;

  const expirySecondsLeft = currentEntry
    ? Math.max(0, Math.ceil((currentEntry.expiresAtMs - nowMs) / 1000))
    : 0;
  const resendSecondsLeft = currentEntry
    ? Math.max(0, Math.ceil((currentEntry.resendAvailableAtMs - nowMs) / 1000))
    : 0;

  const step: OtpResetStep =
    currentEntry && (currentEntry.expiresAtMs > nowMs || currentEntry.resendAvailableAtMs > nowMs)
      ? currentEntry.step
      : currentEntry?.step === 'verify' || currentEntry?.step === 'reset'
      ? currentEntry.step
      : 'request';

  // Tick every second while either timer is active so UI updates smoothly without resetting
  useEffect(() => {
    if (!currentEntry) return;
    if (currentEntry.expiresAtMs <= Date.now() && currentEntry.resendAvailableAtMs <= Date.now()) {
      return;
    }
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [currentEntry?.expiresAtMs, currentEntry?.resendAvailableAtMs, currentEntry?.email]);

  const setEmail = useCallback(
    (nextEmail: string) => {
      setEmailState(nextEmail);
      const norm = nextEmail.trim().toLowerCase();
      setBucket((prev) => {
        const nextBucket: OtpTimerBucket = { ...prev, activeEmail: norm };
        writeBucket(scope, nextBucket);
        return nextBucket;
      });
      setNowMs(Date.now());
    },
    [scope]
  );

  const startOrSyncSession = useCallback(
    (payload: {
      email: string;
      expiresAt: string;
      resendAvailableAt: string;
      serverNow?: string;
      alreadyActive?: boolean;
      deliveryMode?: 'smtp' | 'dev_preview';
      devOtp?: string;
    }) => {
      const norm = payload.email.trim().toLowerCase();
      const clientNow = Date.now();
      const serverClockOffset = payload.serverNow ? Date.parse(payload.serverNow) - clientNow : 0;
      const incomingExpiresAtMs = Date.parse(payload.expiresAt) - serverClockOffset;
      const incomingResendAtMs = Date.parse(payload.resendAvailableAt) - serverClockOffset;

      setEmailState(norm);
      setBucket((prev) => {
        const existing = prev.entries[norm];
        // Never overwrite/restart active countdown if session timer is still valid
        const preserveExisting =
          existing &&
          (payload.alreadyActive || existing.resendAvailableAtMs > clientNow) &&
          existing.expiresAtMs > clientNow;

        const nextEntry: OtpTimerSessionEntry = preserveExisting
          ? {
              ...existing,
              step: existing.step === 'request' ? 'verify' : existing.step,
              expiresAtMs: Math.max(existing.expiresAtMs, incomingExpiresAtMs),
              resendAvailableAtMs: Math.max(existing.resendAvailableAtMs, incomingResendAtMs),
              devOtp: existing.devOtp || payload.devOtp,
              deliveryMode: existing.deliveryMode || payload.deliveryMode,
            }
          : {
              email: norm,
              step: 'verify',
              expiresAtMs: incomingExpiresAtMs,
              resendAvailableAtMs: incomingResendAtMs,
              deliveryMode: payload.deliveryMode,
              devOtp: payload.devOtp,
            };

        const nextBucket: OtpTimerBucket = {
          activeEmail: norm,
          entries: {
            ...prev.entries,
            [norm]: nextEntry,
          },
        };
        writeBucket(scope, nextBucket);
        return nextBucket;
      });
      setNowMs(Date.now());
    },
    [scope]
  );

  const markOtpVerified = useCallback(
    (targetEmail: string, resetToken: string, expiresAt?: string) => {
      const norm = targetEmail.trim().toLowerCase();
      setBucket((prev) => {
        const existing = prev.entries[norm];
        const nextEntry: OtpTimerSessionEntry = {
          email: norm,
          step: 'reset',
          expiresAtMs: existing?.expiresAtMs ?? (expiresAt ? Date.parse(expiresAt) : Date.now() + 300_000),
          resendAvailableAtMs: existing?.resendAvailableAtMs ?? Date.now(),
          resetToken,
          deliveryMode: existing?.deliveryMode,
          devOtp: existing?.devOtp,
        };
        const nextBucket: OtpTimerBucket = {
          activeEmail: norm,
          entries: { ...prev.entries, [norm]: nextEntry },
        };
        writeBucket(scope, nextBucket);
        return nextBucket;
      });
      setNowMs(Date.now());
    },
    [scope]
  );

  const clearEmailSession = useCallback(
    (targetEmail?: string) => {
      const norm = (targetEmail ?? activeKey).trim().toLowerCase();
      setBucket((prev) => {
        const rest = { ...prev.entries };
        if (norm) delete rest[norm];
        const nextBucket: OtpTimerBucket = {
          activeEmail: prev.activeEmail === norm ? '' : prev.activeEmail,
          entries: rest,
        };
        writeBucket(scope, nextBucket);
        return nextBucket;
      });
    },
    [activeKey, scope]
  );

  return {
    email,
    setEmail,
    step,
    currentEntry,
    expirySecondsLeft,
    resendSecondsLeft,
    formattedExpiry: formatSecondsMmSs(expirySecondsLeft),
    formattedResend: formatSecondsMmSs(resendSecondsLeft),
    startOrSyncSession,
    markOtpVerified,
    clearEmailSession,
  };
}

