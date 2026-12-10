-- Property rental module. It is only available to users that have
-- can_manage_properties = true (set below for Nyari only).
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS can_manage_properties BOOLEAN NOT NULL DEFAULT false;

UPDATE users
SET can_manage_properties = true
WHERE lower(email) = 'nyari@control.com';

CREATE TABLE IF NOT EXISTS rental_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  name VARCHAR(150) NOT NULL,
  location VARCHAR(200) NOT NULL,
  plot_number VARCHAR(100),
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rental_tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  property_id UUID NOT NULL REFERENCES rental_properties(id),
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(50),
  email VARCHAR(150),
  id_number VARCHAR(100),
  move_in_date DATE,
  move_out_date DATE,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rental_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  property_id UUID NOT NULL REFERENCES rental_properties(id),
  rental_tenant_id UUID REFERENCES rental_tenants(id),
  start_date DATE,
  duration_months INTEGER,
  expiry_date DATE NOT NULL,
  file_url TEXT,
  file_name VARCHAR(255),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rental_properties_tenant ON rental_properties (tenant_id);
CREATE INDEX IF NOT EXISTS idx_rental_tenants_property ON rental_tenants (property_id);
CREATE INDEX IF NOT EXISTS idx_rental_contracts_property ON rental_contracts (property_id, expiry_date);
