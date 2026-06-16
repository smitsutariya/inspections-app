-- ============================================================
-- 006_rls_policies.sql
-- Replace broad "authenticated = full access" policies with
-- role-aware and token-aware policies.
-- ============================================================

-- ── Helper: get current user's role ──────────────────────────
-- Used inside policies to avoid repeated sub-selects.
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid()
$$;

-- ── Helper: get current user's assigned property_id ──────────
CREATE OR REPLACE FUNCTION public.current_user_property_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT property_id FROM public.profiles WHERE id = auth.uid()
$$;


-- ============================================================
-- PROFILES
-- ============================================================
DROP POLICY IF EXISTS "users manage own profile" ON public.profiles;

-- Everyone can read profiles (needed for dropdowns, audit display)
CREATE POLICY "profiles: authenticated can read all"
  ON public.profiles FOR SELECT TO authenticated USING (true);

-- Users can only update their own profile
CREATE POLICY "profiles: users update own"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- Only admins can delete profiles
CREATE POLICY "profiles: admin delete"
  ON public.profiles FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');


-- ============================================================
-- PROPERTIES
-- ============================================================
DROP POLICY IF EXISTS "authenticated read properties" ON public.properties;
DROP POLICY IF EXISTS "admin manage properties" ON public.properties;

-- All authenticated staff can read properties (needed for dropdowns everywhere)
CREATE POLICY "properties: authenticated read"
  ON public.properties FOR SELECT TO authenticated USING (true);

-- Only admins and property managers can create/update/delete
CREATE POLICY "properties: admin and pm write"
  ON public.properties FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('admin', 'property_manager'));

CREATE POLICY "properties: admin and pm update"
  ON public.properties FOR UPDATE TO authenticated
  USING (public.current_user_role() IN ('admin', 'property_manager'));

CREATE POLICY "properties: admin delete"
  ON public.properties FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');


-- ============================================================
-- UNITS
-- ============================================================
DROP POLICY IF EXISTS "authenticated read units" ON public.units;
DROP POLICY IF EXISTS "admin manage units" ON public.units;

-- All authenticated staff can read units
CREATE POLICY "units: authenticated read"
  ON public.units FOR SELECT TO authenticated USING (true);

-- Only admins and property managers can create/update/delete
CREATE POLICY "units: admin and pm write"
  ON public.units FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('admin', 'property_manager'));

CREATE POLICY "units: admin and pm update"
  ON public.units FOR UPDATE TO authenticated
  USING (public.current_user_role() IN ('admin', 'property_manager'));

CREATE POLICY "units: admin delete"
  ON public.units FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');


-- ============================================================
-- INSPECTIONS
-- ============================================================
DROP POLICY IF EXISTS "authenticated manage inspections" ON public.inspections;

-- Admins and PMs: full access to all inspections
-- Building managers: only their assigned property
CREATE POLICY "inspections: read"
  ON public.inspections FOR SELECT TO authenticated
  USING (
    public.current_user_role() IN ('admin', 'property_manager')
    OR property_id = public.current_user_property_id()
  );

CREATE POLICY "inspections: insert"
  ON public.inspections FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() IN ('admin', 'property_manager')
    OR property_id = public.current_user_property_id()
  );

CREATE POLICY "inspections: update"
  ON public.inspections FOR UPDATE TO authenticated
  USING (
    public.current_user_role() IN ('admin', 'property_manager')
    OR property_id = public.current_user_property_id()
  );

CREATE POLICY "inspections: delete"
  ON public.inspections FOR DELETE TO authenticated
  USING (public.current_user_role() IN ('admin', 'property_manager'));

-- ── Anon signing access (tenant) ─────────────────────────────
-- Allows unauthenticated tenants to load and sign via a valid token link.
CREATE POLICY "inspections: anon read by tenant token"
  ON public.inspections FOR SELECT TO anon
  USING (
    tenant_signing_token IS NOT NULL
    AND tenant_signing_token_expires_at > now()
  );

CREATE POLICY "inspections: anon update tenant signature"
  ON public.inspections FOR UPDATE TO anon
  USING (
    tenant_signing_token IS NOT NULL
    AND tenant_signing_token_expires_at > now()
    AND tenant_signed_at IS NULL
  )
  WITH CHECK (true);

