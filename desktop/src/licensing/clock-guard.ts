import fs from 'fs';
import os from 'os';
import path from 'path';
import { SecureStorageAdapter } from './secure-storage';

const CLOCK_STATE_STORAGE_KEY = 'bizinvoice.licensing.clock_guard_v1';
const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000; // 5-minute tolerance for NTP slew

export interface PersistedClockState {
  highWaterUtcMs: number;
  lastServerTimeMs: number | null;
  lastBootUptimeBaselineMs: number | null; // wallClockMs - uptimeMs at last check
  lastRecordedMonoAnchorMs: number;
}

export interface ClockCheckResult {
  rollbackDetected: boolean;
  reason?: string;
  observedUtcMs: number;
  highWaterUtcMs: number;
}

/**
 * Multi-signal clock rollback detector for offline licensing.
 * Signals:
 *  1. Encrypted high-water UTC timestamp stored inside OS secure storage.
 *  2. Backup tamper-evident marker timestamp on disk (takes max to resist file deletion).
 *  3. Monotonic process/OS uptime progression check within the same boot session.
 *  4. License issuedAt lower-bound check.
 */
export class ClockRollbackGuard {
  private readonly fallbackMarkerPath: string;

  constructor(
    licenseDir: string,
    private readonly secureStorage: SecureStorageAdapter,
    private readonly getNow: () => Date = () => new Date(),
    private readonly getUptimeSec: () => number = () => os.uptime()
  ) {
    this.fallbackMarkerPath = path.join(licenseDir, '.clock-anchor');
  }

  private async loadState(): Promise<PersistedClockState | null> {
    const raw = await this.secureStorage.get(CLOCK_STATE_STORAGE_KEY);
    let parsed: PersistedClockState | null = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw) as PersistedClockState;
      } catch {
        parsed = null;
      }
    }

    if (fs.existsSync(this.fallbackMarkerPath)) {
      try {
        const diskMs = Number(fs.readFileSync(this.fallbackMarkerPath, 'utf8').trim());
        if (Number.isFinite(diskMs) && diskMs > 0) {
          if (!parsed) {
            parsed = {
              highWaterUtcMs: diskMs,
              lastServerTimeMs: null,
              lastBootUptimeBaselineMs: null,
              lastRecordedMonoAnchorMs: diskMs,
            };
          } else if (diskMs > parsed.highWaterUtcMs) {
            parsed.highWaterUtcMs = diskMs;
          }
        }
      } catch {
        // ignore unreadable marker
      }
    }

    return parsed;
  }

  private async saveState(state: PersistedClockState): Promise<void> {
    await this.secureStorage.set(CLOCK_STATE_STORAGE_KEY, JSON.stringify(state));
    try {
      fs.mkdirSync(path.dirname(this.fallbackMarkerPath), { recursive: true, mode: 0o700 });
      fs.writeFileSync(this.fallbackMarkerPath, String(state.highWaterUtcMs), { mode: 0o600 });
    } catch {
      // Non-fatal if marker write fails while secure storage succeeded
    }
  }

  async checkAndAdvance(licenseIssuedAtIso?: string): Promise<ClockCheckResult> {
    const nowMs = this.getNow().getTime();
    const uptimeMs = Math.max(0, Math.floor(this.getUptimeSec() * 1000));
    const currentBootBaselineMs = nowMs - uptimeMs;
    const state = await this.loadState();

    // Signal 1: Current time earlier than license issuedAt
    if (licenseIssuedAtIso) {
      const issuedMs = Date.parse(licenseIssuedAtIso);
      if (Number.isFinite(issuedMs) && nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < issuedMs) {
        return {
          rollbackDetected: true,
          reason: 'System clock is set earlier than license issuance timestamp',
          observedUtcMs: nowMs,
          highWaterUtcMs: Math.max(issuedMs, state?.highWaterUtcMs ?? 0),
        };
      }
    }

    if (!state) {
      await this.saveState({
        highWaterUtcMs: nowMs,
        lastServerTimeMs: null,
        lastBootUptimeBaselineMs: currentBootBaselineMs,
        lastRecordedMonoAnchorMs: nowMs,
      });
      return {
        rollbackDetected: false,
        observedUtcMs: nowMs,
        highWaterUtcMs: nowMs,
      };
    }

    // Signal 2: Current UTC clock went backwards relative to persistent high-water mark
    if (nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < state.highWaterUtcMs) {
      return {
        rollbackDetected: true,
        reason: 'System clock moved backwards compared to previously recorded time',
        observedUtcMs: nowMs,
        highWaterUtcMs: state.highWaterUtcMs,
      };
    }

    // Signal 3: Monotonic boot-baseline shift within same OS boot session
    // If OS uptime hasn't reset (currentBootBaselineMs << previous while uptime increased), clock was rolled back
    if (
      state.lastBootUptimeBaselineMs !== null &&
      uptimeMs > 0 &&
      currentBootBaselineMs + CLOCK_ROLLBACK_TOLERANCE_MS < state.lastBootUptimeBaselineMs
    ) {
      return {
        rollbackDetected: true,
        reason: 'System clock shifted backwards relative to monotonic OS uptime',
        observedUtcMs: nowMs,
        highWaterUtcMs: state.highWaterUtcMs,
      };
    }

    await this.saveState({
      highWaterUtcMs: Math.max(state.highWaterUtcMs, nowMs),
      lastServerTimeMs: state.lastServerTimeMs,
      lastBootUptimeBaselineMs: currentBootBaselineMs,
      lastRecordedMonoAnchorMs: nowMs,
    });

    return {
      rollbackDetected: false,
      observedUtcMs: nowMs,
      highWaterUtcMs: Math.max(state.highWaterUtcMs, nowMs),
    };
  }

  /**
   * Authoritative server time reset: heals clock state on successful online validation.
   */
  async recordServerValidation(serverTimeIso: string): Promise<void> {
    const serverMs = Date.parse(serverTimeIso);
    const referenceMs = Number.isFinite(serverMs) ? serverMs : this.getNow().getTime();
    const uptimeMs = Math.max(0, Math.floor(this.getUptimeSec() * 1000));
    const prior = await this.loadState();

    const healedHighWater = Math.max(referenceMs, prior?.lastServerTimeMs ?? 0);
    await this.saveState({
      highWaterUtcMs: healedHighWater,
      lastServerTimeMs: healedHighWater,
      lastBootUptimeBaselineMs: this.getNow().getTime() - uptimeMs,
      lastRecordedMonoAnchorMs: healedHighWater,
    });
  }
}
