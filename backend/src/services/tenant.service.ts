import { db } from "../config/db";
import { hashPassword } from "../utils/hashPassword";

export async function createTenantWithAdmin(input: {
  company_name: string;
  company_code: string;
  contact_email: string;
  phone?: string;
  address?: string;
  admin_name: string;
  admin_email: string;
  admin_password: string;
}) {
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const tenantResult = await client.query(
      `INSERT INTO tenants (company_name, company_code, contact_email, phone, address, status)
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE')
       RETURNING *`,
      [
        input.company_name,
        input.company_code.toUpperCase(),
        input.contact_email,
        input.phone,
        input.address
      ]
    );

    const tenant = tenantResult.rows[0];

    const passwordHash = await hashPassword(input.admin_password);

    await client.query(
      `INSERT INTO users (tenant_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, 'COMPANY_ADMIN', true)`,
      [tenant.id, input.admin_name, input.admin_email, passwordHash]
    );

    await client.query("COMMIT");

    return tenant;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listTenants() {
  const result = await db.query(
    `
    SELECT
      t.id,
      t.company_name,
      t.company_code,
      t.contact_email,
      t.phone,
      t.address,
      t.status,
      t.created_at
    FROM tenants t
    ORDER BY t.created_at DESC
    `
  );

  return result.rows;
}

export async function updateTenantStatus(
  tenantId: string,
  status: "ACTIVE" | "SUSPENDED" | "ARCHIVED"
) {
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const tenantResult = await client.query(
      `
      UPDATE tenants
      SET status = $1::varchar,
          updated_at = NOW()
      WHERE id = $2::uuid
      RETURNING *
      `,
      [status, tenantId]
    );

    const tenant = tenantResult.rows[0];

    if (!tenant) {
      throw new Error("Tenant not found");
    }

    await client.query(
      `
      INSERT INTO audit_logs (
        tenant_id,
        action,
        entity_type,
        entity_id,
        details
      )
      VALUES ($1::uuid, 'TENANT_STATUS_UPDATED', 'tenant', $1::uuid, $2::jsonb)
      `,
      [
        tenantId,
        JSON.stringify({
          new_status: status
        })
      ]
    );

    await client.query("COMMIT");

    return tenant;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
