import { db } from "../config/db";

export const TRUCK_DOCUMENT_TYPES = [
  "TRUCK_INSURANCE",
  "TRUCK_PURCHASE",
  "TRUCK_SALE",
  "TRUCK_LATRA",
  "TRUCK_REG_CARD",
  "TRUCK_COMESA",
  "TRUCK_USALAMA"
] as const;

type TruckDocumentType = (typeof TRUCK_DOCUMENT_TYPES)[number];

/** Documents that carry an expiry date, and the truck column that stores it. */
const EXPIRY_COLUMN: Partial<Record<TruckDocumentType, string>> = {
  TRUCK_INSURANCE: "insurance_expiry_date",
  TRUCK_LATRA: "latra_expiry_date",
  TRUCK_COMESA: "comesa_expiry_date",
  TRUCK_USALAMA: "usalama_expiry_date"
};

const ACTIVE_TRIP_STATUSES = [
  "ASSIGNED",
  "STARTED",
  "ON_ROUTE",
  "DELAYED",
  "BREAKDOWN",
  "ARRIVED"
];

const FILE_PATTERN =
  /^data:(image\/(?:jpeg|jpg|png|webp)|application\/pdf);base64,/i;

export async function listTruckDocuments(tenantId: string) {
  const result = await db.query(
    `
    SELECT
      tr.id,
      tr.plate_number,
      tr.truck_type,
      tr.status,
      tr.operation_type,
      tr.local_category,
      tr.insurance_number,
      tr.insurance_expiry_date,
      tr.latra_expiry_date,
      tr.comesa_expiry_date,
      tr.usalama_expiry_date,
      tr.purchase_price,
      tr.purchase_currency,
      tr.purchase_date,
      tr.sale_price,
      tr.sale_currency,
      tr.sale_date,
      COALESCE(docs.documents, '[]'::json) AS documents
    FROM trucks tr
    LEFT JOIN LATERAL (
      SELECT json_agg(x) AS documents
      FROM (
        SELECT DISTINCT ON (doc.document_type)
          doc.id,
          doc.document_type,
          doc.file_name,
          doc.created_at,
          SUBSTRING(doc.file_url FROM '^data:([^;]+);') AS mime_type
        FROM documents doc
        WHERE doc.truck_id = tr.id
          AND doc.tenant_id = tr.tenant_id
          AND doc.document_type = ANY($2::text[])
          AND doc.file_url IS NOT NULL
        ORDER BY doc.document_type, doc.created_at DESC
      ) x
    ) docs ON true
    WHERE tr.tenant_id = $1::uuid
    ORDER BY tr.plate_number ASC
    `,
    [tenantId, TRUCK_DOCUMENT_TYPES as unknown as string[]]
  );

  return result.rows;
}

// ------------------------------------------------------------
// details: numbers, prices and dates
// ------------------------------------------------------------

export interface TruckDetailsInput {
  insurance_number?: string | null;
  insurance_expiry_date?: string | null;
  latra_expiry_date?: string | null;
  comesa_expiry_date?: string | null;
  usalama_expiry_date?: string | null;
  purchase_price?: number | string | null;
  purchase_currency?: string;
  purchase_date?: string | null;
  sale_price?: number | string | null;
  sale_currency?: string;
  sale_date?: string | null;
}

const TEXT_FIELDS = ["insurance_number"] as const;

const DATE_FIELDS = [
  "insurance_expiry_date",
  "latra_expiry_date",
  "comesa_expiry_date",
  "usalama_expiry_date",
  "purchase_date",
  "sale_date"
] as const;

const PRICE_FIELDS = ["purchase_price", "sale_price"] as const;
const CURRENCY_FIELDS = ["purchase_currency", "sale_currency"] as const;
const CURRENCIES = ["USD", "TZS"];

function toPrice(value: number | string | null | undefined, label: string) {
  if (value === null || value === undefined || value === "") return null;

  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`${label} must be a number that is zero or more.`);
  }

  return number;
}

