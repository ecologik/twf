-- Made-up people groups on the fake people (supabase/seed/fake_people.sql).
-- None of this is real TWF data.
--
-- Run once in the Supabase SQL Editor after the people_groups migration.
-- To remove them later, run the delete at the bottom.

insert into public.people_groups (name, kind, note) values
  ('Hollis family', 'family', 'Sample data'),
  ('Vogel Farms',   'farm',   'Sample data'),
  ('Yoder family',  'family', 'Sample data')
on conflict do nothing;

insert into public.people_group_members (group_id, person_id, relation)
select g.id, p.id, v.relation
from (values
  ('Hollis family', 'Bob Hollis',       'Father'),
  ('Hollis family', 'Patricia Sheets',  'Daughter'),
  ('Vogel Farms',   'Karen Vogel',      'Owner'),
  ('Vogel Farms',   'Dale Perkins',     'Farm manager'),
  ('Vogel Farms',   'Howard Brenneman', 'Landlord'),
  ('Yoder family',  'James Yoder',      null),
  ('Yoder family',  'Gene Harms',       'Brother-in-law')
) as v(grp, name, relation)
join public.people_groups g on g.name = v.grp
join public.people p on p.name = v.name
on conflict do nothing;

-- To remove:
-- delete from public.people_groups where note = 'Sample data';

-- Made-up "Other details" on a few fake people.
insert into public.person_fields (person_id, label, value, sort_order)
select p.id, v.label, v.value, v.ord
from (values
  ('Bob Hollis',  'Church',        'Milford United Methodist', 10),
  ('Bob Hollis',  'Acres farmed',  '640',                      20),
  ('Karen Vogel', 'Best time to call', 'After 7 pm',           10),
  ('Karen Vogel', 'Acres farmed',  '1,200',                    20)
) as v(name, label, value, ord)
join public.people p on p.name = v.name;

-- To remove:
-- delete from public.person_fields where label in ('Church', 'Acres farmed', 'Best time to call');
