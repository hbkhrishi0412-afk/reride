-- Lets renters and owners remove finished bookings from their own lists.
-- Rows are kept (payouts and admin still see them); only the per-side list hides them.
alter table public.parking_bookings add column if not exists owner_hidden boolean not null default false;
alter table public.parking_bookings add column if not exists renter_hidden boolean not null default false;
