import { db } from "../config/db";

const FILE_PATTERN =
  /^data:(image\/(?:jpeg|jpg|png|webp)|application\/pdf);base64,/i;

const text = (value?: string | null) => value?.toString().trim() || null;

// ------------------------------------------------------------
// properties
// ------------------------------------------------------------

export async function listProperties(tenantId: string) {
  const result = await db.query(
    `
    SELECT
      p.id,
      p.name,
      p.location,
      p.plot_number,
      p.notes,
      p.created_at,

      renter.id AS current_renter_id,
      renter.full_name AS current_renter_name,
      renter.phone AS current_renter_phone,

      contract.id AS contract_id,
      contract.start_date AS contract_start_date,
      contract.duration_months AS contract_duration_months,
      contract.expiry_date AS contract_expiry_date,
      (contract.file_url IS NOT NULL) AS contract_has_file

    FROM rental_properties p

    LEFT JOIN LATERAL (
      SELECT r.id, r.full_name, r.phone
      FROM rental_tenants r
      WHERE r.property_id = p.id
        AND r.move_out_date IS NULL
      ORDER BY r.created_at DESC
      LIMIT 1
    ) renter ON true

    LEFT JOIN LATERAL (
      SELECT c.id, c.start_date, c.duration_months, c.expiry_date, c.file_url
      FROM rental_contracts c
      WHERE c.property_id = p.id
      ORDER BY c.expiry_date DESC, c.created_at DESC
      LIMIT 1
    ) contract ON true

    WHERE p.tenant_id = $1::uuid
    ORDER BY p.name ASC
    `,
    [tenantId]
  );

  return result.rows;
}

export async function createProperty(
  tenantId: string,
  input: { name: string; location: string; plot_number?: string; notes?: string }
) {
  const result = await db.query(
    `
    INSERT INTO rental_properties (tenant_id, name, location, plot_number, notes)
    VALUES ($1::uuid, $2, $3, $4, $5)
    RETURNING *
    `,
    [
      tenantId,
      input.name.trim(),
      input.location.trim(),
      text(input.plot_number),
      text(input.notes)
    ]
  );

  return result.rows[0];
}

export async function updateProperty(
  tenantId: string,
  propertyId: string,
  input: { name?: string; location?: string; plot_number?: string; notes?: string }
) {
  const result = await db.query(
    `
    UPDATE rental_properties
    SET
      name = COALESCE($3, name),
      location = COALESCE($4, location),
      plot_number = CASE WHEN $5::boolean THEN $6 ELSE plot_number END,
      notes = CASE WHEN $7::boolean THEN $8 ELSE notes END,
      updated_at = NOW()
    WHERE id = $1::uuid
      AND tenant_id = $2::uuid
    RETURNING *
    `,
    [
      propertyId,
      tenantId,
      input.name !== undefined ? input.name.trim() || null : null,
      input.location !== undefined ? input.location.trim() || null : null,
      input.plot_number !== undefined,
      text(input.plot_number),
      input.notes !== undefined,
      text(input.notes)
    ]
  );

  if (!result.rows[0]) {
    throw new Error("Property not found.");
  }

  return result.rows[0];
}

export async function getPropertyDetail(tenantId: string, propertyId: string) {
  const property = await db.query(
    `SELECT * FROM rental_properties WHERE id = $1::uuid AND tenant_id = $2::uuid`,
    [propertyId, tenantId]
  );

  if (!property.rows[0]) {
    throw new Error("Property not found.");
  }

  const [tenants, contracts] = await Promise.all([
    db.query(
      `
      SELECT *
      FROM rental_tenants
      WHERE property_id = $1::uuid
        AND tenant_id = $2::uuid
      ORDER BY (move_out_date IS NOT NULL), created_at DESC
      `,
      [propertyId, tenantId]
    ),
    db.query(
      `
      SELECT
        c.id,
        c.rental_tenant_id,
        r.full_name AS renter_name,
        c.start_date,
        c.duration_months,
        c.expiry_date,
        c.file_name,
        (c.file_url IS NOT NULL) AS has_file,
        c.created_at
      FROM rental_contracts c
      LEFT JOIN rental_tenants r ON r.id = c.rental_tenant_id
      WHERE c.property_id = $1::uuid
        AND c.tenant_id = $2::uuid
      ORDER BY c.expiry_date DESC, c.created_at DESC
      `,
      [propertyId, tenantId]
    )
  ]);

  return {
    property: property.rows[0],
    tenants: tenants.rows,
    contracts: contracts.rows
  };
}

