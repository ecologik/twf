-- Made-up people for trying out the People page: 20 records of mixed types.
-- Names, addresses, phones and emails are invented (555 numbers, example.com).
-- None of this is real TWF data. No W-9s are attached; pick real ones from
-- Drive on the page.
--
-- Run once in the Supabase SQL Editor after the people migration.
-- To remove them later, run the delete at the bottom.

insert into public.people (record_type, name, title, organization, email, phone, street, city, state, zip) values
  ('staff',      'Dana Whitfield',  'Watershed Coordinator',     'The Watershed Foundation',   'dana.whitfield@example.com',  '574-555-0110', '11586 N SR 13',       'Syracuse',       'IN', '46567'),
  ('staff',      'Marcus Reyes',    'Project Manager',           'The Watershed Foundation',   'marcus.reyes@example.com',    '574-555-0111', '11586 N SR 13',       'Syracuse',       'IN', '46567'),
  ('staff',      'Ellen Tao',       'Conservation Technician',   'The Watershed Foundation',   'ellen.tao@example.com',       '574-555-0112', '11586 N SR 13',       'Syracuse',       'IN', '46567'),
  ('farmer',     'Bob Hollis',      'Producer',                  null,                         'bob.hollis@example.com',      '574-555-0120', '7420 E CR 900N',      'Milford',        'IN', '46542'),
  ('farmer',     'Karen Vogel',     'Producer',                  null,                         'karen.vogel@example.com',     '574-555-0121', '3318 W CR 1300N',     'North Webster',  'IN', '46555'),
  ('farmer',     'Dale Perkins',    'Producer',                  null,                         'dale.perkins@example.com',    '574-555-0122', '10240 N Old US 15',   'Leesburg',       'IN', '46538'),
  ('farmer',     'Ray Denman',      'Producer',                  'Denman Family Farms',        'ray.denman@example.com',      '574-555-0123', '6655 E CR 750N',      'Cromwell',       'IN', '46732'),
  ('farmer',     'Marla Kessler',   'Producer',                  null,                         'marla.kessler@example.com',   '574-555-0124', '1180 S CR 400E',      'Warsaw',         'IN', '46582'),
  ('farmer',     'Tom Loveless',    'Producer',                  'Loveless Grain LLC',         'tom.loveless@example.com',    '574-555-0125', '8899 N CR 600E',      'Pierceton',      'IN', '46562'),
  ('farmer',     'Gene Harms',      'Producer',                  null,                         'gene.harms@example.com',      '260-555-0126', '4102 W CR 1100N',     'Larwill',        'IN', '46764'),
  ('landowner',  'Patricia Sheets', 'Landowner',                 null,                         'pat.sheets@example.com',      '574-555-0130', '2205 E Wawasee Dr',   'Syracuse',       'IN', '46567'),
  ('landowner',  'Howard Brenneman','Landowner',                 'Brenneman Land Trust',       'h.brenneman@example.com',     '574-555-0131', '512 Lake St',         'Leesburg',       'IN', '46538'),
  ('landowner',  'Linda Okafor',    'Landowner (absentee)',      null,                         'linda.okafor@example.com',    '317-555-0132', '4410 N Meridian St',  'Indianapolis',   'IN', '46208'),
  ('landowner',  'James Yoder',     'Landowner',                 null,                         'james.yoder@example.com',     '574-555-0133', '9031 N CR 300W',      'Milford',        'IN', '46542'),
  ('landowner',  'Susan Crowe',     'Landowner',                 'Vandalia Farms LLC',         'susan.crowe@example.com',     '574-555-0134', '3700 E CR 500N',      'Pierceton',      'IN', '46562'),
  ('contractor', 'Owen Frakes',     'Excavation Foreman',        'Frakes Excavating',          'owen@frakes-excavating.example.com', '574-555-0140', '1450 W Old Road 30', 'Warsaw',     'IN', '46580'),
  ('contractor', 'Jill Vaught',     'Owner',                     'Vaught Drainage & Tile',     'jill@vaughtdrainage.example.com',    '574-555-0141', '220 S Main St',      'Cromwell',   'IN', '46732'),
  ('contractor', 'Carlos Ibarra',   'Field Supervisor',          'Lakeland Native Seeding',    'carlos@lakelandseed.example.com',    '260-555-0142', '78 Industrial Pkwy', 'Columbia City', 'IN', '46725'),
  ('contractor', 'Mike Stutzman',   'Estimator',                 'Stutzman Earthworks',        'mike@stutzmanearth.example.com',     '574-555-0143', '6120 N SR 15',       'Leesburg',   'IN', '46538'),
  ('contractor', 'Rachel Lindqvist','Wetland Ecologist',         'Prairie Edge Ecological',    'rachel@prairieedge.example.com',     '574-555-0144', '310 E Market St',    'Warsaw',     'IN', '46580');

-- Remove the samples:
-- delete from public.people where email in (
--   'dana.whitfield@example.com', 'marcus.reyes@example.com', 'ellen.tao@example.com',
--   'bob.hollis@example.com', 'karen.vogel@example.com', 'dale.perkins@example.com',
--   'ray.denman@example.com', 'marla.kessler@example.com', 'tom.loveless@example.com',
--   'gene.harms@example.com', 'pat.sheets@example.com', 'h.brenneman@example.com',
--   'linda.okafor@example.com', 'james.yoder@example.com', 'susan.crowe@example.com',
--   'owen@frakes-excavating.example.com', 'jill@vaughtdrainage.example.com',
--   'carlos@lakelandseed.example.com', 'mike@stutzmanearth.example.com',
--   'rachel@prairieedge.example.com'
-- );
