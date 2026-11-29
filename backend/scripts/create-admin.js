// Usage: npm run create-admin -- admin@example.com "Display Name" 'a-strong-password'
// Creates an administrator, or promotes an existing account to admin.
import { assertConfig } from '../src/config.js';
import { query, closePool } from '../src/db.js';
import { createUser, cleanEmail } from '../src/services/users.js';

assertConfig();
const [email, name, password] = process.argv.slice(2);
if (!email || !name || !password) {
  console.error('Usage: npm run create-admin -- <email> "<display name>" <password>');
  process.exit(1);
}
try {
  const e = cleanEmail(email);
  const ex = await query('SELECT id FROM gc_users WHERE email = $1', [e]);
  if (ex.rows[0]) {
    await query(`UPDATE gc_users SET role = 'admin' WHERE id = $1`, [ex.rows[0].id]);
    console.log(`Existing account ${e} promoted to admin.`);
  } else {
    await createUser({ email: e, displayName: name, password, role: 'admin' });
    console.log(`Admin ${e} created.`);
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await closePool();
}
