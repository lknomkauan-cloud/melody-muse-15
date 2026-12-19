-- Security fix: the push notification history is internal admin data.
-- The "Users can see notifications history" policy used USING (true),
-- letting every authenticated user read all rows. No app screen reads
-- this table (only the server inserts into it), so drop the permissive
-- policy and keep access restricted to admins via the existing
-- "Admins can manage push notifications" policy.
DROP POLICY IF EXISTS "Users can see notifications history" ON public.push_notifications;
