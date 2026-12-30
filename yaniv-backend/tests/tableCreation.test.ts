import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Miniflare } from 'miniflare';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import app from '../src/index';
import { readdirSync } from 'node:fs';
import { addTablePlayer, createTable, removeTablePlayer } from '../src/db/queries';
import type { Env } from '../src/shared/types';

const settings = { maxPlayers: 4, yanivThreshold: 7, turnTimeoutSeconds: 30, isRanked: false };
// Allocation tests use a 4-digit range so fixtures stay small; production uses DEFAULTS (6 digits).
const range = { min: 1000, max: 9999 };
let mf: Miniflare;
let db: D1Database;
const HOUR = 60 * 60 * 1000;

function sqlStatements(path: string): string[] {
  const sql = readFileSync(new NodeURL(path, import.meta.url), 'utf8');
  return sql.replace(/--[^\n]*/g, '').split(';').filter((statement) => statement.trim());
}

/** Applies schema.sql, then every migration in order, like a fresh deployment. */
async function applySchema(target: D1Database) {
  const migrations = readdirSync(new NodeURL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of ['../src/db/schema.sql', ...migrations.map((f) => `../migrations/${f}`)]) {
    for (const statement of sqlStatements(file)) await target.prepare(statement).run();
  }
}

beforeAll(async () => {
  mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } }',
    d1Databases: ['DB', 'MIGRATION_DB'],
  });
  db = await mf.getD1Database('DB') as unknown as D1Database;
  await applySchema(db);
  await db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').bind('host', 1, 'Host', 0, 0).run();
});

