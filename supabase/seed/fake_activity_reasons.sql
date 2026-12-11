-- Made-up reasons on the fake Activity log entries
-- (supabase/seed/fake_person_activities.sql). None of this is real TWF data.
--
-- Run once in the Supabase SQL Editor after the activity_reasons migration.
-- To remove them later, run the delete at the bottom.

insert into public.person_activity_reasons (activity_id, reason_id)
select a.id, r.id
from (values
  ('Bob Hollis',       'Talked after church%',     'Potential project'),
  ('Karen Vogel',      'Came to the Turkey Creek%', 'Volunteer'),
  ('Howard Brenneman', 'Site walk%',               'Potential project'),
  ('Howard Brenneman', 'Site walk%',               'Donor')
) as v(name, body_like, reason)
join public.people p on p.name = v.name
join public.person_activities a on a.person_id = p.id and a.body like v.body_like and a.author_name = 'Sample data'
join public.activity_reasons r on r.name = v.reason
on conflict do nothing;

-- To remove:
-- delete from public.person_activity_reasons where activity_id in
--   (select id from public.person_activities where author_name = 'Sample data');
