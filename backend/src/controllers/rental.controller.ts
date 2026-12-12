import { Request, Response } from "express";
import * as service from "../services/rental.service";
import { hasPropertyAccess } from "../middleware/property.middleware";

function fail(res: Response, error: unknown, fallback: string, status = 400) {
  res.status(status).json({
    message: error instanceof Error ? error.message : fallback
  });
}

const tenantOf = (req: Request) => req.user!.tenant_id!;

export async function getAccess(req: Request, res: Response) {
  try {
    res.json({
      allowed: await hasPropertyAccess(req.user!.id, tenantOf(req))
    });
  } catch (error) {
    res.json({ allowed: false });
  }
}

export async function listProperties(req: Request, res: Response) {
  try {
    res.json(await service.listProperties(tenantOf(req)));
  } catch (error) {
    console.error("Failed to list properties:", error);
    fail(res, error, "Failed to load properties.", 500);
  }
}

export async function createProperty(req: Request, res: Response) {
  try {
    res.status(201).json(await service.createProperty(tenantOf(req), req.body));
  } catch (error) {
    fail(res, error, "Failed to add the property.");
  }
}

export async function updateProperty(req: Request, res: Response) {
  try {
    res.json(
      await service.updateProperty(tenantOf(req), req.params.id, req.body)
    );
  } catch (error) {
    fail(res, error, "Failed to update the property.");
  }
}

export async function getProperty(req: Request, res: Response) {
  try {
    res.json(await service.getPropertyDetail(tenantOf(req), req.params.id));
  } catch (error) {
    fail(res, error, "Property not found.", 404);
  }
}

export async function createRenter(req: Request, res: Response) {
  try {
    res
      .status(201)
      .json(await service.createRenter(tenantOf(req), req.params.id, req.body));
  } catch (error) {
    fail(res, error, "Failed to add the tenant.");
  }
}

export async function updateRenter(req: Request, res: Response) {
  try {
    res.json(
      await service.updateRenter(tenantOf(req), req.params.renterId, req.body)
    );
  } catch (error) {
    fail(res, error, "Failed to update the tenant.");
  }
}

export async function createContract(req: Request, res: Response) {
  try {
    res
      .status(201)
      .json(
        await service.createContract(tenantOf(req), req.params.id, req.body)
      );
  } catch (error) {
    fail(res, error, "Failed to save the contract.");
  }
}

export async function updateContract(req: Request, res: Response) {
  try {
    res.json(
      await service.updateContract(
        tenantOf(req),
        req.params.contractId,
        req.body
      )
    );
  } catch (error) {
    fail(res, error, "Failed to update the contract.");
  }
}

export async function getContractFile(req: Request, res: Response) {
  try {
    res.json(
      await service.getContractFile(tenantOf(req), req.params.contractId)
    );
  } catch (error) {
    fail(res, error, "File not found.", 404);
  }
}