beforeEach(async () => {
  await db.prepare('DELETE FROM table_players').run();
  await db.prepare('DELETE FROM tables').run();
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => { await mf?.dispose(); });

/** Seeds a table holding `code`, last active `ageMs` ago (default: just now). */
async function seedTable(code: string, status: string, ageMs = 0) {
  const at = Date.now() - ageMs;
  await db.prepare('INSERT INTO tables (id, room_code, host_id, status, created_at, last_activity_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(`old-${code}`, code, 'host', status, at, at).run();
}

/** Fills every code from `first` to `last` with tables last active `ageMs` ago. */
async function fillCodes(last: number, status: string, ageMs = 0, first = 1000) {
  const at = Date.now() - ageMs;
  await db.prepare(`WITH RECURSIVE codes(code) AS (
    SELECT CAST(? AS INTEGER) UNION ALL SELECT code + 1 FROM codes WHERE code < ?
  ) INSERT INTO tables (id, room_code, host_id, status, created_at, last_activity_at)
    SELECT 'old-' || code, CAST(code AS TEXT), 'host', ?, ?, ? FROM codes`).bind(first, last, status, at, at).run();
}

async function tableRow(id: string) {
  return db.prepare('SELECT room_code, status, last_activity_at FROM tables WHERE id = ?').bind(id)
    .first<{ room_code: string; status: string; last_activity_at: number }>();
}

describe('table room-code allocation against D1', () => {
  it.each(['finished', 'waiting', 'in_progress'])('skips codes belonging to recently active %s tables', async (status) => {
    await seedTable('1000', status);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(await createTable(db, 'new', 'host', settings, range)).toBe('1001');
    expect(await db.prepare('SELECT status FROM tables WHERE id = ?').bind('old-1000').first('status')).toBe(status);
  });

  it('atomically reserves distinct codes for concurrent requests with the same random start', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const codes = await Promise.all(Array.from({ length: 8 }, (_, i) => createTable(db, `new-${i}`, 'host', settings, range)));
    expect(new Set(codes).size).toBe(8);
    expect(codes.every((code) => code !== null)).toBe(true);
  });

  it('wraps from 9999 to 1000', async () => {
    await seedTable('9999', 'waiting');
    vi.spyOn(Math, 'random').mockReturnValue(0.99999);
    expect(await createTable(db, 'new', 'host', settings, range)).toBe('1000');
  });

  it('finds the last free code and returns null only when every code is held by an active table', async () => {
    await fillCodes(9998, 'in_progress');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(await createTable(db, 'last', 'host', settings, range)).toBe('9999');
    expect(await createTable(db, 'full', 'host', settings, range)).toBeNull();
    expect(await db.prepare('SELECT id FROM tables WHERE id = ?').bind('full').first()).toBeNull();
  });

  it.each([
    ['cancelled', 0],
    ['finished', 1 * HOUR + 1],
    ['waiting', 3 * HOUR + 1],
    ['in_progress', 12 * HOUR + 1],
  ])('releases the code of a %s table idle for %i ms and keeps its row', async (status, ageMs) => {
    await seedTable('1000', status as string, ageMs as number);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(await createTable(db, 'new', 'host', settings, range)).toBe('1000');
    const old = await tableRow('old-1000');
    expect(old?.room_code).toBe('#old-1000');
    expect(old?.status).toBe(status === 'finished' ? 'finished' : 'cancelled');
  });

  it.each([
    ['finished', 1 * HOUR - 60_000],
    ['waiting', 3 * HOUR - 60_000],
    ['in_progress', 12 * HOUR - 60_000],
  ])('keeps the code of a %s table active %i ms ago', async (status, ageMs) => {
    await seedTable('1000', status as string, ageMs as number);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(await createTable(db, 'new', 'host', settings, range)).toBe('1001');
    expect((await tableRow('old-1000'))?.room_code).toBe('1000');
  });

  it('recovers when every code is held by stale tables (the production outage)', async () => {
    await fillCodes(9999, 'waiting', 24 * HOUR);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect(await createTable(db, 'new', 'host', settings, range)).toBe('5500');
    const { live } = (await db.prepare("SELECT COUNT(*) AS live FROM tables WHERE room_code NOT LIKE '#%'").first<{ live: number }>())!;
    expect(live).toBe(1);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM tables WHERE status = 'cancelled'").first('n')).toBe(9000);
  });

  it('uses the partial index so the cleanup does not scan released history', async () => {
    const plan = await db.prepare(`EXPLAIN QUERY PLAN UPDATE tables SET room_code = '#' || id
      WHERE room_code NOT LIKE '#%' AND last_activity_at <= ?1 - CASE status WHEN 'cancelled' THEN ?2 ELSE ?3 END`)
      .bind(1, 2, 3).all<{ detail: string }>();
    expect(plan.results.map((row) => row.detail).join('\n')).toMatch(/idx_tables_live_codes/);
  });

  it('refreshes activity when players join or leave, so lobbies in use keep their code', async () => {
    await seedTable('1000', 'waiting', 2 * HOUR);
    await addTablePlayer(db, 'old-1000', 'host', 0);
    expect((await tableRow('old-1000'))!.last_activity_at).toBeGreaterThan(Date.now() - 60_000);
    await db.prepare('UPDATE tables SET last_activity_at = 0 WHERE id = ?').bind('old-1000').run();
    await removeTablePlayer(db, 'old-1000', 'host');
    expect((await tableRow('old-1000'))!.last_activity_at).toBeGreaterThan(Date.now() - 60_000);
  });

  it('keeps legacy 4-digit tables joinable while new tables get 6-digit codes', async () => {
    await seedTable('3655', 'waiting');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(await createTable(db, 'new', 'host', settings)).toBe('100000');
    expect((await tableRow('old-3655'))?.room_code).toBe('3655');
  });

  it('does not suppress unrelated database constraints', async () => {
    await expect(createTable(db, 'new', 'missing-host', settings, range)).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe('POST /tables', () => {
  function envWithStub() {
    const stubFetch = vi.fn(async () => new Response('{"ok":true}'));
    return {
      stubFetch,
      env: {
        DB: db,
        SESSIONS: {
          get: async () => JSON.stringify({ userId: 'host', expiresAt: Date.now() + 60_000 }),
          put: async () => {},
        },
        GAME_TABLE: { idFromName: (id: string) => id, get: () => ({ fetch: stubFetch }) },
        ALLOWED_ORIGINS: 'http://example.com',
      } as unknown as Env,
    };
  }
  const request = {
    method: 'POST',
    headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' },
    body: JSON.stringify({ maxPlayers: 4, yanivThreshold: 7, scoreLimit: 100, isPrivateTable: true }),
  };

  it('creates a table with a 6-digit code, skipping one held by an active game', async () => {
    await seedTable('100000', 'in_progress');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { env, stubFetch } = envWithStub();
    const response = await app.request('http://example.com/tables', request, env);
    expect(response.status).toBe(201);
    const body = await response.json() as { tableId: string; roomCode: string };
    expect(body.roomCode).toBe('100001');
    expect(stubFetch).toHaveBeenCalledOnce();
    expect(await db.prepare('SELECT user_id FROM table_players WHERE table_id = ?').bind(body.tableId).first('user_id')).toBe('host');
  });

  it('returns an actionable 503 without initializing a game when codes are exhausted', async () => {
    await fillCodes(999_999, 'in_progress', 0, 100_000);
    const { env, stubFetch } = envWithStub();
    const response = await app.request('http://example.com/tables', request, env);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'No room codes available. Please try again later.' });
    expect(stubFetch).not.toHaveBeenCalled();
  });
});

describe('0002_room_code_recycling migration', () => {
  it('backfills last_activity_at from the latest known timestamp of each existing table', async () => {
    const legacy = await mf.getD1Database('MIGRATION_DB') as unknown as D1Database;
    for (const statement of sqlStatements('../src/db/schema.sql')) await legacy.prepare(statement).run();
    await legacy.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').bind('host', 1, 'Host', 0, 0).run();
    await legacy.prepare(`INSERT INTO tables (id, room_code, host_id, status, created_at, started_at, finished_at) VALUES
      ('a', '1000', 'host', 'waiting', 100, NULL, NULL),
      ('b', '1001', 'host', 'in_progress', 100, 200, NULL),
      ('c', '1002', 'host', 'finished', 100, 200, 300)`).run();
    for (const statement of sqlStatements('../migrations/0002_room_code_recycling.sql')) await legacy.prepare(statement).run();
    const rows = await legacy.prepare('SELECT id, last_activity_at FROM tables ORDER BY id').all();
    expect(rows.results).toEqual([
      { id: 'a', last_activity_at: 100 },
      { id: 'b', last_activity_at: 200 },
      { id: 'c', last_activity_at: 300 },
    ]);
  });
});
