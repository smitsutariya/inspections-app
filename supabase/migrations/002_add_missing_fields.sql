-- ============================================================
-- 002_add_missing_fields.sql
-- Adds all fields present in the RTB Condition Inspection PDF
-- that were missing from the live schema.
-- Run in Supabase → SQL Editor
-- ============================================================

-- ── inspections ──────────────────────────────────────────────
ALTER TABLE public.inspections
  -- Bike room keys (was on PDF page 3, missing from app)
  ADD COLUMN IF NOT EXISTS bike_room_given      integer default 0,
  ADD COLUMN IF NOT EXISTS bike_room_returned   integer default 0,

  -- Smoke alarm comment (was on PDF page 3)
  ADD COLUMN IF NOT EXISTS smoke_alarm_comment  text,

  -- Repairs to be completed at start of tenancy (Part III)
  ADD COLUMN IF NOT EXISTS repairs_at_start     text,

  -- Tenant contact numbers (PDF page 4)
  ADD COLUMN IF NOT EXISTS tenant_phone_home    text,
  ADD COLUMN IF NOT EXISTS tenant_phone_cell    text,

  -- Forwarding address — structured fields (PDF page 4)
  -- (replaces the single forwarding_address free-text field)
  ADD COLUMN IF NOT EXISTS tenant_forwarding_apt      text,
  ADD COLUMN IF NOT EXISTS tenant_forwarding_street   text,
  ADD COLUMN IF NOT EXISTS tenant_forwarding_city     text,
  ADD COLUMN IF NOT EXISTS tenant_forwarding_province text,
  ADD COLUMN IF NOT EXISTS tenant_forwarding_postal   text,

  -- Move-out Part IV declarations (PDF page 4)
  ADD COLUMN IF NOT EXISTS move_out_carpet_receipt        boolean default false,
  ADD COLUMN IF NOT EXISTS move_out_possessions_removed   boolean default false;


-- ── deposit_statements ───────────────────────────────────────
ALTER TABLE public.deposit_statements
  -- Suite cleaning hours (PDF page 4)
  ADD COLUMN IF NOT EXISTS suite_cleaning_hours  numeric(6,2) default 0,

  -- Tenant forfeit checkbox + amount (PDF page 4)
  ADD COLUMN IF NOT EXISTS tenant_forfeit_checked  boolean default false,
  ADD COLUMN IF NOT EXISTS tenant_forfeit_amount   numeric(10,2) default 0,
  ADD COLUMN IF NOT EXISTS tenant_forfeit_note     text,

  -- Tenant overage (owes beyond deposit) checkbox + amount (PDF page 4)
  ADD COLUMN IF NOT EXISTS tenant_overage_checked  boolean default false,
  ADD COLUMN IF NOT EXISTS tenant_overage_amount   numeric(10,2) default 0;
