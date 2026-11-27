const levels = { viewer: 1, editor: 2, admin: 3 };

const roles = {
  inventory: { GET: 'viewer', POST: 'editor', PUT: 'editor', DELETE: 'admin' },
  'shortage-requests': { GET: 'viewer', PUT: 'editor' },
  audit: { GET: 'admin' },
  staff: { GET: 'admin', PUT: 'admin' },
  export: { GET: 'admin' },
};

export function requiredRoleFor(resource, method) {
  const role = roles[resource]?.[method];
  if (!role) throw new Error(`No access policy for ${method} ${resource}`);
  return role;
}

export async function authorizeStaff(user, db, requiredRole) {
  if (!user) return { status: 401, account: null };
  const account = await db.prepare('SELECT user_id AS userId, role, active FROM staff_accounts WHERE user_id = ?')
    .bind(user.userId).first();
  if (!account || account.active !== 1 || !levels[account.role] || levels[account.role] < levels[requiredRole]) {
    return { status: 403, account: null };
  }
  return { status: 200, account: { ...account, email: user.email, displayName: user.displayName } };
}
