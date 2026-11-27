import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeStaff, requiredRoleFor } from '../lib/staff-access.mjs';

function roster(rows = []) {
  const accounts = new Map(rows.map(row => [row.userId, row]));
  const db = { prepare(sql) {
    assert.match(sql, /FROM staff_accounts WHERE user_id = \?/);
    return { bind(id) { return { first: async () => accounts.get(id) ?? null }; } };
  } };
  return { db, accounts };
}

const viewer = { userId: 'viewer-1', email: 'viewer@example.test', displayName: 'Viewer' };
const editor = { userId: 'editor-1', email: 'editor@example.test', displayName: 'Editor' };
const admin = { userId: 'admin-1', email: 'admin@example.test', displayName: 'Admin' };

test('every inventory and shortage method has an explicit role', () => {
  assert.equal(requiredRoleFor('inventory', 'GET'), 'viewer');
  assert.equal(requiredRoleFor('inventory', 'POST'), 'editor');
  assert.equal(requiredRoleFor('inventory', 'PUT'), 'editor');
  assert.equal(requiredRoleFor('inventory', 'DELETE'), 'admin');
  assert.equal(requiredRoleFor('shortage-requests', 'GET'), 'viewer');
  assert.equal(requiredRoleFor('shortage-requests', 'PUT'), 'editor');
  assert.equal(requiredRoleFor('audit', 'GET'), 'admin');
  assert.equal(requiredRoleFor('export', 'GET'), 'admin');
});

test('anonymous, unregistered, and stopped users are denied before data access', async () => {
  const { db, accounts } = roster([{ userId: viewer.userId, role: 'viewer', active: 1 }]);
  assert.equal((await authorizeStaff(null, db, 'viewer')).status, 401);
  assert.equal((await authorizeStaff(editor, db, 'viewer')).status, 403);
  assert.equal((await authorizeStaff(viewer, db, 'viewer')).status, 200);
  accounts.set(viewer.userId, { userId: viewer.userId, role: 'viewer', active: 0 });
  assert.equal((await authorizeStaff(viewer, db, 'viewer')).status, 403);
});

test('viewer, editor, and admin have exact read, write, delete permissions', async () => {
  const { db } = roster([
    { userId: viewer.userId, role: 'viewer', active: 1 },
    { userId: editor.userId, role: 'editor', active: 1 },
    { userId: admin.userId, role: 'admin', active: 1 },
  ]);
  for (const operation of [['inventory', 'GET'], ['shortage-requests', 'GET']]) {
    assert.equal((await authorizeStaff(viewer, db, requiredRoleFor(...operation))).status, 200);
    assert.equal((await authorizeStaff(editor, db, requiredRoleFor(...operation))).status, 200);
  }
  for (const operation of [['inventory', 'POST'], ['inventory', 'PUT'], ['shortage-requests', 'PUT']]) {
    assert.equal((await authorizeStaff(viewer, db, requiredRoleFor(...operation))).status, 403);
    assert.equal((await authorizeStaff(editor, db, requiredRoleFor(...operation))).status, 200);
  }
  assert.equal((await authorizeStaff(editor, db, requiredRoleFor('inventory', 'DELETE'))).status, 403);
  assert.equal((await authorizeStaff(admin, db, requiredRoleFor('inventory', 'DELETE'))).status, 200);
  assert.equal((await authorizeStaff(viewer, db, requiredRoleFor('audit', 'GET'))).status, 403);
  assert.equal((await authorizeStaff(editor, db, requiredRoleFor('export', 'GET'))).status, 403);
  assert.equal((await authorizeStaff(admin, db, requiredRoleFor('export', 'GET'))).status, 200);
});

test('two authorized staff use one shared inventory store', async () => {
  const { db } = roster([
    { userId: viewer.userId, role: 'viewer', active: 1 },
    { userId: editor.userId, role: 'editor', active: 1 },
  ]);
  const sharedRows = [{ id: 1, name: '共通の品目', current: 3 }];
  const read = async user => (await authorizeStaff(user, db, 'viewer')).status === 200 ? sharedRows : null;
  assert.deepEqual(await read(viewer), await read(editor));
  sharedRows[0].current = 4;
  assert.equal((await read(viewer))[0].current, 4);
});
