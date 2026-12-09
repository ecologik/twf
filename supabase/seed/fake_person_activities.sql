-- Made-up Activity log entries and flags for the fake people
-- (supabase/seed/fake_people.sql). None of this is real TWF data.
--
-- Run once in the Supabase SQL Editor after the people_activity migration
-- and fake_people.sql. To remove them later, run the delete at the bottom.

insert into public.person_activities (person_id, kind, happened_on, body, author_name)
select p.id, v.kind, v.happened_on::date, v.body, 'Sample data'
from (values
  ('Bob Hollis',       'in_person', '2026-11-30', 'Talked after church. Interested in cover crops on the north field next fall; wants to know the cost-share rate.'),
  ('Bob Hollis',       'phone',     '2026-12-03', 'Called back with the cost-share numbers. He''ll talk it over with his son and let us know after Christmas.'),
  ('Karen Vogel',      'event',     '2026-10-17', 'Came to the Turkey Creek field day. Asked good questions about two-stage ditches.'),
  ('Karen Vogel',      'email',     '2026-10-20', 'Sent her the two-stage ditch fact sheet and photos from the Grassy Creek site.'),
  ('Patricia Sheets',  'phone',     '2026-11-12', 'Asked us to stop emailing; prefers a phone call once a season. Ticked No communication.'),
  ('Howard Brenneman', 'in_person', '2026-09-08', 'Site walk along the lake frontage with Dana. Agreed to a shoreline buffer quote.'),
  ('Gene Harms',       'in_person', '2026-11-21', 'Saw his daughter at the co-op: Gene passed away earlier this month. Sent a card from the office.')
) as v(name, kind, happened_on, body)
join public.people p on p.name = v.name;

update public.people set no_communication = true where name = 'Patricia Sheets';
update public.people set deceased = true where name = 'Gene Harms';

-- To remove:
-- delete from public.person_activities where author_name = 'Sample data';
-- update public.people set no_communication = false where name = 'Patricia Sheets';
-- update public.people set deceased = false where name = 'Gene Harms';
