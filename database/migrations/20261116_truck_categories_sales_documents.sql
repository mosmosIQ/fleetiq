-- Truck category: Transit (default, so all existing trucks stay Transit) or Local
-- with a sub-category. Also stores purchase / sale details and the expiry dates
-- of the extra truck documents. Nothing is deleted or changed in existing rows.
ALTER TABLE trucks
  ADD COLUMN IF NOT EXISTS operation_type VARCHAR(10) NOT NULL DEFAULT 'TRANSIT',
  ADD COLUMN IF NOT EXISTS local_category VARCHAR(40),
  ADD COLUMN IF NOT EXISTS latra_expiry_date DATE,
  ADD COLUMN IF NOT EXISTS comesa_expiry_date DATE,
  ADD COLUMN IF NOT EXISTS usalama_expiry_date DATE,
  ADD COLUMN IF NOT EXISTS purchase_price NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS purchase_currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS purchase_date DATE,
  ADD COLUMN IF NOT EXISTS sale_price NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS sale_currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS sale_date DATE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'trucks_category_check'
  ) THEN
    ALTER TABLE trucks ADD CONSTRAINT trucks_category_check CHECK (
      (operation_type = 'TRANSIT' AND local_category IS NULL)
      OR (
        operation_type = 'LOCAL'
        AND local_category IN ('BAHLA', 'LIEMBA_SISAL', 'NASSOR_RASHID_AHMED', 'PRIVATE')
      )
    );
  END IF;
END $$;

-- Allow the new "SOLD" truck status if the database restricts the status values.
ALTER TABLE trucks DROP CONSTRAINT IF EXISTS trucks_status_check;

CREATE INDEX IF NOT EXISTS idx_trucks_tenant_category
  ON trucks (tenant_id, operation_type, local_category);
