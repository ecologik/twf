-- Made-up links between the fake projects (fake_projects.sql) and the fake
-- people (fake_people.sql), so the project People tabs have something in them.
-- None of this is real TWF data.
--
-- Run once in the Supabase SQL Editor after the project_people migration and
-- both of those seed files. Rows whose project or person is missing are skipped.
-- To remove them later, run the delete at the bottom.

insert into public.project_people (project_id, person_id, role, note)
select pr.id, pe.id, v.role, v.note
from (values
  ('Syracuse inlet shoreline stabilization — Reach 2', 'dana.whitfield@example.com',          'lead',       null),
  ('Syracuse inlet shoreline stabilization — Reach 2', 'pat.sheets@example.com',              'landowner',  'Owns the shoreline lots on the north side of the inlet.'),
  ('Syracuse inlet shoreline stabilization — Reach 2', 'owen@frakes-excavating.example.com',  'contractor', 'Low bid on the rock toe and regrading.'),
  ('Tippecanoe Lake headwater wetland restoration',    'marcus.reyes@example.com',            'lead',       null),
  ('Tippecanoe Lake headwater wetland restoration',    'h.brenneman@example.com',             'landowner',  'Land trust holds the easement on the old field.'),
  ('Tippecanoe Lake headwater wetland restoration',    'rachel@prairieedge.example.com',      'contractor', 'Wetland design and planting plan.'),
  ('Grassy Creek two-stage ditch — CR 500N',           'ellen.tao@example.com',               'lead',       null),
  ('Grassy Creek two-stage ditch — CR 500N',           'ray.denman@example.com',              'farmer',     'Farms both sides of the ditch along CR 500N.'),
  ('Grassy Creek two-stage ditch — CR 500N',           'jill@vaughtdrainage.example.com',     'contractor', null),
  ('Grassy Creek two-stage ditch — CR 500N',           'linda.okafor@example.com',            'landowner',  'Absentee owner; Ray rents the ground from her.'),
  ('Webster Lake riparian buffer — Hollis farm',       'dana.whitfield@example.com',          'lead',       null),
  ('Webster Lake riparian buffer — Hollis farm',       'bob.hollis@example.com',              'farmer',     'Signed up at the winter field day.'),
  ('Webster Lake riparian buffer — Hollis farm',       'bob.hollis@example.com',              'landowner',  null),
  ('Webster Lake riparian buffer — Hollis farm',       'carlos@lakelandseed.example.com',     'contractor', 'Native seed mix and drilling.'),
  ('Barbee Chain invasive control — bush honeysuckle', 'ellen.tao@example.com',               'lead',       null),
  ('Barbee Chain invasive control — bush honeysuckle', 'james.yoder@example.com',             'landowner',  'Honeysuckle along his fence line; asked for help.'),
  ('Barbee Chain invasive control — bush honeysuckle', 'susan.crowe@example.com',             'contact',    'Lake association president; wants updates.'),
  ('Beaver Dam no-till & cover crop cohort A',         'marcus.reyes@example.com',            'lead',       null),
  ('Beaver Dam no-till & cover crop cohort A',         'karen.vogel@example.com',             'farmer',     'First year of cover crops.'),
  ('Beaver Dam no-till & cover crop cohort A',         'gene.harms@example.com',              'farmer',     'Met at the coffee shop; neighbour of Karen.'),
  ('Beaver Dam no-till & cover crop cohort A',         'tom.loveless@example.com',            'farmer',     null),
  ('Little Tippecanoe wetland restoration — Cell 1',   'dana.whitfield@example.com',          'lead',       null),
  ('Little Tippecanoe wetland restoration — Cell 1',   'marla.kessler@example.com',           'landowner',  null),
  ('Little Tippecanoe wetland restoration — Cell 1',   'mike@stutzmanearth.example.com',      'contractor', 'Berm and water control structures.'),
  ('Grassy Creek bank stabilization — Reach 1',        'ellen.tao@example.com',               'lead',       null),
  ('Grassy Creek bank stabilization — Reach 1',        'dale.perkins@example.com',            'farmer',     'Cattle access point upstream of the reach.'),
  ('Grassy Creek bank stabilization — Reach 1',        'owen@frakes-excavating.example.com',  'contractor', null)
) as v(project, email, role, note)
join public.projects pr on pr.name = v.project
join public.people pe on pe.email = v.email
on conflict (project_id, person_id, role) do nothing;

-- Remove the samples (only links to the fake people):
-- delete from public.project_people where person_id in (
--   select id from public.people where email like '%example.com'
-- );
