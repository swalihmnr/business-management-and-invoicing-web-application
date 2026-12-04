import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { EmbeddedPostgresManager } from '../src/database/embedded-postgres';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bizinvoice-pg-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('EmbeddedPostgresManager', () => {
  it('initializes cluster on first run, applies all Prisma migrations idempotently, and persists data across restarts', async () => {
    const rootTmp = createTempDir();
    const pgDataDir = path.join(rootTmp, 'pgdata');
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const migrationsDir = path.join(repoRoot, 'backend', 'prisma', 'migrations');
    const expectedMigrationCount = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .filter((entry) => fs.existsSync(path.join(migrationsDir, entry.name, 'migration.sql'))).length;

    assert.ok(expectedMigrationCount >= 4, 'Expected at least 4 backend Prisma migrations');

    const manager1 = new EmbeddedPostgresManager({
      dataDir: pgDataDir,
      migrationsDir,
      resourcesRoot: repoRoot,
      isPackaged: false,
      preferredPort: 56432,
      onLog: () => undefined,
    });

    try {
      const firstStart = await manager1.start();
      assert.equal(firstStart.appliedMigrations.length, expectedMigrationCount);
      assert.ok(firstStart.port > 0);
      assert.ok(firstStart.databaseUrl.includes(`127.0.0.1:${firstStart.port}/bizinvoice_dev`));

      // Insert a user record and verify schema tables + purpose column exist
      const client = new Client({ connectionString: firstStart.databaseUrl });
      await client.connect();
      try {
        const tablesRes = await client.query<{ tablename: string }>(
          `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
        );
        const tables = new Set(tablesRes.rows.map((r) => r.tablename));
        for (const required of [
          'users',
          'businesses',
          'customers',
          'products',
          'invoices',
          'password_reset_otps',
          'refresh_tokens',
          'audit_logs',
        ]) {
          assert.ok(tables.has(required), `Missing table ${required}`);
        }

        const userColsRes = await client.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_name = 'users'`
        );
        const userCols = new Set(userColsRes.rows.map((r) => r.column_name));
        for (const col of ['role', 'is_suspended', 'last_login_at']) {
          assert.ok(userCols.has(col), `Missing users column ${col}`);
        }

        const colRes = await client.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_name = 'password_reset_otps'`
        );
        assert.ok(
          colRes.rows.some((r) => r.column_name === 'purpose'),
          'Missing purpose column on password_reset_otps'
        );

        await client.query(
          `INSERT INTO "users" ("id", "email", "password_hash", "name", "role", "is_suspended", "updated_at")
           VALUES ('user-test-1', 'owner@example.com', 'hash', 'Owner', 'ADMIN', false, now())`
        );
      } finally {
        await client.end();
      }
    } finally {
      await manager1.stop();
    }

    // Simulate a stale postmaster.pid left over after an abrupt crash
    fs.writeFileSync(path.join(pgDataDir, 'postmaster.pid'), '999999\n', 'utf8');

    const manager2 = new EmbeddedPostgresManager({
      dataDir: pgDataDir,
      migrationsDir,
      resourcesRoot: repoRoot,
      isPackaged: false,
      preferredPort: 56433,
      onLog: () => undefined,
    });

    try {
      const secondStart = await manager2.start();
      assert.equal(secondStart.appliedMigrations.length, 0, 'Migrations must not re-apply');

      const client = new Client({ connectionString: secondStart.databaseUrl });
      await client.connect();
      try {
        const userRes = await client.query<{ email: string }>(
          `SELECT email FROM "users" WHERE "id" = 'user-test-1'`
        );
        assert.equal(userRes.rows[0]?.email, 'owner@example.com');
      } finally {
        await client.end();
      }
    } finally {
      await manager2.stop();
    }
  });
});

