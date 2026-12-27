/* Towns people can search for: [Hebrew, region, Arabic, ...other spellings].
   A driver listed under a whole region ("דרום") is matched to every town in it. */
const REGIONS = {
  south: { he: 'דרום', ar: 'الجنوب' },
  center: { he: 'מרכז', ar: 'المركز' },
  north: { he: 'צפון', ar: 'الشمال' },
  hebron: { he: 'חברון', ar: 'الخليل' },
};

const TOWNS = [
  // הנגב — יישובים ומועצות בדואיים
  ['רהט', 'south', 'رهط'],
  ['ערערה בנגב', 'south', 'عرعرة النقب', 'ערוער', 'عرعرة'],
  ['תל שבע', 'south', 'تل السبع', 'תל א-סבע'],
  ['כסיפה', 'south', 'كسيفة', 'כסייפה'],
  ['חורה', 'south', 'حورة'],
  ['לקיה', 'south', 'اللقية', 'לקייה', 'لقية'],
  ['שגב שלום', 'south', 'شقيب السلام', 'שקיב א-סלאם', 'סגב שלום'],
  ['אל קסום', 'south', 'القيصوم', 'אלקסום', 'אל קאסום', 'القسوم'],
  ['נווה מדבר', 'south', 'واحة الصحراء', 'נוה מדבר'],
  ['אבו קרינאת', 'south', 'أبو قرينات'],
  ['אבו תלול', 'south', 'أبو تلول'],
  ['אום בטין', 'south', 'أم بطين'],
  ['א-סייד', 'south', 'السيد', 'אל סייד'],
  ['ביר הדאג׳', 'south', 'بير هداج'],
  ['דריג׳את', 'south', 'دريجات'],
  ['כוחלה', 'south', 'كحلة'],
  ['מולדה', 'south', 'مولادة', 'אל אטרש', 'الأطرش'],
  ['מכחול', 'south', 'مكحول', 'מרעית'],
  ['קסר א-סר', 'south', 'قصر السر'],
  ['תראבין', 'south', 'ترابين', 'תראבין א-צאנע'],
  ['אל פורעה', 'south', 'الفرعة'],
  ['ואדי אל-נעם', 'south', 'وادي النعم'],
  ['אום אל-חיראן', 'south', 'أم الحيران'],
  // הדרום
  ['באר שבע', 'south', 'بئر السبع', 'ב״ש', 'بير السبع'],
  ['אופקים', 'south', 'أوفاكيم'],
  ['אילת', 'south', 'إيلات'],
  ['אשדוד', 'south', 'أشدود', 'اسدود'],
  ['אשקלון', 'south', 'أشكلون', 'عسقلان'],
  ['דימונה', 'south', 'ديمونا'],
  ['ירוחם', 'south', 'يروحام'],
  ['ערד', 'south', 'عراد'],
  ['מצפה רמון', 'south', 'متسبي رامون'],
  ['נתיבות', 'south', 'نتيفوت'],
  ['שדרות', 'south', 'سديروت'],
  ['קריית גת', 'south', 'كريات جات'],
  ['קריית מלאכי', 'south', 'كريات ملاخي'],
  ['להבים', 'south', 'لهافيم'],
  ['מיתר', 'south', 'ميتار'],
  ['עומר', 'south', 'عومر'],
  // המרכז
  ['רמלה', 'center', 'الرملة', 'رملة'],
  ['לוד', 'center', 'اللد'],
  ['ירושלים', 'center', 'القدس'],
  ['תל אביב-יפו', 'center', 'تل أبيب يافا', 'יפו', 'يافا'],
  ['בית שמש', 'center', 'بيت شيمش'],
  ['אבו גוש', 'center', 'أبو غوش'],
  ['מודיעין', 'center', 'موديعين'],
  ['ראשון לציון', 'center', 'ريشون لتسيون', 'ראשל״צ'],
  ['רחובות', 'center', 'رحوفوت'],
  ['נס ציונה', 'center', 'نس تسيونا'],
  ['יבנה', 'center', 'يفنه'],
  ['גדרה', 'center', 'جديرا'],
  ['באר יעקב', 'center', 'بئير يعقوب'],
  ['חולון', 'center', 'حولون'],
  ['בת ים', 'center', 'بات يام'],
  ['אזור', 'center', 'آزور'],
  ['רמת גן', 'center', 'رمات جان'],
  ['גבעתיים', 'center', 'جفعتايم'],
  ['בני ברק', 'center', 'بني براك'],
  ['פתח תקווה', 'center', 'بيتح تكفا', 'פתח תקוה'],
  ['ראש העין', 'center', 'راس العين'],
  ['כפר קאסם', 'center', 'كفر قاسم'],
  ['הוד השרון', 'center', 'هود هشارون'],
  ['כפר סבא', 'center', 'كفار سابا'],
  ['רעננה', 'center', 'رعنانا'],
  ['הרצליה', 'center', 'هرتسليا'],
  ['רמת השרון', 'center', 'رمات هشارون'],
  ['ג׳לג׳וליה', 'center', 'جلجولية'],
  ['כפר ברא', 'center', 'كفر برا'],
  ['טירה', 'center', 'الطيرة'],
  ['טייבה', 'center', 'الطيبة'],
  ['קלנסווה', 'center', 'قلنسوة'],
  ['נתניה', 'center', 'نتانيا'],
  // הצפון
  ['חיפה', 'north', 'حيفا'],
  ['חדרה', 'north', 'الخضيرة'],
  ['אור עקיבא', 'north', 'أور عكيفا'],
  ['זכרון יעקב', 'north', 'زخرون يعقوب'],
  ['ג׳סר א-זרקא', 'north', 'جسر الزرقاء'],
  ['פוריידיס', 'north', 'الفريديس'],
  ['טירת כרמל', 'north', 'طيرة الكرمل'],
  ['נשר', 'north', 'نيشر'],
  ['קריות', 'north', 'كريوت', 'קריית אתא', 'קריית ביאליק', 'קריית מוצקין', 'קריית ים'],
  ['דאלית אל-כרמל', 'north', 'دالية الكرمل'],
  ['עוספיא', 'north', 'عسفيا'],
  ['ערערה (ואדי עארה)', 'north', 'عرعرة (وادي عارة)', 'עארה', 'عارة'],
  ['אום אל-פחם', 'north', 'أم الفحم'],
  ['באקה אל-גרביה', 'north', 'باقة الغربية'],
  ['ג׳ת', 'north', 'جت'],
  ['כפר קרע', 'north', 'كفر قرع'],
  ['עפולה', 'north', 'العفولة'],
  ['נצרת', 'north', 'الناصرة'],
  ['נוף הגליל', 'north', 'نوف هجليل', 'נצרת עילית'],
  ['יפיע', 'north', 'يافة الناصرة', 'יפיא'],
  ['ריינה', 'north', 'الرينة'],
  ['כפר כנא', 'north', 'كفر كنا'],
  ['יקנעם', 'north', 'يوكنعام'],
  ['מגדל העמק', 'north', 'مجدال هعيمق'],
  ['בית שאן', 'north', 'بيسان'],
  ['טבריה', 'north', 'طبريا'],
  ['צפת', 'north', 'صفد'],
  ['קריית שמונה', 'north', 'كريات شمونة'],
  ['כרמיאל', 'north', 'كرميئيل'],
  ['עכו', 'north', 'عكا'],
  ['נהריה', 'north', 'نهاريا'],
  ['מעלות-תרשיחא', 'north', 'معالوت ترشيحا', 'תרשיחא', 'ترشيحا'],
  ['שפרעם', 'north', 'شفاعمرو'],
  ['טמרה', 'north', 'طمرة'],
  ['סחנין', 'north', 'سخنين', 'סכנין'],
  ['עראבה', 'north', 'عرابة'],
  ['דיר חנא', 'north', 'دير حنا'],
  ['מג׳ד אל-כרום', 'north', 'مجد الكروم'],
  ['ראמה', 'north', 'الرامة'],
  ['מע׳אר', 'north', 'المغار'],
  // חברון
  ['חברון', 'hebron', 'الخليل'],
].map(([he, region, ar, ...alt]) => ({ he, region, ar, alt }));

