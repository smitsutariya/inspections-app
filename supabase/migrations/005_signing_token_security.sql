-- Add secure token columns for tenant signing link validation
ALTER TABLE inspections
  ADD COLUMN IF NOT EXISTS tenant_signing_token text,
  ADD COLUMN IF NOT EXISTS tenant_signing_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS pm_signing_token_expires_at timestamptz;