export async function updateTruckDetails(
  tenantId: string,
  truckId: string,
  input: TruckDetailsInput
) {
  const sets: string[] = [];
  const values: unknown[] = [truckId, tenantId];

  const add = (column: string, cast: string, value: unknown) => {
    values.push(value);
    sets.push(`${column} = $${values.length}${cast}`);
  };

  for (const field of TEXT_FIELDS) {
    if (input[field] !== undefined) {
      add(field, "", input[field]?.toString().trim() || null);
    }
  }

  for (const field of DATE_FIELDS) {
    if (input[field] !== undefined) {
      add(field, "::date", input[field] || null);
    }
  }

  for (const field of PRICE_FIELDS) {
    if (input[field] !== undefined) {
      add(
        field,
        "::numeric",
        toPrice(input[field], field === "purchase_price" ? "Purchase price" : "Sale price")
      );
    }
  }

  for (const field of CURRENCY_FIELDS) {
    if (input[field] !== undefined) {
      if (!CURRENCIES.includes(input[field] as string)) {
        throw new Error("Currency must be USD or TZS.");
      }
      add(field, "", input[field]);
    }
  }

  if (sets.length === 0) {
    throw new Error("Nothing to save.");
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const currentResult = await client.query(
      `
      SELECT
        tr.id,
        tr.status,
        tr.purchase_date,
        tr.sale_date,
        active_trip.public_trip_code AS active_trip_code
      FROM trucks tr
      LEFT JOIN LATERAL (
        SELECT t.public_trip_code
        FROM trips t
        WHERE t.truck_id = tr.id
          AND t.tenant_id = tr.tenant_id
          AND t.status = ANY($3)
        LIMIT 1
      ) active_trip ON true
      WHERE tr.id = $1::uuid
        AND tr.tenant_id = $2::uuid
      FOR UPDATE OF tr
      `,
      [truckId, tenantId, ACTIVE_TRIP_STATUSES]
    );

    const truck = currentResult.rows[0];

    if (!truck) {
      throw new Error("Truck not found.");
    }

    const dateOf = (key: "purchase_date" | "sale_date") =>
      input[key] !== undefined
        ? input[key] || null
        : truck[key]
        ? new Date(truck[key]).toISOString().slice(0, 10)
        : null;

    const bought = dateOf("purchase_date");
    const sold = dateOf("sale_date");

    if (bought && sold && sold < bought) {
      throw new Error("The sale date cannot be before the purchase date.");
    }

    // Recording a sale date marks the truck as sold. The truck, its history
    // and all its documents stay in the system; it just gives up its driver
    // and trailer so they can be used elsewhere.
    const recordingSale = Boolean(input.sale_date) && truck.status !== "SOLD";

    if (recordingSale && truck.active_trip_code) {
      throw new Error(
        `This truck is on active trip ${truck.active_trip_code}. Complete the trip before recording its sale.`
      );
    }

    if (recordingSale) {
      sets.push("status = 'SOLD'");
      sets.push("assigned_trailer_id = NULL");
      sets.push("assigned_driver_id = NULL");
    }

    await client.query(
      `
      UPDATE trucks
      SET ${sets.join(", ")}, updated_at = NOW()
      WHERE id = $1::uuid
        AND tenant_id = $2::uuid
      `,
      values
    );

    if (recordingSale) {
      await client.query(
        `
        INSERT INTO status_logs (
          tenant_id, truck_id, old_status, new_status, source
        )
        VALUES ($1, $2, $3, 'SOLD', 'COMPANY_ADMIN')
        `,
        [tenantId, truckId, truck.status]
      );
    }

    // Keep each stored document's expiry date in step with the truck's.
    for (const [type, column] of Object.entries(EXPIRY_COLUMN)) {
      const key = column as keyof TruckDetailsInput;

      if (input[key] !== undefined) {
        await client.query(
          `
          UPDATE documents
          SET expiry_date = $3::date
          WHERE truck_id = $1::uuid
            AND tenant_id = $2::uuid
            AND document_type = $4
          `,
          [truckId, tenantId, input[key] || null, type]
        );
      }
    }

    await client.query("COMMIT");

    return { id: truckId, marked_sold: recordingSale };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// ------------------------------------------------------------
// files
// ------------------------------------------------------------

export async function uploadTruckDocument(
  tenantId: string,
  truckId: string,
  documentType: string,
  input: { file_data: string; file_name?: string }
) {
  if (!TRUCK_DOCUMENT_TYPES.includes(documentType as TruckDocumentType)) {
    throw new Error("Invalid document type.");
  }

  if (!FILE_PATTERN.test(input.file_data)) {
    throw new Error("Upload a JPG, PNG, WEBP image or a PDF file.");
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const truckResult = await client.query(
      `
      SELECT
        insurance_expiry_date,
        latra_expiry_date,
        comesa_expiry_date,
        usalama_expiry_date
      FROM trucks
      WHERE id = $1::uuid
        AND tenant_id = $2::uuid
      LIMIT 1
      `,
      [truckId, tenantId]
    );

    const truck = truckResult.rows[0];

    if (!truck) {
      throw new Error("Truck not found.");
    }

    const expiryColumn = EXPIRY_COLUMN[documentType as TruckDocumentType];
    const expiry = expiryColumn ? truck[expiryColumn] : null;

    const inserted = await client.query(
      `
      INSERT INTO documents (
        tenant_id,
        truck_id,
        document_type,
        file_url,
        file_name,
        expiry_date
      )
      VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)
      RETURNING id
      `,
      [
        tenantId,
        truckId,
        documentType,
        input.file_data,
        input.file_name?.trim().slice(0, 255) || null,
        expiry
      ]
    );

    await client.query(
      `
      DELETE FROM documents
      WHERE truck_id = $1::uuid
        AND tenant_id = $2::uuid
        AND document_type = $3
        AND id <> $4::uuid
      `,
      [truckId, tenantId, documentType, inserted.rows[0].id]
    );

    await client.query("COMMIT");

    return { id: inserted.rows[0].id };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getTruckDocumentFile(
  tenantId: string,
  documentId: string
) {
  const result = await db.query(
    `
    SELECT id, document_type, file_name, file_url
    FROM documents
    WHERE id = $1::uuid
      AND tenant_id = $2::uuid
      AND truck_id IS NOT NULL
      AND document_type = ANY($3::text[])
    LIMIT 1
    `,
    [documentId, tenantId, TRUCK_DOCUMENT_TYPES as unknown as string[]]
  );

  if (!result.rows[0]) {
    throw new Error("Document not found.");
  }

  return result.rows[0];
}

export async function deleteTruckDocument(
  tenantId: string,
  documentId: string
) {
  const result = await db.query(
    `
    DELETE FROM documents
    WHERE id = $1::uuid
      AND tenant_id = $2::uuid
      AND truck_id IS NOT NULL
      AND document_type = ANY($3::text[])
    RETURNING id
    `,
    [documentId, tenantId, TRUCK_DOCUMENT_TYPES as unknown as string[]]
  );

  if (!result.rows[0]) {
    throw new Error("Document not found.");
  }
}
