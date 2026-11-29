# דשבורד "מביתי לביתך" · من بيتي لبيتك

דשבורד מעקב להעברת פריטים יד-שנייה בין משפחות בנגב המזרחי, מבוסס על נתוני Airtable חיים ועל שפת המותג החדשה של הארגון.

## תצוגות
1. **דף הבית** — מפת זרימת מסירות (Leaflet) + מדדי על (KPIs)
2. **תנועות במרחב** — תרשים Sankey מוצא→יעד + פילוח תוך/בין-יישובי
3. **ניתוח חפצים** — כמות לפי קטגוריה + החפצים המובילים
4. **משתתפים בזמן** — מצטרפים חדשים מול חברים מצטבר
5. **חפצים בזמן** — פריטים שנמסרו לפי שבוע וקטגוריה
6. **ניתוח משקלים** — חיסכון בפסולת מוטמנת לפי קטגוריה ועיר מוצא

## ארכיטקטורה
- Frontend: Vanilla HTML/CSS/JS + Leaflet, Chart.js, d3-sankey (CDN). RTL, עברית.
- נתונים: `build/fetch_data.js` מאגרג ל-`data/*.json` בזמן build — מתוך סנאפשוט Airtable שמור, מ-SharePoint ומ-Meta.
- פרסום: GitHub Pages דרך GitHub Actions (`.github/workflows/deploy.yml`), רענון יומי.

## הרצה מקומית
```bash
# 1. בניית הנתונים. לא דורש Airtable — הטבלאות נקראות מ-data/airtable-source.json.
#    SharePoint ו-Meta כן נשלפים חי, ושניהם נכשלים ברכות: בלי אישורים
#    הבנייה שומרת את הסנאפשוט הקומיט במקום לפרסם חור.
node build/fetch_data.js

# 2. שרת מקומי
node .claude/serve.js   # פתח http://localhost:8766
```

> `serve.js` מפרוקסי את `/data/*.json` **מהאתר החי**, כי קבצי ה-seed ב-repo ישנים.
> כדי לראות את מה שבנית עכשיו: `LOCAL_DATA=1 node .claude/serve.js`.

## הגדרת פרסום
1. ב-GitHub: **Settings → Secrets and variables → Actions** → הוסף את אישורי
   SharePoint (`MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`,
   `SHAREPOINT_XLSX_URL`) ואת אישורי Meta (`META_PAGE_TOKEN`, `META_PAGE_ID`,
   `META_IG_USER_ID`). **אין** אישור Airtable — ראה למטה.
2. **Settings → Pages → Source: GitHub Actions**.
3. כל push ל-`main` (וכן ריצה יומית) יבנה ויפרסם אוטומטית.

## נתונים
- **Airtable — קפוא.** הבסיס `appOPXerkRuO4YH1D` היה הרישום של היוזמה עד
  **2026-05-07**, ואז היא עברה לקבוצות הוואטסאפ. אין בו רשומה חדשה מאז. השורות
  הגולמיות שמורות ב-`data/airtable-source.json` ונקראות משם, כך שה-CI אינו
  מחזיק אישור Airtable ובנייה אינה יכולה להישבר בגללו. הוא עדיין 39% מהמסירות,
  80% מהפריטים ו-71% מהטונאז', ו-`flows.json` וספירת הנהנים מגיעות **רק** ממנו:
  קבוצות הוואטסאפ רושמות מאיפה חפץ יצא ולעולם לא לאן הגיע.
- **וואטסאפ — חי.** מ-2026-06-01 ואילך, דרך `build/whatsapp/` והאספן בטלפון.
- `data/members.json` — חברות לאורך זמן, מ-SharePoint ומצירופי הקבוצות.

### שני סקריפטים ידניים שדורשים טוקן Airtable
אף אחד מהם אינו ב-CI, והפלט של שניהם קומיט ב-repo. הם נחוצים רק אם מישהו יחזור
לתחזק את הבסיס:

```bash
AIRTABLE_API_KEY=pat... node build/airtable_snapshot.js        # → data/airtable-source.json
AIRTABLE_API_KEY=pat... node build/whatsapp/fetch-catalog.js   # → build/whatsapp/catalog.json
```

> שום אישור **אינו** נשמר ב-repo — רק כ-Secret ב-GitHub וב-`config.js` מקומי (gitignored).
