// @vitest-environment node
import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain .mjs script with no type declarations
import { checkDump, restoreOrder } from '../../scripts/restore.mjs';
import { TABLES } from '../../lib/backup';

// M22 Backup restore (NFR-005): the checks scripts/restore.mjs makes before it touches the database.
// The restore itself runs against the real database in tests/db/restore.mjs.

describe('restore: the backup file', () => {
  it('BE-UT-052 restore: accepts a backup with every table, and names the tables an older file does not have', () => {
    const full = Object.fromEntries(TABLES.map((t) => [t, []]));
    expect(checkDump(full, TABLES)).toEqual({ errors: [], missing: [] });
    const older = Object.fromEntries(TABLES.filter((t) => t !== 'archived_photos').map((t) => [t, []]));
    expect(checkDump({ ...older, rooms: [{ room_id: 1 }] }, TABLES)).toEqual({ errors: [], missing: ['archived_photos'] });
  });

  it('BE-UT-053 restore: refuses a file that is not a backup, a table the database does not have, and rows that are not records', () => {
    for (const bad of [null, 'text', [], 42]) expect(checkDump(bad, TABLES).errors).toEqual(['The file is not a backup: expected one list of rows per table.']);
    expect(checkDump({ rooms: [], guests: [] }, TABLES).errors).toEqual(['The database has no table "guests".']);
    expect(checkDump({ rooms: { room_id: 1 } }, TABLES).errors).toEqual(['"rooms" is not a list of rows.']);
    expect(checkDump({ rooms: [{ room_id: 1 }, 'x'] }, TABLES).errors).toEqual(['"rooms" has a row that is not a record.']);
    expect(checkDump({ rooms: [[1]] }, TABLES).errors).toEqual(['"rooms" has a row that is not a record.']);
  });
});

describe('restore: load order', () => {
  // The foreign keys of the schema, child before parent (supabase/migrations).
  const FKS = [['rooms', 'buildings'], ['tenants', 'profiles'], ['room_assignments', 'tenants'], ['room_assignments', 'rooms'],
    ['tenant_manager', 'tenants'], ['utility_bills', 'rooms'], ['utility_bills', 'profiles'], ['monthly_bills', 'tenants'],
    ['monthly_bills', 'rooms'], ['payments', 'monthly_bills'], ['payments', 'profiles'], ['receipts', 'payments'],
    ['concerns', 'tenants'], ['concern_messages', 'concerns'], ['concern_messages', 'tenants'], ['concern_messages', 'profiles']];

  it('BE-UT-054 restore: loads every table after the tables it refers to', () => {
    const order: string[] = restoreOrder(TABLES, FKS);
    expect([...order].sort()).toEqual([...TABLES].sort());
    for (const [child, parent] of FKS) expect(order.indexOf(parent), `${parent} before ${child}`).toBeLessThan(order.indexOf(child));
  });

  it('BE-UT-055 restore: allows a table that refers to itself, and stops on tables that refer to each other in a loop', () => {
    expect(restoreOrder(['a', 'b'], [['b', 'a'], ['a', 'a']])).toEqual(['a', 'b']);
    expect(() => restoreOrder(['a', 'b', 'c'], [['a', 'b'], ['b', 'a']])).toThrow('The tables refer to each other in a loop: a, b');
  });
});
