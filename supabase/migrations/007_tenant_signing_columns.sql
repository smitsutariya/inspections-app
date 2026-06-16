-- ============================================================
-- 007_tenant_signing_columns.sql
-- Ensures all columns used by tenant-signing flows exist.
-- Several of these were added manually to the DB and were
-- missing from the migration history, causing silent update
-- failures when tenants (or PMs) tried to save signatures.
-- ============================================================

ALTER TABLE public.inspections
  -- Signature image data (base64 PNG from canvas)
  ADD COLUMN IF NOT EXISTS tenant_signature_data    text,
  ADD COLUMN IF NOT EXISTS landlord_signature_data  text,

  -- Tenant agreement / disagreement fields
  ADD COLUMN IF NOT EXISTS tenant_disagreement_reason text,

  -- Legacy single-string forwarding address (structured fields added in 002)
  ADD COLUMN IF NOT EXISTS forwarding_address       text,

  -- Tenant e-mail (needed to send the signing link)
  ADD COLUMN IF NOT EXISTS tenant_email             text,

  -- Remote-signing tokens (added in 005, kept here for idempotency)
  ADD COLUMN IF NOT EXISTS tenant_signing_token              text,
  ADD COLUMN IF NOT EXISTS tenant_signing_token_expires_at   timestamptz,
  ADD COLUMN IF NOT EXISTS pm_signing_token                  text,
  ADD COLUMN IF NOT EXISTS pm_signing_token_expires_at       timestamptz;

-- Grant the anon role table-level SELECT and UPDATE so that the
-- RLS policies created in 006 are actually evaluated.
-- (Without this grant, Postgres rejects the operation before
--  consulting RLS, causing silent failures on the sign pages.)
GRANT SELECT, UPDATE ON public.inspections TO anon;
GRANT SELECT, INSERT ON public.audit_logs   TO anon;
