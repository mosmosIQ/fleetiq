import { z } from "zod";

const text = z.string().trim().max(100).nullable().optional();
const date = z.string().nullable().optional();
const price = z.union([z.number(), z.string()]).nullable().optional();

export const updateTruckDetailsSchema = z.object({
  insurance_number: text,
  insurance_expiry_date: date,
  latra_expiry_date: date,
  comesa_expiry_date: date,
  usalama_expiry_date: date,
  purchase_price: price,
  purchase_currency: z.enum(["USD", "TZS"]).optional(),
  purchase_date: date,
  sale_price: price,
  sale_currency: z.enum(["USD", "TZS"]).optional(),
  sale_date: date
});
