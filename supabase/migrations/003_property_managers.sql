-- Property Managers table — stores app-level PM contact info for remote signing links
CREATE TABLE IF NOT EXISTS public.property_managers (
  id       uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  name     text        NOT NULL,
  email    text        NOT NULL UNIQUE,
  title    text        NOT NULL DEFAULT 'Property Manager',
  created_at timestamptz DEFAULT now()
);

-- Seed the three placeholder PMs
INSERT INTO public.property_managers (name, email, title) VALUES
  ('Property Manager',  'propertmanager@wpm.com', 'Property Manager'),
  ('PM Warrington',     'pmwarrington@wpm.com',   'Property Manager'),
  ('Smit',              'smit@wpm.com',            'Property Manager')
ON CONFLICT (email) DO NOTHING;

-- RLS: allow all authenticated users to read (needed for the dropdown)
ALTER TABLE public.property_managers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can read property_managers"
  ON public.property_managers FOR SELECT
  TO authenticated USING (true);

-- Add pm_signing_token to inspections so we can validate the PM link
ALTER TABLE public.inspections
  ADD COLUMN IF NOT EXISTS pm_signing_token text,
  ADD COLUMN IF NOT EXISTS landlord_signature_data text;
