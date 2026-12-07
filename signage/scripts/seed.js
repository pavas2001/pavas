'use strict';
// Demo data: staff, rate card, clients and jobs at every stage. Run on an empty database: npm run seed
const { get, run, tx } = require('../server/db');
const auth = require('../server/auth');

if (get('SELECT id FROM jobs LIMIT 1')) { console.log('Jobs already exist — seed skipped.'); process.exit(0); }
const pw = auth.ensureAdmin();
const demoPw = process.env.DEMO_PASSWORD || 'signage123';
const d = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);
const year = new Date().getFullYear();

tx(() => {
  const users = {};
  for (const [name, username, role] of [['Anil (Manager)', 'manager', 'manager'], ['Biju (Fitter)', 'biju', 'staff'], ['Sanjay (Designer)', 'sanjay', 'staff']]) {
    users[username] = Number(run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', name, username, auth.hashPassword(demoPw), role).lastInsertRowid);
  }
  const rates = [
    ['Star flex printing', 'Flex board', 'Star flex 13 oz', 'sqft', 22], ['Flex board with MS frame', 'Flex board', 'Star flex + MS frame', 'sqft', 65],
    ['ACP board (plain)', 'ACP board', '3 mm ACP', 'sqft', 280], ['ACP board with 3D acrylic letters', 'ACP board', 'ACP + acrylic', 'sqft', 450],
    ['Glow sign box (backlit)', 'Glow sign box', 'Backlit flex + LED modules', 'sqft', 180], ['LED channel letters', 'LED letter board', 'Acrylic + LED', 'sqft', 650],
    ['Vinyl print & paste', 'Vinyl / sticker', 'Printed vinyl', 'sqft', 45], ['One-way vision', 'One-way vision', 'OWV film', 'sqft', 60],
    ['Roll-up standee', 'Standee', '6x3 roll-up', 'piece', 1800], ['SS letters (per running ft)', 'SS letters', 'SS 304 gold', 'rft', 900],
  ];
  for (const r of rates) run('INSERT INTO rates (name, sign_type, material, rate_type, rate) VALUES (?, ?, ?, ?, ?)', ...r);

  const client = (name, phone, company, address) => Number(run('INSERT INTO clients (name, phone, company, address) VALUES (?, ?, ?, ?)', name, phone, company, address).lastInsertRowid);
  const c = [client('Rahul Menon', '9847012345', 'Menon Textiles', 'MG Road, Kochi'), client('Fathima Nazar', '9995011122', 'Bakes & Brews Café', 'Kakkanad, Kochi'),
    client('Dr. Joseph', '9447098765', 'CarePlus Clinic', 'Edappally, Kochi'), client('Suresh Kumar', '9061234567', 'SK Motors', 'Aluva'), client('Anjali Pillai', '8086123456', 'Bloom Boutique', 'Panampilly Nagar')];

  let n = 0;
  const job = (cl, title, type, site, status, enq, due, items, extra = {}) => {
    n++;
    const id = Number(run(`INSERT INTO jobs (job_no, client_id, title, job_type, site_location, status, priority, enquiry_date, due_date, completed_date, assigned_to, gst_rate, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, `SG-${year}-${String(n).padStart(4, '0')}`, cl, title, type, site, status, extra.priority || 'normal', d(enq), due === null ? null : d(due),
      status === 'completed' ? d(extra.done ?? due) : null, extra.assigned || null, 18, extra.source || 'Walk-in').lastInsertRowid);
    items.forEach((it, i) => run('INSERT INTO job_items (job_id, description, sign_type, material, width, height, unit, qty, rate_type, rate, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, ...it, i));
    run('INSERT INTO activity (job_id, user_name, text) VALUES (?, ?, ?)', id, 'system', 'Job created (demo data)');
    return id;
  };
  const pay = (job, days, amount, mode) => run('INSERT INTO payments (job_id, date, amount, mode) VALUES (?, ?, ?, ?)', job, d(days), amount, mode);
  const task = (job, kind, days, who, done = 0, notes = '') => run('INSERT INTO tasks (job_id, kind, date, time, assigned_to, done, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', job, kind, d(days), '10:00', who, done, notes);
  const exp = (job, days, cat, desc, vendor, amt) => run('INSERT INTO expenses (job_id, date, category, description, vendor, amount) VALUES (?, ?, ?, ?, ?, ?)', job, d(days), cat, desc, vendor, amt);

  let j = job(c[0], 'Shop front ACP board with 3D letters', 'ACP board', 'MG Road showroom', 'completed', -60, -40, [['Front elevation ACP with 3D acrylic letters', 'ACP board', 'ACP + acrylic', 24, 4, 'ft', 1, 'sqft', 450], ['Side glow sign', 'Glow sign box', 'Backlit flex', 6, 3, 'ft', 2, 'sqft', 180]], { assigned: users.biju });
  pay(j, -60, 30000, 'upi'); pay(j, -38, 31748, 'bank'); exp(j, -50, 'material', 'ACP sheets 6 nos', 'Aluco Traders', 14500); exp(j, -42, 'installation', 'Scaffolding + 3 fitters', '', 4200);
  j = job(c[1], 'Café menu board and glass vinyls', 'Vinyl / sticker', 'Kakkanad café', 'completed', -35, -25, [['Glass door one-way vision', 'One-way vision', 'OWV film', 7, 3, 'ft', 2, 'sqft', 60], ['Menu board backlit', 'Glow sign box', 'Duratrans', 4, 3, 'ft', 1, 'sqft', 220]], { assigned: users.biju });
  pay(j, -35, 3000, 'cash'); exp(j, -30, 'printing', 'OWV print', 'PrintHub', 1100);
  j = job(c[2], 'Clinic LED channel letter signage', 'LED letter board', 'Edappally clinic, 2nd floor', 'installation', -14, 1, [['CAREPLUS CLINIC channel letters', 'LED letter board', 'Acrylic + LED', 14, 2, 'ft', 1, 'sqft', 650], ['Pylon direction board', 'Signage pylon', 'MS + ACP', 2, 6, 'ft', 1, 'lumpsum', 18000]], { assigned: users.biju, priority: 'high', source: 'Referral' });
  pay(j, -14, 20000, 'bank'); task(j, 'installation', 1, users.biju, 0, 'Need 20 ft ladder. Contact Joseph before going.'); task(j, 'fabrication', -3, users.biju, 1); exp(j, -10, 'material', 'LED modules + SMPS', 'Bright LED Co', 6800);
  j = job(c[3], 'Showroom hoarding 40x20', 'Hoarding', 'NH 544 Aluva', 'production', -9, 4, [['Hoarding flex print', 'Hoarding', 'Star flex', 40, 20, 'ft', 1, 'sqft', 22], ['Fixing charges', 'Hoarding', '', 0, 0, 'ft', 1, 'lumpsum', 6000]], { assigned: users.biju });
  pay(j, -9, 10000, 'cash'); task(j, 'printing', 0, users.sanjay); task(j, 'installation', 4, users.biju);
  j = job(c[4], 'Boutique name board + window graphics', 'Acrylic letters', 'Panampilly Nagar', 'design', -5, 6, [['BLOOM letters 3D acrylic', 'Acrylic letters', '5 mm acrylic', 8, 2, 'ft', 1, 'sqft', 420], ['Window frosted vinyl', 'Vinyl / sticker', 'Frosted vinyl', 6, 5, 'ft', 2, 'sqft', 45]], { assigned: users.sanjay, source: 'Instagram' });
  pay(j, -4, 5000, 'upi'); task(j, 'design', 0, users.sanjay, 0, 'Send 2 options on WhatsApp');
  j = job(c[0], 'Godown name board', 'Flex board', 'Menon Textiles godown', 'quoted', -3, 10, [['Flex board with frame', 'Flex board', 'Star flex + MS frame', 12, 4, 'ft', 1, 'sqft', 65]], {});
  j = job(c[1], 'Second outlet full branding', 'Glow sign box', 'Vyttila', 'site_visit', -1, 20, [], { source: 'Repeat client' });
  task(j, 'site_visit', 0, users.manager, 0, 'Take measurements of front and both sides');
  j = job(c[3], 'Service centre standees', 'Standee', 'Aluva', 'enquiry', 0, null, [['Roll-up standee', 'Standee', '6x3 roll-up', 0, 0, 'ft', 4, 'piece', 1800]], { source: 'Phone' });
  j = job(c[2], 'OPD room door stickers', 'Vinyl / sticker', 'CarePlus Clinic', 'approved', -2, -1, [['Door number stickers', 'Vinyl / sticker', 'Printed vinyl', 1, 1, 'ft', 12, 'sqft', 45]], { assigned: users.sanjay });
  exp(null, -20, 'rent', 'Workshop rent', 'Owner', 15000); exp(null, -5, 'transport', 'Pickup van fuel', 'IOC', 2500);
});
console.log(`Demo data added. Logins: manager / biju / sanjay with password "${demoPw}".`);
if (pw) console.log(`Admin login: admin / ${pw}`);
