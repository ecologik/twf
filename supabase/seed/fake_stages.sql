-- FAKE stages for the sample projects in fake_projects.sql, so the Projects
-- list's Stage column and filters have something to show. Run by hand in the
-- SQL Editor after the program_stages migration. Never a migration.
--
-- Names are from the default stage list. A project whose program has its own
-- stages lands on the same-named stage there (else the same step).

update public.projects p
set stage_id = st.id
from (values
  ('Syracuse inlet shoreline stabilization — Reach 2',  'Monitoring'),
  ('Tippecanoe Lake headwater wetland restoration',     'Design & permits'),
  ('Grassy Creek two-stage ditch — CR 500N',            'Construction'),
  ('Webster Lake riparian buffer — Hollis farm',        'Contracted'),
  ('Barbee Chain invasive control — bush honeysuckle',  'Installed'),
  ('Beaver Dam no-till & cover crop cohort A',          'Planning'),
  ('Little Tippecanoe wetland restoration — Cell 1',    'Closed out'),
  ('Grassy Creek bank stabilization — Reach 1',         'Construction')
) as s(name, stage)
join public.stages st on st.program_id is null and st.name = s.stage
where p.name = s.name;
