import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const databaseUrl = process.env.ROLE_ID_MIGRATION_TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase('system role ID migration', () => {
  let client: Client;
  let migration: string;

  beforeEach(async () => {
    client = new Client({ connectionString: databaseUrl });
    await client.connect();
    migration = await readFile(
      new URL(
        '../../prisma/migrations/20261221000000_system_role_cuids/migration.sql',
        import.meta.url,
      ),
      'utf8',
    );
    await client.query(`
      CREATE TEMP TABLE roles (id text PRIMARY KEY, name text NOT NULL);
      CREATE TEMP TABLE users (
        id text PRIMARY KEY,
        role text NOT NULL DEFAULT 'guest'
          REFERENCES roles(id) ON UPDATE CASCADE
      );
      CREATE TEMP TABLE role_permissions (
        "roleId" text NOT NULL REFERENCES roles(id) ON UPDATE CASCADE,
        "permissionId" text NOT NULL,
        PRIMARY KEY ("roleId", "permissionId")
      );
      INSERT INTO roles VALUES ('owner', 'Renamed owner'), ('guest', 'Renamed guest');
      INSERT INTO users VALUES ('u1', 'owner'), ('u2', 'guest');
      INSERT INTO role_permissions VALUES ('owner', 'p1'), ('guest', 'p2');
    `);
  });

  afterEach(async () => {
    await client.end();
  });

  it('preserves assignments and updates the default for new users', async () => {
    await client.query(migration);
    const roles = await client.query(
      'SELECT id, name FROM roles ORDER BY name',
    );
    expect(roles.rows).toEqual([
      { id: 'cmxulnvf80001i0kbrket90eb', name: 'Renamed guest' },
      { id: 'cmxulnveo0000i0kb6minbz8c', name: 'Renamed owner' },
    ]);
    const users = await client.query('SELECT id, role FROM users ORDER BY id');
    expect(users.rows).toEqual([
      { id: 'u1', role: 'cmxulnveo0000i0kb6minbz8c' },
      { id: 'u2', role: 'cmxulnvf80001i0kbrket90eb' },
    ]);
    const assignments = await client.query(
      'SELECT "roleId", "permissionId" FROM role_permissions ORDER BY "permissionId"',
    );
    expect(assignments.rows).toEqual([
      { roleId: 'cmxulnveo0000i0kb6minbz8c', permissionId: 'p1' },
      { roleId: 'cmxulnvf80001i0kbrket90eb', permissionId: 'p2' },
    ]);
    const created = await client.query(
      "INSERT INTO users (id) VALUES ('u3') RETURNING role",
    );
    expect(created.rows[0].role).toBe('cmxulnvf80001i0kbrket90eb');
  });

  it('fails without changing assignments when a replacement ID is taken', async () => {
    await client.query(
      "INSERT INTO roles VALUES ('cmxulnveo0000i0kb6minbz8c', 'Other')",
    );
    await expect(client.query(migration)).rejects.toThrow(
      'The new system role IDs are already in use',
    );
    await client.query('ROLLBACK');
    const users = await client.query('SELECT role FROM users ORDER BY id');
    expect(users.rows).toEqual([{ role: 'owner' }, { role: 'guest' }]);
  });

  it('fails when an original system role is missing', async () => {
    await client.query("DELETE FROM users WHERE id = 'u2'");
    await client.query(
      'DELETE FROM role_permissions WHERE "roleId" = \'guest\'',
    );
    await client.query("DELETE FROM roles WHERE id = 'guest'");
    await expect(client.query(migration)).rejects.toThrow(
      'Expected the owner and guest system roles',
    );
    await client.query('ROLLBACK');
    const owner = await client.query("SELECT role FROM users WHERE id = 'u1'");
    expect(owner.rows).toEqual([{ role: 'owner' }]);
  });
});
