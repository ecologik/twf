-- Made-up contracting companies for trying out the Contractors page: one for
-- each of the 5 fake contractor people in fake_people.sql, and each of those
-- people matched to their company. Names, numbers and dates are invented
-- (example.com emails, 555 phones). None of this is real TWF data. No
-- insurance certificates or W-9s are attached; pick real ones from Drive.
--
-- The insurance dates are fixed, chosen in December 2026 so that one has
-- expired, one expires within 60 days and the rest are current.
--
-- Run once in the Supabase SQL Editor after the contractors migration and
-- fake_people.sql. To remove them later, run the delete at the bottom.

insert into public.contractors
  (name, short_name, city, state, phone, email, partner_since, insurance_expires,
   invoice_days, on_time_pct, change_order_pct, contracted_fy, rating, notes) values
  ('Frakes Excavating',       'Frakes',        'Warsaw',        'IN', '574-555-0240', 'office@frakes-excavating.example.com', 2021, '2026-11-20', 26, 78.0, 12.4, 186000, 'watch',
   'Low bidder on rock toe work. Two jobs ran late in the wet spring.'),
  ('Vaught Drainage & Tile',  'Vaught',        'Cromwell',      'IN', '574-555-0241', 'office@vaughtdrainage.example.com',    2019, '2027-01-15', 18, 91.0,  5.2, 142500, 'preferred', null),
  ('Lakeland Native Seeding', 'Lakeland Seed', 'Columbia City', 'IN', '260-555-0242', 'office@lakelandseed.example.com',      2020, '2027-06-30',  9, 96.0,  1.8,  48200, 'preferred', null),
  ('Stutzman Earthworks',     'Stutzman',      'Leesburg',      'IN', '574-555-0243', 'office@stutzmanearth.example.com',     2018, '2027-04-30', 34, 87.0,  6.9, 231000, 'approved',
   'Good work, slow to send invoices.'),
  ('Prairie Edge Ecological', 'Prairie Edge',  'Warsaw',        'IN', '574-555-0244', 'office@prairieedge.example.com',       2022, '2027-03-31', 14, 94.0,  3.1,  97600, 'approved', null);

-- Match the fake contractor people to their companies (by the organization
-- they were entered with).
update public.people p
set contractor_id = c.id
from public.contractors c
where p.record_type = 'contractor'
  and lower(p.organization) = lower(c.name)
  and p.email like '%.example.com';

-- To remove the fake companies (their people become unmatched):
-- delete from public.contractors where email like '%.example.com';
