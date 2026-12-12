import { NextFunction, Request, Response } from "express";
import { db } from "../config/db";

/**
 * The property rental module is limited to users that have been given
 * access (users.can_manage_properties). It is checked against the database
 * on every request, so removing access takes effect immediately.
 */
export async function requirePropertyAccess(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await db.query(
      `
      SELECT can_manage_properties
      FROM users
      WHERE id = $1::uuid
        AND tenant_id = $2::uuid
        AND is_active = true
      LIMIT 1
      `,
      [req.user?.id, req.user?.tenant_id]
    );

    if (!result.rows[0]?.can_manage_properties) {
      return res
        .status(403)
        .json({ message: "Property rentals are not available for this account." });
    }

    next();
  } catch (error) {
    console.error("Property access check failed:", error);
    res.status(500).json({ message: "Could not check access." });
  }
}

export async function hasPropertyAccess(userId: string, tenantId: string) {
  const result = await db.query(
    `
    SELECT can_manage_properties
    FROM users
    WHERE id = $1::uuid
      AND tenant_id = $2::uuid
      AND is_active = true
    LIMIT 1
    `,
    [userId, tenantId]
  );

  return Boolean(result.rows[0]?.can_manage_properties);
}