-- ── Anon signing access (PM) ──────────────────────────────────
CREATE POLICY "inspections: anon read by pm token"
  ON public.inspections FOR SELECT TO anon
  USING (
    pm_signing_token IS NOT NULL
    AND pm_signing_token_expires_at > now()
  );

CREATE POLICY "inspections: anon update pm signature"
  ON public.inspections FOR UPDATE TO anon
  USING (
    pm_signing_token IS NOT NULL
    AND pm_signing_token_expires_at > now()
    AND landlord_signed_at IS NULL
  )
  WITH CHECK (true);


-- ============================================================
-- INSPECTION SECTIONS & ITEMS (template data — read-only for most)
-- ============================================================
DROP POLICY IF EXISTS "authenticated manage items" ON public.inspection_items;

CREATE POLICY "inspection_items: authenticated read"
  ON public.inspection_items FOR SELECT TO authenticated USING (true);

CREATE POLICY "inspection_items: admin and pm write"
  ON public.inspection_items FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('admin', 'property_manager'));

CREATE POLICY "inspection_items: admin and pm update"
  ON public.inspection_items FOR UPDATE TO authenticated
  USING (public.current_user_role() IN ('admin', 'property_manager'));

CREATE POLICY "inspection_items: admin delete"
  ON public.inspection_items FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');


-- ============================================================
-- INSPECTION RESPONSES (if table exists)
-- ============================================================
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'inspection_responses') THEN
    ALTER TABLE public.inspection_responses ENABLE ROW LEVEL SECURITY;

    EXECUTE $p$
      CREATE POLICY "responses: authenticated full access"
        ON public.inspection_responses FOR ALL TO authenticated USING (true) WITH CHECK (true)
    $p$;
  END IF;
END $$;


-- ============================================================
-- INSPECTION PHOTOS
-- ============================================================
DROP POLICY IF EXISTS "authenticated manage photos" ON public.inspection_photos;

CREATE POLICY "inspection_photos: authenticated read"
  ON public.inspection_photos FOR SELECT TO authenticated USING (true);

CREATE POLICY "inspection_photos: authenticated insert"
  ON public.inspection_photos FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "inspection_photos: admin and pm delete"
  ON public.inspection_photos FOR DELETE TO authenticated
  USING (public.current_user_role() IN ('admin', 'property_manager'));


-- ============================================================
-- DEPOSIT STATEMENTS
-- ============================================================
DROP POLICY IF EXISTS "authenticated manage deposits" ON public.deposit_statements;

CREATE POLICY "deposits: authenticated read"
  ON public.deposit_statements FOR SELECT TO authenticated USING (true);

CREATE POLICY "deposits: authenticated write"
  ON public.deposit_statements FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "deposits: authenticated update"
  ON public.deposit_statements FOR UPDATE TO authenticated USING (true);

CREATE POLICY "deposits: admin delete"
  ON public.deposit_statements FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');


-- ============================================================
-- AUDIT LOGS
-- ============================================================
DROP POLICY IF EXISTS "authenticated manage audits" ON public.audit_logs;

-- All authenticated users can read audit logs
CREATE POLICY "audit_logs: authenticated read"
  ON public.audit_logs FOR SELECT TO authenticated USING (true);

-- Any authenticated user can insert (they log their own actions)
CREATE POLICY "audit_logs: authenticated insert"
  ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (true);

-- Anon users (tenants/PMs signing) can insert audit log entries
CREATE POLICY "audit_logs: anon insert for signing"
  ON public.audit_logs FOR INSERT TO anon WITH CHECK (true);

-- Only admins can delete audit logs
CREATE POLICY "audit_logs: admin delete"
  ON public.audit_logs FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');


-- ============================================================
-- INSPECTION SECTION INITIALS
-- ============================================================
DROP POLICY IF EXISTS "Authenticated full access on section_initials" ON public.inspection_section_initials;

CREATE POLICY "section_initials: authenticated full access"
  ON public.inspection_section_initials FOR ALL TO authenticated
  USING (true) WITH CHECK (true);


-- ============================================================
-- PROPERTY MANAGERS (lookup table)
-- ============================================================
DROP POLICY IF EXISTS "Authenticated users can read property_managers" ON public.property_managers;

CREATE POLICY "property_managers: authenticated read"
  ON public.property_managers FOR SELECT TO authenticated USING (true);

CREATE POLICY "property_managers: admin write"
  ON public.property_managers FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');
