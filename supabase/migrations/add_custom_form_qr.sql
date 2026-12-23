-- ============================================================================
-- EventCheckRijan: Custom Form Builder, QR Self Check-in & Dynamic Table
-- Non-destructive migration (aman untuk data lama)
-- ============================================================================

-- 1. Tambah kolom pada tabel public.events
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS form_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS table_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS public_slug TEXT;

-- Isi public_slug dari portal_slug (jika ada) atau generate dari nama + id untuk data lama
UPDATE public.events
SET public_slug = COALESCE(
  NULLIF(btrim(portal_slug), ''),
  COALESCE(
    NULLIF(
      trim(BOTH '-' FROM regexp_replace(lower(trim(COALESCE(name, ''))), '[^a-z0-9]+', '-', 'g')),
      ''
    ),
    'event'
  ) || '-' || left(replace(id::text, '-', ''), 8)
)
WHERE public_slug IS NULL OR btrim(public_slug) = '';

CREATE UNIQUE INDEX IF NOT EXISTS events_public_slug_lower_uidx
  ON public.events (lower(public_slug));

-- Trigger otomatis mengisi public_slug pada event baru jika kosong
CREATE OR REPLACE FUNCTION public.set_event_public_slug()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  base_slug text;
BEGIN
  IF NEW.public_slug IS NULL OR btrim(NEW.public_slug) = '' THEN
    IF NEW.portal_slug IS NOT NULL AND btrim(NEW.portal_slug) <> '' THEN
      NEW.public_slug := NEW.portal_slug;
    ELSE
      base_slug := trim(BOTH '-' FROM regexp_replace(
        lower(trim(COALESCE(NEW.name, ''))),
        '[^a-z0-9]+', '-', 'g'
      ));
      IF base_slug = '' THEN
        base_slug := 'event';
      END IF;
      NEW.public_slug := base_slug || '-' || left(replace(gen_random_uuid()::text, '-', ''), 8);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS events_set_public_slug ON public.events;
CREATE TRIGGER events_set_public_slug
BEFORE INSERT ON public.events
FOR EACH ROW
EXECUTE FUNCTION public.set_event_public_slug();

-- 2. Tambah kolom pada tabel public.guests
ALTER TABLE public.guests
  ADD COLUMN IF NOT EXISTS custom_responses JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ DEFAULT NULL;

CREATE INDEX IF NOT EXISTS guests_custom_responses_gin_idx
  ON public.guests USING gin (custom_responses);

-- 3. Kebijakan RLS (Row Level Security)
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guests ENABLE ROW LEVEL SECURITY;

-- Events: Publik (anon) hanya boleh SELECT event aktif
DROP POLICY IF EXISTS "events_public_read_active" ON public.events;
CREATE POLICY "events_public_read_active"
  ON public.events
  FOR SELECT
  TO anon
  USING (status = 'active');

-- Events: Admin (authenticated) memiliki akses penuh
DROP POLICY IF EXISTS "events_admin_full_access" ON public.events;
CREATE POLICY "events_admin_full_access"
  ON public.events
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Guests: Publik (anon) boleh INSERT untuk registrasi/check-in mandiri pada event aktif
-- (TIDAK ada policy SELECT untuk anon agar data tamu tetap aman)
DROP POLICY IF EXISTS "guests_public_self_insert" ON public.guests;
CREATE POLICY "guests_public_self_insert"
  ON public.guests
  FOR INSERT
  TO anon
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = event_id
        AND e.status = 'active'
    )
  );

-- Guests: Admin (authenticated) memiliki akses penuh
DROP POLICY IF EXISTS "guests_admin_full_access" ON public.guests;
CREATE POLICY "guests_admin_full_access"
  ON public.guests
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4. RPC Aman untuk Self Check-in Publik via QR
-- Mengembalikan kode registrasi & waktu check-in ke tamu tanpa membuka SELECT tabel guests ke anon
CREATE OR REPLACE FUNCTION public.public_self_checkin(
  p_event_identifier text,
  p_name text,
  p_institution text DEFAULT NULL,
  p_category text DEFAULT 'Reguler',
  p_custom_responses jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_guest public.guests%ROWTYPE;
  v_identifier text := btrim(COALESCE(p_event_identifier, ''));
  v_code text;
BEGIN
  IF v_identifier = '' THEN
    RAISE EXCEPTION 'Identifier event tidak valid.';
  END IF;

  IF NULLIF(btrim(COALESCE(p_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Nama tamu wajib diisi.';
  END IF;

  SELECT *
  INTO v_event
  FROM public.events e
  WHERE (
    e.id::text = v_identifier
    OR lower(e.public_slug) = lower(v_identifier)
    OR lower(e.portal_slug) = lower(v_identifier)
  )
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event tidak ditemukan.';
  END IF;

  IF v_event.status <> 'active' THEN
    RAISE EXCEPTION 'Registrasi/check-in untuk event ini belum dibuka atau sudah ditutup.';
  END IF;

  v_code := 'ER-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.guests (
    event_id,
    name,
    institution,
    category,
    invitation_code,
    invite_token,
    status,
    source,
    checked_in_at,
    custom_responses
  ) VALUES (
    v_event.id,
    btrim(p_name),
    NULLIF(btrim(COALESCE(p_institution, '')), ''),
    COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), 'Reguler'),
    v_code,
    gen_random_uuid(),
    'Hadir',
    'Walk-in',
    now(),
    COALESCE(p_custom_responses, '{}'::jsonb)
  )
  RETURNING * INTO v_guest;

  RETURN jsonb_build_object(
    'id', v_guest.id,
    'name', v_guest.name,
    'invitation_code', v_guest.invitation_code,
    'checked_in_at', v_guest.checked_in_at,
    'event_name', v_event.name,
    'event_date', v_event.event_date,
    'location', v_event.location
  );
END;
$$;

REVOKE ALL ON FUNCTION public.public_self_checkin(text, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_self_checkin(text, text, text, text, jsonb) TO anon, authenticated;
