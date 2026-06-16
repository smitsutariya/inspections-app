-- Per-section initials captured during inspections
-- Stores landlord + tenant initials for each section of a given inspection.
-- On a move-in report  : stores move-in initials (landlord_initials, tenant_initials)
-- On a move-out report : stores move-out initials; move-in initials come from the linked inspection
CREATE TABLE IF NOT EXISTS public.inspection_section_initials (
  inspection_id    uuid REFERENCES public.inspections(id) ON DELETE CASCADE,
  section_id       uuid REFERENCES public.inspection_sections(id) ON DELETE CASCADE,
  landlord_initials text NOT NULL DEFAULT '',
  tenant_initials  text NOT NULL DEFAULT '',
  updated_at       timestamptz DEFAULT now(),
  PRIMARY KEY (inspection_id, section_id)
);

-- RLS: all authenticated users can read/write
ALTER TABLE public.inspection_section_initials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated full access on section_initials"
  ON public.inspection_section_initials
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);
