-- The app no longer records queries; block anonymous writes entirely.
revoke insert, update, delete on table public.consultas from anon, authenticated;
