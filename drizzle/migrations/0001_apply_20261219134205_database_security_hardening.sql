-- Security hardening (Lovable security findings, 2026-12-19)

-- 1) Push notification history is admin-only (repeat of the previous
--    migration, in case it was never applied to the database).
DROP POLICY IF EXISTS "Users can see notifications history" ON public.push_notifications;

-- 2) Nobody can grant themselves teacher access at signup.
--    New accounts are always students; only the app owners are admins.
--    Teacher role is granted afterwards by an admin.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _role public.app_role;
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', '')
  )
  ON CONFLICT (id) DO NOTHING;

  IF lower(NEW.email) IN ('luan-kauan1@hotmail.com', 'odamarasenganchidori@gmail.com') THEN
    _role := 'admin'::public.app_role;
  ELSE
    _role := 'student'::public.app_role;
  END IF;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, _role)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$function$;

-- 3) Students cannot unlock instruments for themselves or link
--    themselves to a non-teacher by updating their own profile row.
CREATE OR REPLACE FUNCTION public.protect_profile_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Service role / direct database access has no auth.uid().
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.unlocked_instruments IS DISTINCT FROM OLD.unlocked_instruments
     AND NOT public.has_role(auth.uid(), 'teacher'::public.app_role)
     AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only teachers or admins can change unlocked instruments';
  END IF;

  IF NEW.teacher_id IS DISTINCT FROM OLD.teacher_id
     AND NEW.teacher_id IS NOT NULL
     AND NOT public.has_role(NEW.teacher_id, 'teacher'::public.app_role)
     AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Teacher link must point to a teacher account';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_privileges ON public.profiles;
CREATE TRIGGER protect_profile_privileges
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privileges();

-- 4) Teacher directory is for signed-in users only, and role checks
--    are not callable by anonymous visitors.
DROP POLICY IF EXISTS "Anyone can view teacher directory" ON public.profiles;
CREATE POLICY "Signed-in users can view teacher directory"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (public.has_role(id, 'teacher'::public.app_role));

REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;

-- 5) Shared-file buckets must be private (signed URLs still work);
--    a public bucket lets anyone list/download its files.
-- Applied through the Storage API because writes to storage.buckets are rejected in migrations.