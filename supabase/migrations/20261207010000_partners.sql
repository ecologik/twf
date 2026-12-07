-- Partner record type. A partner person belongs to a program: on the person
-- panel, Organization becomes a Program drop-down (like a contractor's
-- company). Picking one puts them on that program (program_people, role
-- 'partner'), so they are copied onto each project that gets the program.
-- 'partner' is also a role on projects and programs.

alter table public.people drop constraint people_record_type_check;
alter table public.people add constraint people_record_type_check
  check (record_type in ('staff', 'farmer', 'landowner', 'contractor', 'partner'));

alter table public.project_people drop constraint project_people_role_check;
alter table public.project_people add constraint project_people_role_check
  check (role in ('lead', 'farmer', 'landowner', 'contractor', 'partner', 'contact'));

alter table public.program_people drop constraint program_people_role_check;
alter table public.program_people add constraint program_people_role_check
  check (role in ('lead', 'farmer', 'landowner', 'contractor', 'partner', 'contact'));
