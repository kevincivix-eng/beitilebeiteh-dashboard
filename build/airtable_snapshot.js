#!/usr/bin/env node
/**
 * Capture the Airtable tables to data/airtable-source.json, once.
 *
 * Airtable was the initiative's record until ~May 2026, when it moved to the
 * WhatsApp groups. It has not gained a record since: builds from 5 June to
 * 8 July 2026 all reported the same 1,261 deliveries / 10,848 items /
 * 127.73 ton, and subtracting the WhatsApp half from today's totals gives the
 * same three numbers again.
 *
 * It is still needed - it is 39% of the deliveries, 80% of the items and 71%
 * of the tonnage, and flows.json and the beneficiary count come from nowhere
 * else, because the WhatsApp groups record only where an item came FROM and
 * never where it went. But needing the DATA is not the same as needing the
 * API, and the build used to fetch it on every run and exit(1) when the key
 * was missing. That put the hourly deploys of the live feed - which have
 * nothing to do with Airtable - behind a credential for a dataset that stops
 * changing six months ago.
 *
 * So the rows are captured here and committed, and fetch_data.js reads them
 * from disk. What is frozen is the RAW rows, not the aggregates, so every
 * derivation downstream (flows, the city breakdown, the sankey item counts,
 * categories, weights, the timeline) still runs on each build and can still
 * be changed.
 *
 * Run this only if someone starts maintaining the base again:
 *
 *     AIRTABLE_API_KEY=pat... node build/airtable_snapshot.js
 *
 * It is not part of CI, and CI holds no Airtable credential.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const API_KEY = process.env.AIRTABLE_API_KEY;
const BASE_ID = process.env.AIRTABLE_BASE_ID || 'appOPXerkRuO4YH1D';
const OUT = path.join(__dirname, '..', 'data', 'airtable-source.json');

// The only fields the build ever reads. Narrowing the request here is also what
// keeps donor names and phone numbers out of the committed snapshot: a column
// that is never asked for cannot arrive by accident when the base changes.
const TABLES = {
  events: {
    name: 'EVENT',
    fields: ['מאיפה יוצאת המסירה', 'לאן נמסרת', 'אנשים שמועבר עליהם', 'תאריך'],
  },
  items: {
    name: 'חפצים מועברים',
    fields: ['כמות', 'קטגוריה לBI', 'חפץ לBI', 'משקל חפץ כפול כמות', 'עיר מוצא',
      'תאריך העברה', 'העברות'],
  },
};

if (!API_KEY) {
  console.error('❌ AIRTABLE_API_KEY missing. This script is the only thing that needs it,');
  console.error('   and it is only run to refresh data/airtable-source.json by hand.');
  process.exit(1);
}

function fetchTable(table, fields) {
  return new Promise((resolve, reject) => {
    const records = [];
    const go = (offset) => {
      let q = 'pageSize=100';
      fields.forEach((f) => (q += `&fields%5B%5D=${encodeURIComponent(f)}`));
      if (offset) q += `&offset=${offset}`;
      const url = `https://api.airtable.com/v0/${BASE_ID}/${encodeURIComponent(table)}?${q}`;
      https
        .get(url, { headers: { Authorization: `Bearer ${API_KEY}` } }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const data = Buffer.concat(chunks).toString('utf8');
            if (res.statusCode < 200 || res.statusCode >= 300) {
              // Never echo the body: a 401 from Airtable quotes the request.
              return reject(new Error(`${table}: HTTP ${res.statusCode}`));
            }
            const j = JSON.parse(data);
            records.push(...j.records);
            if (j.offset) go(j.offset);
            else resolve(records);
          });
        })
        .on('error', reject);
    };
    go();
  });
}

// Keep only id + the requested fields. Airtable also returns createdTime and,
// depending on the base, whatever else a view exposes; none of it is read and
// none of it should be published.
const slim = (records, fields) => records.map((r) => {
  const out = { id: r.id, fields: {} };
  fields.forEach((f) => {
    if (r.fields[f] !== undefined) out.fields[f] = r.fields[f];
  });
  return out;
});

(async () => {
  const snapshot = { captured: new Date().toISOString(), baseId: BASE_ID, tables: {} };
  for (const [key, t] of Object.entries(TABLES)) {
    process.stdout.write(`⏳ ${t.name}… `);
    const rows = await fetchTable(t.name, t.fields);
    snapshot.tables[key] = { name: t.name, fields: t.fields, records: slim(rows, t.fields) };
    console.log(`${rows.length} rows`);
  }
  fs.writeFileSync(OUT, JSON.stringify(snapshot));
  const mb = (fs.statSync(OUT).size / 1e6).toFixed(2);
  console.log(`📝 data/airtable-source.json (${mb} MB)`);
  console.log('   Check it for personal data before committing it - it goes to a public repo.');
})().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});
