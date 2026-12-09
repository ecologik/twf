-- FAKE maintenance tasks and visits, so the Monitoring tab and the Overview's
-- "Maintenance due" card have something to show. Run by hand in the SQL
-- Editor after the maintenance migration and fake_stages.sql (and
-- fake_people.sql for owners). Never a migration.
--
-- Puts tasks on every project at a monitoring stage. Owners are the first
-- staff people. Dates are relative to today, so one task is overdue and one
-- due within 30 days. Run it once: it skips projects that already have tasks.

with mon as (
  select p.id, p.name, row_number() over (order by p.name) as n
  from public.projects p
  join public.stages s on s.id = p.stage_id and s.is_monitoring
  where not exists (select 1 from public.maintenance_tasks t where t.project_id = p.id)
),
staff as (
  select id, row_number() over (order by name) as n from public.people where record_type = 'staff'
),
tasks (k, title, details, every_months, due_in_days, est_cost) as (values
  (1, 'Annual site visit', 'Walk the whole site with the landowner. Photos from the four marked photo points.', 12, 21, 350),
  (2, 'Invasive species control', 'Spot-spray honeysuckle and reed canary grass resprouts along the buffer edge.', 12, -9, 1200),
  (3, 'Mowing / brush control', 'Mow the upland buffer once after July 15 (nesting season).', 36, 400, 2500),
  (4, 'Check outlet and riprap after spring high water', null, 12, 120, 200)
)
insert into public.maintenance_tasks (project_id, title, details, every_months, next_due, owner_id, est_cost)
select mon.id, tasks.title, tasks.details, tasks.every_months,
       current_date + tasks.due_in_days + (mon.n - 1)::int * 17,
       (select id from staff where staff.n = 1 + (mon.n + tasks.k) % greatest((select count(*) from staff), 1)),
       tasks.est_cost
from mon cross join tasks;

-- One past visit per annual site visit, about a year before its due date (so
-- the trigger leaves the due date where it is).
insert into public.maintenance_logs (task_id, project_id, done_on, notes, cost, author_name)
select t.id, t.project_id, t.next_due - 370,
       'Buffer well established, no erosion at the outlet. Some honeysuckle resprouts on the north edge; added to the invasive task.',
       325, 'Sample data'
from public.maintenance_tasks t
where t.title = 'Annual site visit'
  and not exists (select 1 from public.maintenance_logs l where l.task_id = t.id);