async function assertProperty(tenantId: string, propertyId: string) {
  const result = await db.query(
    `SELECT id FROM rental_properties WHERE id = $1::uuid AND tenant_id = $2::uuid`,
    [propertyId, tenantId]
  );

  if (!result.rows[0]) {
    throw new Error("Property not found.");
  }
}

// ------------------------------------------------------------
// tenants (the people renting)
// ------------------------------------------------------------

interface RenterInput {
  full_name?: string;
  phone?: string;
  email?: string;
  id_number?: string;
  move_in_date?: string;
  move_out_date?: string;
  notes?: string;
}

function checkMoveDates(moveIn?: string | null, moveOut?: string | null) {
  if (moveIn && moveOut && moveOut < moveIn) {
    throw new Error("The move-out date cannot be before the move-in date.");
  }
}

export async function createRenter(
  tenantId: string,
  propertyId: string,
  input: RenterInput
) {
  await assertProperty(tenantId, propertyId);

  if (!input.full_name?.trim()) {
    throw new Error("The tenant's name is required.");
  }

  checkMoveDates(input.move_in_date, input.move_out_date);

  const result = await db.query(
    `
    INSERT INTO rental_tenants (
      tenant_id, property_id, full_name, phone, email, id_number,
      move_in_date, move_out_date, notes
    )
    VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::date, $8::date, $9)
    RETURNING *
    `,
    [
      tenantId,
      propertyId,
      input.full_name.trim(),
      text(input.phone),
      text(input.email),
      text(input.id_number),
      input.move_in_date || null,
      input.move_out_date || null,
      text(input.notes)
    ]
  );

  return result.rows[0];
}

export async function updateRenter(
  tenantId: string,
  renterId: string,
  input: RenterInput
) {
  checkMoveDates(input.move_in_date, input.move_out_date);

  const has = (value: unknown) => value !== undefined;

  const result = await db.query(
    `
    UPDATE rental_tenants
    SET
      full_name = COALESCE($3, full_name),
      phone = CASE WHEN $4::boolean THEN $5 ELSE phone END,
      email = CASE WHEN $6::boolean THEN $7 ELSE email END,
      id_number = CASE WHEN $8::boolean THEN $9 ELSE id_number END,
      move_in_date = CASE WHEN $10::boolean THEN $11::date ELSE move_in_date END,
      move_out_date = CASE WHEN $12::boolean THEN $13::date ELSE move_out_date END,
      notes = CASE WHEN $14::boolean THEN $15 ELSE notes END,
      updated_at = NOW()
    WHERE id = $1::uuid
      AND tenant_id = $2::uuid
    RETURNING *
    `,
    [
      renterId,
      tenantId,
      input.full_name !== undefined ? input.full_name.trim() || null : null,
      has(input.phone),
      text(input.phone),
      has(input.email),
      text(input.email),
      has(input.id_number),
      text(input.id_number),
      has(input.move_in_date),
      input.move_in_date || null,
      has(input.move_out_date),
      input.move_out_date || null,
      has(input.notes),
      text(input.notes)
    ]
  );

  if (!result.rows[0]) {
    throw new Error("Tenant not found.");
  }

  return result.rows[0];
}

// ------------------------------------------------------------
// contracts
// ------------------------------------------------------------

interface ContractInput {
  rental_tenant_id?: string | null;
  start_date?: string | null;
  duration_months?: number | string | null;
  expiry_date?: string | null;
  file_data?: string;
  file_name?: string;
}

function parseDuration(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") return null;

  const number = Number(value);

  if (!Number.isInteger(number) || number <= 0 || number > 1200) {
    throw new Error("Duration must be a whole number of months.");
  }

  return number;
}

function checkFile(input: ContractInput) {
  if (input.file_data && !FILE_PATTERN.test(input.file_data)) {
    throw new Error("Upload a JPG, PNG, WEBP image or a PDF file.");
  }
}

