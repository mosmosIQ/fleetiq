
import { db } from "../config/db";

const ACTIVE_TRIP_STATUSES = [
  "ASSIGNED",
  "STARTED",
  "ON_ROUTE",
  "DELAYED",
  "BREAKDOWN",
  "ARRIVED"
];

const MANAGEABLE_TRUCK_STATUSES = [
  "AVAILABLE",
  "UNDER_MAINTENANCE",
  "ACCIDENTED",
  "INACTIVE",
  "SOLD"
] as const;

type ManageableTruckStatus =
  (typeof MANAGEABLE_TRUCK_STATUSES)[number];

function validateManageableStatus(
  status: string
): asserts status is ManageableTruckStatus {
  if (
    !MANAGEABLE_TRUCK_STATUSES.includes(
      status as ManageableTruckStatus
    )
  ) {
    throw new Error(
      "Invalid truck status. Choose Available, Under Maintenance, Accidented, Inactive, or Sold."
    );
  }
}

export async function listTrucks(tenantId: string) {
  const result = await db.query(
    `
    SELECT
      tr.*,
      active_trip.id AS active_trip_id,
      active_trip.public_trip_code AS active_trip_code,
      active_trip.status AS active_trip_status,
      CASE
        WHEN active_trip.id IS NULL THEN true
        ELSE false
      END AS can_change_status
    FROM trucks tr
    LEFT JOIN LATERAL (
      SELECT
        t.id,
        t.public_trip_code,
        t.status
      FROM trips t
      WHERE t.truck_id = tr.id
        AND t.tenant_id = tr.tenant_id
        AND t.status = ANY($2)
      ORDER BY t.created_at DESC
      LIMIT 1
    ) active_trip ON true
    WHERE tr.tenant_id = $1
    ORDER BY tr.created_at DESC
    `,
    [tenantId, ACTIVE_TRIP_STATUSES]
  );

  return result.rows;
}

export async function createTruck(
  tenantId: string,
  input: {
    plate_number: string;
    truck_type?: string;
    capacity?: string;
    status?: string;
  }
) {
  const plateNumber = input.plate_number?.trim().toUpperCase();

  if (!plateNumber || plateNumber.length < 2) {
    throw new Error("A valid truck plate number is required.");
  }

  const status = input.status ?? "AVAILABLE";
  validateManageableStatus(status);

  // Preserve the existing subscription/truck-limit check.

  const result = await db.query(
    `
    INSERT INTO trucks (
      tenant_id,
      plate_number,
      truck_type,
      capacity,
      status
    )
    VALUES ($1, $2, $3, $4, $5)
    RETURNING *
    `,
    [
      tenantId,
      plateNumber,
      input.truck_type?.trim() || null,
      input.capacity?.trim() || null,
      status
    ]
  );

  return result.rows[0];
}

export async function updateTruckStatus(
  tenantId: string,
  truckId: string,
  status: string
) {
  validateManageableStatus(status);

  const truckResult = await db.query(
    `
    SELECT
      tr.id,
      tr.status,
      active_trip.id AS active_trip_id,
      active_trip.public_trip_code AS active_trip_code
    FROM trucks tr
    LEFT JOIN LATERAL (
      SELECT
        t.id,
        t.public_trip_code
      FROM trips t
      WHERE t.truck_id = tr.id
        AND t.tenant_id = tr.tenant_id
        AND t.status = ANY($3)
      ORDER BY t.created_at DESC
      LIMIT 1
    ) active_trip ON true
    WHERE tr.id = $1
      AND tr.tenant_id = $2
    LIMIT 1
    `,
    [truckId, tenantId, ACTIVE_TRIP_STATUSES]
  );

  const truck = truckResult.rows[0];

  if (!truck) {
    throw new Error("Truck not found.");
  }

  if (truck.active_trip_id) {
    throw new Error(
      `This truck is currently assigned to active trip ${truck.active_trip_code}. Complete the trip first before changing truck availability.`
    );
  }

  if (truck.status === status) {
    return truck;
  }

  const result = await db.query(
    `
    UPDATE trucks
    SET
      status = $1::varchar,
      -- A sold truck keeps all its records but gives up its driver and trailer.
      assigned_trailer_id = CASE WHEN $1::varchar = 'SOLD' THEN NULL ELSE assigned_trailer_id END,
      assigned_driver_id = CASE WHEN $1::varchar = 'SOLD' THEN NULL ELSE assigned_driver_id END,
      updated_at = NOW()
    WHERE id = $2
      AND tenant_id = $3
    RETURNING *
    `,
    [status, truckId, tenantId]
  );

  await db.query(
    `
    INSERT INTO status_logs (
      tenant_id,
      truck_id,
      old_status,
      new_status,
      source
    )
    VALUES (
      $1,
      $2,
      $3,
      $4,
      'COMPANY_ADMIN'
    )
    `,
    [tenantId, truckId, truck.status, status]
  );

  return result.rows[0];
}

export async function updateTruck(
  tenantId: string,
  truckId: string,
  input: {
    plate_number?: string;
    truck_type?: string;
    capacity?: string;
  }
) {
  const plateNumber =
    input.plate_number !== undefined
      ? input.plate_number.trim().toUpperCase()
      : null;

  if (plateNumber !== null && plateNumber.length < 2) {
    throw new Error("A valid truck plate number is required.");
  }

  try {
    const result = await db.query(
      `
      UPDATE trucks
      SET
        plate_number = COALESCE($3, plate_number),
        truck_type = CASE WHEN $4::boolean THEN $5 ELSE truck_type END,
        capacity = CASE WHEN $6::boolean THEN $7 ELSE capacity END,
        updated_at = NOW()
      WHERE id = $1
        AND tenant_id = $2
      RETURNING *
      `,
      [
        truckId,
        tenantId,
        plateNumber,
        input.truck_type !== undefined,
        input.truck_type?.trim() || null,
        input.capacity !== undefined,
        input.capacity?.trim() || null
      ]
    );

    if (!result.rows[0]) {
      throw new Error("Truck not found.");
    }

    return result.rows[0];
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new Error(
        "Another truck already uses this plate number."
      );
    }

    throw error;
  }
}
