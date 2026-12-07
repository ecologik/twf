-- Made-up programs for the fake projects and people (fake_projects.sql,
-- fake_people.sql), so /programs has something in it. None of this is real
-- TWF data; rename or delete these once TWF's real programs are entered.
--
-- Run once in the Supabase SQL Editor after the programs migration and those
-- seed files. Setting a project's program copies the program's people onto it
-- (people already there in that role are skipped). To remove them later, run
-- the delete at the bottom.

insert into public.programs (name, description) values
  ('Lakes shoreline & wetlands (sample)', 'Made-up program: shoreline stabilization and wetland restoration around the lakes.'),
  ('Ag conservation cost-share (sample)', 'Made-up program: cover crops, buffers and two-stage ditches on working farms.'),
  ('Invasive species control (sample)',   'Made-up program: invasive plant removal with lake associations.')
on conflict do nothing;

insert into public.program_people (program_id, person_id, role, note)
select pg.id, pe.id, v.role, v.note
from (values
  ('Lakes shoreline & wetlands (sample)', 'marcus.reyes@example.com', 'lead',    null),
  ('Lakes shoreline & wetlands (sample)', 'susan.crowe@example.com',  'contact', 'Lake association; wants updates on every lake project.'),
  ('Ag conservation cost-share (sample)', 'ellen.tao@example.com',    'lead',    null),
  ('Ag conservation cost-share (sample)', 'gene.harms@example.com',   'contact', 'Neighbouring farmer who mentors first-year cover crop growers.'),
  ('Invasive species control (sample)',   'dana.whitfield@example.com', 'lead',  null)
) as v (program, email, role, note)
join public.programs pg on pg.name = v.program
join public.people pe on pe.email = v.email
on conflict do nothing;

update public.projects p
set program_id = pg.id
from (values
  ('Syracuse inlet shoreline stabilization — Reach 2',    'Lakes shoreline & wetlands (sample)'),
  ('Tippecanoe Lake headwater wetland restoration',       'Lakes shoreline & wetlands (sample)'),
  ('Little Tippecanoe wetland restoration — Cell 1',      'Lakes shoreline & wetlands (sample)'),
  ('Grassy Creek two-stage ditch — CR 500N',              'Ag conservation cost-share (sample)'),
  ('Webster Lake riparian buffer — Hollis farm',          'Ag conservation cost-share (sample)'),
  ('Beaver Dam no-till & cover crop cohort A',            'Ag conservation cost-share (sample)'),
  ('Grassy Creek bank stabilization — Reach 1',           'Ag conservation cost-share (sample)'),
  ('Barbee Chain invasive control — bush honeysuckle',    'Invasive species control (sample)')
) as v (project, program)
join public.programs pg on pg.name = v.program
where p.name = v.project and p.program_id is null;

-- To remove the sample programs (their projects are left without a program;
-- the people they copied onto projects stay, marked as from no program):
-- delete from public.programs where name like '% (sample)';
