-- ============================================================================
-- EventCheckRijan: QR Portal Check-in Privat (Zero Data Leak)
-- Non-destructive migration: hanya menambah RPC SECURITY DEFINER
-- ============================================================================

-- 1. RPC Pencarian Tamu Privat (hanya untuk event aktif, minimal 3 karakter)
-- Tidak mengembalikan data sensitif (no HP, alamat lengkap, donasi, dll).
CREATE OR REPLACE FUNCTION public.portal_find_guest(
  p_event_id uuid,
  p_name_query text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := btrim(COALESCE(p_name_query, ''));
  v_escaped text;
  v_results jsonb;
BEGIN
  IF p_event_id IS NULL OR char_length(v_clean) < 3 THEN
    RETURN '[]'::jsonb;
  END IF;

  -- Pastikan event aktif
  IF NOT EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND e.status = 'active'
  ) THEN
    RETURN '[]'::jsonb;
  END IF;

  -- Escape wildcard LIKE (%, _, \) agar input seperti "%%%" tidak membocorkan semua data
  v_escaped := replace(replace(replace(v_clean, '\', '\\'), '%', '\%'), '_', '\_');

  SELECT COALESCE(jsonb_agg(row_data), '[]'::jsonb)
  INTO v_results
  FROM (
    SELECT jsonb_build_object(
      'id', g.id,
      'name', g.name,
      'almamater', COALESCE(NULLIF(btrim(g.custom_responses->>'almamater'), ''), g.institution, ''),
      'dufah', COALESCE(g.custom_responses->>'dufah', ''),
      'kota', COALESCE(g.custom_responses->>'kab_kota', ''),
      'status_checkin', g.status,
      'checked_in_at', g.checked_in_at,
      'checkin_code', g.invitation_code
    ) AS row_data
    FROM public.guests g
    WHERE g.event_id = p_event_id
      AND g.name ILIKE ('%' || v_escaped || '%') ESCAPE '\'
    ORDER BY
      CASE WHEN lower(btrim(g.name)) = lower(v_clean) THEN 0 ELSE 1 END,
      g.name ASC
    LIMIT 10
  ) sub;

  RETURN v_results;
END;
$$;

-- 2. RPC Konfirmasi Check-in Mandiri dari Portal Privat (idempotent, cegah check-in ganda)
CREATE OR REPLACE FUNCTION public.portal_checkin_guest(
  p_event_id uuid,
  p_guest_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_guest public.guests%ROWTYPE;
  v_already boolean := false;
BEGIN
  IF p_event_id IS NULL OR p_guest_id IS NULL THEN
    RAISE EXCEPTION 'Parameter event atau tamu tidak valid.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND e.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Event tidak aktif atau tidak ditemukan.';
  END IF;

  SELECT *
  INTO v_guest
  FROM public.guests g
  WHERE g.id = p_guest_id
    AND g.event_id = p_event_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data tamu tidak ditemukan pada event ini.';
  END IF;

  v_already := (v_guest.status = 'Hadir' AND v_guest.checked_in_at IS NOT NULL);

  IF NOT v_already THEN
    UPDATE public.guests
    SET
      status = 'Hadir',
      checked_in_at = COALESCE(checked_in_at, now())
    WHERE id = v_guest.id
      AND event_id = p_event_id
    RETURNING * INTO v_guest;
  END IF;

  RETURN jsonb_build_object(
    'id', v_guest.id,
    'name', v_guest.name,
    'almamater', COALESCE(NULLIF(btrim(v_guest.custom_responses->>'almamater'), ''), v_guest.institution, ''),
    'dufah', COALESCE(v_guest.custom_responses->>'dufah', ''),
    'kota', COALESCE(v_guest.custom_responses->>'kab_kota', ''),
    'status_checkin', v_guest.status,
    'checked_in_at', v_guest.checked_in_at,
    'checkin_code', v_guest.invitation_code,
    'already_checked_in', v_already
  );
END;
$$;

REVOKE ALL ON FUNCTION public.portal_find_guest(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_find_guest(uuid, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.portal_checkin_guest(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_checkin_guest(uuid, uuid) TO anon, authenticated;