/* One spelling for comparing: quotes, dashes, vowels and spaces are dropped,
   and letters Arabic and Hebrew typists interchange are folded together. */
function normTown(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u0591-\u05C7\u064B-\u065F\u0640]/g, '')
    .replace(/[\s\-־–'"`׳״’()./]/g, '')
    .replace(/קרית/g, 'קריית')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
}

const townKeys = (t) => [t.he, t.ar, ...t.alt].map(normTown);
const findTown = (s) => { const q = normTown(s); return q ? TOWNS.find((t) => townKeys(t).includes(q)) || null : null; };

/* Best matches first: whole name, then names starting with the text, then containing it. */
function suggestTowns(s, limit = 7) {
  const q = normTown(s);
  if (!q) return [];
  const rank = (t) => Math.min(...townKeys(t).map((k) => k === q ? 0 : k.startsWith(q) ? 1 : k.includes(q) ? 2 : 9));
  return TOWNS.map((t, i) => ({ t, i, r: rank(t) })).filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.i - b.i).slice(0, limit).map((x) => x.t);
}

/* Drivers for a town: those living there, then those naming it, then those covering its region.
   An area is stored as a region id or as a town's Hebrew name. */
function driversFor(drivers, town) {
  const rank = (d) => d.home === town.he ? 0 : d.areas.includes(town.he) ? 1 : d.areas.includes(town.region) ? 2 : 9;
  return drivers.map((d, i) => ({ d, i, r: rank(d) })).filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.d);
}

if (typeof module !== 'undefined') module.exports = { REGIONS, TOWNS, normTown, findTown, suggestTowns, driversFor };