async function assertRenterBelongs(
  tenantId: string,
  propertyId: string,
  renterId?: string | null
) {
  if (!renterId) return;

  const result = await db.query(
    `
    SELECT id FROM rental_tenants
    WHERE id = $1::uuid AND property_id = $2::uuid AND tenant_id = $3::uuid
    `,
    [renterId, propertyId, tenantId]
  );

  if (!result.rows[0]) {
    throw new Error("That tenant does not belong to this property.");
  }
}

export async function createContract(
  tenantId: string,
  propertyId: string,
  input: ContractInput
) {
  await assertProperty(tenantId, propertyId);
  await assertRenterBelongs(tenantId, propertyId, input.rental_tenant_id);
  checkFile(input);

  const duration = parseDuration(input.duration_months);

  if (!input.expiry_date && !(input.start_date && duration)) {
    throw new Error(
      "Enter the expiry date, or the start date and duration so it can be worked out."
    );
  }

  if (input.start_date && input.expiry_date && input.expiry_date < input.start_date) {
    throw new Error("The expiry date cannot be before the start date.");
  }

  const result = await db.query(
    `
    INSERT INTO rental_contracts (
      tenant_id, property_id, rental_tenant_id,
      start_date, duration_months, expiry_date,
      file_url, file_name
    )
    VALUES (
      $1::uuid, $2::uuid, $3::uuid,
      $4::date, $5::int,
      COALESCE($6::date, ($4::date + ($5::int * INTERVAL '1 month'))::date),
      $7, $8
    )
    RETURNING id
    `,
    [
      tenantId,
      propertyId,
      input.rental_tenant_id || null,
      input.start_date || null,
      duration,
      input.expiry_date || null,
      input.file_data || null,
      input.file_data ? text(input.file_name)?.slice(0, 255) ?? null : null
    ]
  );

  return result.rows[0];
}

export async function updateContract(
  tenantId: string,
  contractId: string,
  input: ContractInput
) {
  const current = await db.query(
    `SELECT property_id FROM rental_contracts WHERE id = $1::uuid AND tenant_id = $2::uuid`,
    [contractId, tenantId]
  );

  if (!current.rows[0]) {
    throw new Error("Contract not found.");
  }

  await assertRenterBelongs(
    tenantId,
    current.rows[0].property_id,
    input.rental_tenant_id
  );
  checkFile(input);

  const duration = parseDuration(input.duration_months);

  if (input.start_date && input.expiry_date && input.expiry_date < input.start_date) {
    throw new Error("The expiry date cannot be before the start date.");
  }

  const has = (value: unknown) => value !== undefined;

  await db.query(
    `
    UPDATE rental_contracts
    SET
      rental_tenant_id = CASE WHEN $3::boolean THEN $4::uuid ELSE rental_tenant_id END,
      start_date = CASE WHEN $5::boolean THEN $6::date ELSE start_date END,
      duration_months = CASE WHEN $7::boolean THEN $8::int ELSE duration_months END,
      expiry_date = COALESCE($9::date, expiry_date),
      file_url = COALESCE($10, file_url),
      file_name = CASE WHEN $10::text IS NOT NULL THEN $11 ELSE file_name END,
      updated_at = NOW()
    WHERE id = $1::uuid
      AND tenant_id = $2::uuid
    `,
    [
      contractId,
      tenantId,
      has(input.rental_tenant_id),
      input.rental_tenant_id || null,
      has(input.start_date),
      input.start_date || null,
      has(input.duration_months),
      duration,
      input.expiry_date || null,
      input.file_data || null,
      input.file_data ? text(input.file_name)?.slice(0, 255) ?? null : null
    ]
  );

  return { id: contractId };
}

export async function getContractFile(tenantId: string, contractId: string) {
  const result = await db.query(
    `
    SELECT id, file_name, file_url
    FROM rental_contracts
    WHERE id = $1::uuid
      AND tenant_id = $2::uuid
      AND file_url IS NOT NULL
    `,
    [contractId, tenantId]
  );

  if (!result.rows[0]) {
    throw new Error("No contract file has been uploaded.");
  }

  return result.rows[0];
}
