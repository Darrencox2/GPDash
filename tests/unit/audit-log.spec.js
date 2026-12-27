// Unit tests for lib/audit-log.js: the audit trail used to be written by
// pages and stored nowhere. These pin the two halves that make it stick.
import { test, expect } from '@playwright/test';
import { takeFreshEntries, rpcArgsFor, entryFromRow, kindForEventType, storeAuditEntries, loadAuditLog } from '../../lib/audit-log.js';
import { logEvent } from '../../lib/data.js';

test.describe('audit log', () => {
  test('a new entry is taken once and never again', () => {
    const d1 = logEvent({ auditLog: [] }, 'staff', 'Rate changed');
    const first = takeFreshEntries(d1.auditLog);
    expect(first.fresh).toHaveLength(1);
    expect(first.log[0].stored).toBe(true);
    const d2 = logEvent({ auditLog: first.log }, 'csv', 'EMIS report uploaded');
    const second = takeFreshEntries(d2.auditLog);
    expect(second.fresh.map((e) => e.description)).toEqual(['EMIS report uploaded']);
    expect(takeFreshEntries(second.log).fresh).toHaveLength(0);
  });

  test('a missing log is left alone', () => {
    expect(takeFreshEntries(undefined)).toEqual({ fresh: [], log: undefined });
  });

  test('the database call carries the kind, who and when', () => {
    const e = { type: 'staff', description: 'Leaver set', timestamp: '2026-12-16T10:00:00.000Z', details: { id: 'c1' } };
    expect(rpcArgsFor(e, 'p1', 'Darren Cox')).toEqual({
      target_practice_id: 'p1', event_type: 'clinician_updated', description: 'Leaver set',
      details: { kind: 'staff', by: 'Darren Cox', details: { id: 'c1' }, at: '2026-12-16T10:00:00.000Z' },
    });
    expect(rpcArgsFor({ type: 'rooms', description: 'x' }, 'p1', null).event_type).toBe('other');
  });

  test('a stored row reads back in the shape the pages use', () => {
    const row = { id: 'u-1', event_type: 'other', description: 'Room moved', occurred_at: '2026-12-16T10:00:00Z', details: { kind: 'rooms', by: 'Sam Hill' } };
    expect(entryFromRow(row)).toEqual({ id: 'u-1', type: 'rooms', description: 'Room moved', timestamp: '2026-12-16T10:00:00Z', by: 'Sam Hill', stored: true });
  });

  test('server-written rows without a kind are still sorted into one', () => {
    expect(kindForEventType('csv_uploaded')).toBe('csv');
    expect(kindForEventType('user_role_changed')).toBe('auth');
    expect(kindForEventType('absence_added')).toBe('staff');
    expect(kindForEventType('settings_changed')).toBe('settings');
    expect(kindForEventType('something_new')).toBe('system');
  });

  test('entries are stored oldest first and a failure is named, not thrown', async () => {
    const calls = [];
    const sb = { rpc: async (name, args) => { calls.push(args.description); return args.description === 'b' ? { error: { message: 'not a member' } } : { error: null }; } };
    const err = await storeAuditEntries(sb, 'p1', [{ type: 'staff', description: 'b' }, { type: 'staff', description: 'a' }], null);
    expect(calls).toEqual(['a', 'b']);
    expect(err).toBe('not a member');
    expect(await storeAuditEntries({ rpc: async () => { throw new Error('offline'); } }, 'p1', [{ description: 'x' }], null)).toBe('offline');
  });

  test('a failed read returns an empty log with the reason', async () => {
    const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: null, error: { message: 'denied' } }) };
    expect(await loadAuditLog({ from: () => q }, 'p1')).toEqual({ log: [], error: 'denied' });
  });
});
