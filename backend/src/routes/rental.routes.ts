import { Router } from "express";

import {
  createContract,
  createProperty,
  createRenter,
  getAccess,
  getContractFile,
  getProperty,
  listProperties,
  updateContract,
  updateProperty,
  updateRenter
} from "../controllers/rental.controller";

import { authMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/role.middleware";
import { requireTenant } from "../middleware/tenant.middleware";
import { requireActiveTenant } from "../middleware/subscription.middleware";
import { requirePropertyAccess } from "../middleware/property.middleware";
import { validateBody } from "../middleware/validate.middleware";

import {
  contractSchema,
  propertySchema,
  renterSchema,
  updateContractSchema,
  updatePropertySchema,
  updateRenterSchema
} from "../validators/rental.validator";

const router = Router();

router.use(
  authMiddleware,
  requireTenant,
  requireRole("COMPANY_ADMIN"),
  requireActiveTenant
);

// Open to any company admin so the dashboard can decide whether to show the button.
router.get("/access", getAccess);

// Everything below needs the property-rental permission.
router.use(requirePropertyAccess);

router.get("/properties", listProperties);
router.post("/properties", validateBody(propertySchema), createProperty);
router.get("/properties/:id", getProperty);
router.patch("/properties/:id", validateBody(updatePropertySchema), updateProperty);

router.post("/properties/:id/tenants", validateBody(renterSchema), createRenter);
router.patch("/tenants/:renterId", validateBody(updateRenterSchema), updateRenter);

router.post("/properties/:id/contracts", validateBody(contractSchema), createContract);
router.patch("/contracts/:contractId", validateBody(updateContractSchema), updateContract);
router.get("/contracts/:contractId/file", getContractFile);

export default router;
