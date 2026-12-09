-- Made-up second phones and personal emails for a few of the fake people
-- (fake_people.sql), so the Mobile / Other phone and Work / Personal email
-- fields have something in them. Invented 555 numbers and example.com
-- addresses; none of this is real TWF data.
--
-- Run by hand in the Supabase SQL Editor after migration
-- 20261209010000_people_second_contact.sql. Safe to run twice.

update public.people set other_phone = '574-555-0210', personal_email = 'dana.w.home@example.com'
 where email = 'dana.whitfield@example.com';
update public.people set personal_email = 'mreyes.family@example.com'
 where email = 'marcus.reyes@example.com';
update public.people set other_phone = '574-555-0213'
 where name = 'Bob Hollis' and record_type = 'farmer';
update public.people set other_phone = '574-555-0216', personal_email = 'denmanfarm@example.com'
 where name = 'Ray Denman' and record_type = 'farmer';
update public.people set personal_email = 'tloveless@example.com'
 where name = 'Tom Loveless' and record_type = 'farmer';
update public.people set other_phone = '574-555-0243'
 where email = 'mike@stutzmanearth.example.com';
