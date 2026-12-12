import { api } from "./api";

export interface RentalProperty {
  id: string;
  name: string;
  location: string;
  plot_number?: string | null;
  notes?: string | null;
  current_renter_id?: string | null;
  current_renter_name?: string | null;
  current_renter_phone?: string | null;
  contract_id?: string | null;
  contract_start_date?: string | null;
  contract_duration_months?: number | null;
  contract_expiry_date?: string | null;
  contract_has_file?: boolean;
}

export interface Renter {
  id: string;
  full_name: string;
  phone?: string | null;
  email?: string | null;
  id_number?: string | null;
  move_in_date?: string | null;
  move_out_date?: string | null;
  notes?: string | null;
}

export interface RentalContract {
  id: string;
  rental_tenant_id?: string | null;
  renter_name?: string | null;
  start_date?: string | null;
  duration_months?: number | null;
  expiry_date: string;
  file_name?: string | null;
  has_file: boolean;
  created_at: string;
}

export interface PropertyDetail {
  property: RentalProperty;
  tenants: Renter[];
  contracts: RentalContract[];
}

export interface PropertyInput {
  name: string;
  location: string;
  plot_number?: string;
  notes?: string;
}

export interface RenterInput {
  full_name: string;
  phone?: string;
  email?: string;
  id_number?: string;
  move_in_date?: string;
  move_out_date?: string;
  notes?: string;
}

export interface ContractInput {
  rental_tenant_id?: string;
  start_date?: string;
  duration_months?: string;
  expiry_date?: string;
  file_data?: string;
  file_name?: string;
}

export async function getRentalAccess() {
  const response = await api.get<{ allowed: boolean }>("/rentals/access");
  return response.data.allowed;
}

export async function listProperties() {
  const response = await api.get<RentalProperty[]>("/rentals/properties");
  return response.data;
}

export async function createProperty(data: PropertyInput) {
  const response = await api.post("/rentals/properties", data);
  return response.data;
}

export async function updateProperty(id: string, data: Partial<PropertyInput>) {
  const response = await api.patch(`/rentals/properties/${id}`, data);
  return response.data;
}

export async function getProperty(id: string) {
  const response = await api.get<PropertyDetail>(`/rentals/properties/${id}`);
  return response.data;
}

export async function createRenter(propertyId: string, data: RenterInput) {
  const response = await api.post(`/rentals/properties/${propertyId}/tenants`, data);
  return response.data;
}

export async function updateRenter(id: string, data: Partial<RenterInput>) {
  const response = await api.patch(`/rentals/tenants/${id}`, data);
  return response.data;
}

export async function createContract(propertyId: string, data: ContractInput) {
  const response = await api.post(`/rentals/properties/${propertyId}/contracts`, data);
  return response.data;
}

export async function updateContract(id: string, data: ContractInput) {
  const response = await api.patch(`/rentals/contracts/${id}`, data);
  return response.data;
}

export async function getContractFile(id: string) {
  const response = await api.get<{ id: string; file_name?: string | null; file_url: string }>(
    `/rentals/contracts/${id}/file`
  );
  return response.data;
}
