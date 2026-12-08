import { api } from "./api";

export type TruckDocumentType =
  | "TRUCK_INSURANCE"
  | "TRUCK_PURCHASE"
  | "TRUCK_SALE"
  | "TRUCK_LATRA"
  | "TRUCK_REG_CARD"
  | "TRUCK_COMESA"
  | "TRUCK_USALAMA";

export interface TruckDocumentMeta {
  id: string;
  document_type: TruckDocumentType;
  file_name?: string | null;
  mime_type?: string | null;
  created_at: string;
}

export interface TruckWithDocuments {
  id: string;
  plate_number: string;
  truck_type?: string | null;
  status: string;
  operation_type: "TRANSIT" | "LOCAL";
  local_category?: string | null;

  insurance_number?: string | null;
  insurance_expiry_date?: string | null;
  latra_expiry_date?: string | null;
  comesa_expiry_date?: string | null;
  usalama_expiry_date?: string | null;

  purchase_price?: string | null;
  purchase_currency?: string | null;
  purchase_date?: string | null;
  sale_price?: string | null;
  sale_currency?: string | null;
  sale_date?: string | null;

  documents: TruckDocumentMeta[];
}

export interface TruckDetailsInput {
  insurance_number?: string;
  insurance_expiry_date?: string;
  latra_expiry_date?: string;
  comesa_expiry_date?: string;
  usalama_expiry_date?: string;
  purchase_price?: string;
  purchase_currency?: string;
  purchase_date?: string;
  sale_price?: string;
  sale_currency?: string;
  sale_date?: string;
}

export interface TruckDocumentFile {
  id: string;
  document_type: TruckDocumentType;
  file_name?: string | null;
  file_url: string;
}

export async function listTruckDocuments() {
  const response = await api.get<TruckWithDocuments[]>("/truck-documents");
  return response.data;
}

export async function updateTruckDetails(
  truckId: string,
  data: TruckDetailsInput
) {
  const response = await api.patch<{ id: string; marked_sold: boolean }>(
    `/truck-documents/${truckId}/details`,
    data
  );
  return response.data;
}

export async function uploadTruckDocument(
  truckId: string,
  type: TruckDocumentType,
  data: { file_data: string; file_name?: string }
) {
  const response = await api.post(`/truck-documents/${truckId}/${type}`, data);
  return response.data;
}

export async function getTruckDocumentFile(documentId: string) {
  const response = await api.get<TruckDocumentFile>(
    `/truck-documents/file/${documentId}`
  );
  return response.data;
}

export async function deleteTruckDocument(documentId: string) {
  await api.delete(`/truck-documents/file/${documentId}`);
}
