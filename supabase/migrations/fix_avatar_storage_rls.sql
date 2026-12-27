-- ============================================================================
-- EventCheckRijan: Fix RLS Policy Upload Foto Profil (Bucket eventcheck-branding)
-- Non-destructive SQL fix (aman dijalankan berulang kali di SQL Editor)
-- ============================================================================

-- 1. Pastikan bucket 'eventcheck-branding' ada dan disetel public = true
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'eventcheck-branding',
  'eventcheck-branding',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = GREATEST(COALESCE(storage.buckets.file_size_limit, 5242880), 5242880),
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']::text[];

-- 2. RLS Policy pada storage.objects untuk bucket 'eventcheck-branding'
-- Catatan: upsert = true membutuhkan izin SELECT, INSERT, dan UPDATE pada storage.objects

DROP POLICY IF EXISTS "eventcheck_branding_authenticated_select" ON storage.objects;
CREATE POLICY "eventcheck_branding_authenticated_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'eventcheck-branding');

DROP POLICY IF EXISTS "eventcheck_branding_authenticated_insert" ON storage.objects;
CREATE POLICY "eventcheck_branding_authenticated_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'eventcheck-branding');

DROP POLICY IF EXISTS "eventcheck_branding_authenticated_update" ON storage.objects;
CREATE POLICY "eventcheck_branding_authenticated_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'eventcheck-branding')
  WITH CHECK (bucket_id = 'eventcheck-branding');

DROP POLICY IF EXISTS "eventcheck_branding_authenticated_delete" ON storage.objects;
CREATE POLICY "eventcheck_branding_authenticated_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'eventcheck-branding');

-- 3. (Opsional & aman) Pastikan user authenticated dapat memperbarui baris profil miliknya sendiri di public.profiles
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
  ) THEN
    DROP POLICY IF EXISTS "profiles_self_update" ON public.profiles;
    CREATE POLICY "profiles_self_update"
      ON public.profiles
      FOR UPDATE
      TO authenticated
      USING (auth.uid() = id)
      WITH CHECK (auth.uid() = id);
  END IF;
END
$$;
