import { z } from "zod";

const text = (max: number) =>
  z.string().trim().max(max).optional().or(z.literal(""));
const date = z.string().nullable().optional();

export const propertySchema = z.object({
  name: z.string().trim().min(1, "Enter the house or property name").max(150),
  location: z.string().trim().min(1, "Enter the location").max(200),
  plot_number: text(100),
  notes: z.string().trim().max(2000).optional().or(z.literal(""))
});

export const updatePropertySchema = propertySchema.partial();

export const renterSchema = z.object({
  full_name: z.string().trim().min(1, "Enter the tenant's name").max(150),
  phone: text(50),
  email: text(150),
  id_number: text(100),
  move_in_date: date,
  move_out_date: date,
  notes: z.string().trim().max(2000).optional().or(z.literal(""))
});

export const updateRenterSchema = renterSchema.partial();

const contractBase = z.object({
  rental_tenant_id: z.string().uuid().nullable().optional().or(z.literal("")),
  start_date: date,
  duration_months: z.union([z.number(), z.string()]).nullable().optional(),
  expiry_date: date,
  file_data: z
    .string()
    .max(7_000_000, "File must be 5 MB or smaller")
    .regex(
      /^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,/i,
      "Upload a JPG, PNG, WEBP image or a PDF file"
    )
    .optional(),
  file_name: z.string().max(255).optional()
});

export const contractSchema = contractBase;
export const updateContractSchema = contractBase;
