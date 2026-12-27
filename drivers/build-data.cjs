/* Excel -> seed/drivers.json, the list the site was first filled with. The live
   list is edited on the management page since then, so uploading this again
   would undo those edits. Only rows marked "כן" under "אישור פרסום באתר"
   are written; nothing about the others leaves the spreadsheet.
   The output holds phone numbers and is gitignored: the repo is public. */
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const XLSX = require('xlsx');

// towns.js is a plain browser script inside an ES-module package, so load it by hand
const mod = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'public/towns.js'), 'utf8'), { module: mod });
const { REGIONS, findTown } = mod.exports;

const dir = path.join(__dirname, '..', 'מאגר נהגות');
const file = process.argv[2] || path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.xlsx') && !f.startsWith('~$')));
const wb = XLSX.read(fs.readFileSync(file));
const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

const h = rows.findIndex((r) => r.some((c) => clean(c) === 'שם מלא'));
if (h < 0) throw new Error('לא נמצאה שורת כותרות עם "שם מלא"');
const col = (name) => { const i = rows[h].findIndex((c) => clean(c) === name); if (i < 0) throw new Error('חסרה עמודה: ' + name); return i; };
const C = { name: col('שם מלא'), phone: col('מספר טלפון'), home: col('יישוב מגורים'), areas: col('אזורי פעילות'), vehicle: col('סוג הרכב'), ok: col('אישור פרסום באתר') };
// Arabic spelling of the names, kept beside the Excel: { "Hebrew name": "Arabic name" }
const arFile = path.join(dir, 'שמות בערבית.json');
const AR = fs.existsSync(arFile) ? JSON.parse(fs.readFileSync(arFile, 'utf8')) : {};
const VEHICLE = { 'פרטי': 'private', 'מסחרי': 'commercial' };
// what the click counts are filed under: stays the same when rows move or names are fixed
const idOf = (phone) => crypto.createHash('sha256').update(phone).digest('hex').slice(0, 8);
const errors = [], byPhone = new Map();
let filled = 0, approved = 0;

rows.slice(h + 1).forEach((r, i) => {
  const line = h + 2 + i, name = clean(r[C.name]);
  if (!name) return;
  filled++;
  if (clean(r[C.ok]) !== 'כן') return;
  approved++;
  let phone = clean(r[C.phone]).replace(/\D/g, '').replace(/^972/, '0');
  if (/^5\d{8}$/.test(phone)) phone = '0' + phone; // Excel drops the leading 0 from numbers
  if (!/^05\d{8}$/.test(phone)) errors.push(`שורה ${line}: מספר טלפון לא תקין`);
  const home = findTown(r[C.home]);
  if (!home) errors.push(`שורה ${line}: יישוב לא מוכר "${clean(r[C.home])}"`);
  const areas = clean(r[C.areas]).split(/[,،/]/).map(clean).filter(Boolean).map((a) => {
    const region = Object.keys(REGIONS).find((k) => REGIONS[k].he === a);
    const town = findTown(a);
    if (!region && !town) errors.push(`שורה ${line}: אזור לא מוכר "${a}"`);
    return region || town?.he;
  });
  if (!areas.length) errors.push(`שורה ${line}: חסר אזור פעילות`);
  const vehicle = VEHICLE[clean(r[C.vehicle])];
  if (!vehicle) errors.push(`שורה ${line}: סוג רכב לא מוכר "${clean(r[C.vehicle])}"`);

  const same = byPhone.get(phone);
  if (same) { // one phone, one card
    same.areas = [...new Set([...same.areas, ...areas])];
    console.log(`שורה ${line}: אותו טלפון כמו "${same.name}" — "${name}" אוחדה לכרטיס אחד`);
  } else byPhone.set(phone, { id: idOf(phone), name, nameAr: AR[name], phone, home: home?.he, areas, vehicle });
});

if (errors.length) { console.error('לא נכתב קובץ:\n' + errors.join('\n')); process.exit(1); }
const drivers = [...byPhone.values()];
for (const d of drivers) if (!d.nameAr) console.log(`חסר שם בערבית: "${d.name}" (יוצג בעברית)`);
fs.mkdirSync(path.join(__dirname, 'seed'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'seed/drivers.json'), JSON.stringify(drivers, null, 1));
console.log(`${filled} שורות, ${approved} מאושרות, ${drivers.length} כרטיסים ב-seed/drivers.json, ${filled - approved} ממתינות (לא פורסמו)`);
