#!/usr/bin/env node
/**
 * Build-time data fetch for "מביתי לביתך" dashboard.
 * Aggregates EVENT + חפצים מועברים and writes data/*.json.
 *
 * The two Airtable tables are read from data/airtable-source.json, not from
 * Airtable. The base stopped receiving records on 2026-05-07, when the
 * initiative moved to the WhatsApp groups, so the build no longer holds a
 * credential for it. Refresh the snapshot by hand with
 * build/airtable_snapshot.js if that ever changes.
 *
 * Still fetched live, because these do still change: SharePoint (membership)
 * and the Meta Graph API (social). Both fail soft — the build keeps the
 * committed snapshot rather than publishing a gap.
 */
const fs = require('fs');
const { mergeWhatsApp } = require('./merge_whatsapp');
const { mergeMembers } = require('./merge_members');
const { mergeSocialHistory } = require('./social_history');

// Meta labels a period=day insight value with the END of the day it measures:
// end_time 2026-09-10T07:00:00+0000 is the value for Sep 9. Using end_time's
// date as-is dated every point a day late and produced a row for tomorrow.
// Label points by the day they measure, so reconstructed history lines up with
// the observed daily snapshots.
function dayMeasured(endTime) {
  if (!endTime) return '';
  const iso = String(endTime).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'); // +0000 -> +00:00
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return String(endTime).slice(0, 10);
  return new Date(t - 864e5).toISOString().slice(0, 10);
}
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const AIRTABLE_SNAPSHOT = path.join(DATA_DIR, 'airtable-source.json');

// Microsoft Graph (SharePoint Excel — membership tracking)
const MS_TENANT = process.env.MS_TENANT_ID;
const MS_CLIENT = process.env.MS_CLIENT_ID;
const MS_SECRET = process.env.MS_CLIENT_SECRET;
const XLSX_SHARE_URL = process.env.SHAREPOINT_XLSX_URL;

// Meta Graph API (Facebook Page + Instagram — social analytics)
const META_TOKEN = process.env.META_PAGE_TOKEN;
const META_PAGE = process.env.META_PAGE_ID;
const META_IG = process.env.META_IG_USER_ID;
const GRAPH = 'https://graph.facebook.com/v21.0';

/**
 * The frozen Airtable tables, in the shape fetchTable() used to return, so the
 * aggregation below is unchanged: the RAW rows are what is committed, not the
 * totals, and every derivation downstream still runs on each build.
 *
 * A missing snapshot is fatal. It is 39% of the deliveries, 80% of the items
 * and 71% of the tonnage, and flows.json and the beneficiary count have no
 * other source — the WhatsApp groups record only where an item came FROM.
 * Publishing without it would silently show a third of the initiative's work.
 */
function airtableTable(key) {
  let snap;
  try {
    snap = JSON.parse(fs.readFileSync(AIRTABLE_SNAPSHOT, 'utf8'));
  } catch (e) {
    console.error(`❌ data/airtable-source.json is missing or unreadable: ${e.message}`);
    console.error('   Rebuild it with: AIRTABLE_API_KEY=pat... node build/airtable_snapshot.js');
    process.exit(1);
  }
  const t = snap.tables && snap.tables[key];
  if (!t || !Array.isArray(t.records)) {
    console.error(`❌ data/airtable-source.json has no '${key}' table.`);
    process.exit(1);
  }
  return t.records;
}

const f = (r, k) => r.fields[k];
const firstVal = (v) => (Array.isArray(v) ? v[0] : v);

/**
 * Fetch membership tracking from the org's SharePoint Excel via Microsoft Graph
 * (app-only / client-credentials). Returns { members, latest, series } or null
 * if Graph isn't configured / reachable (build then keeps the committed snapshot).
 */
async function fetchMembers() {
  if (!MS_TENANT || !MS_CLIENT || !MS_SECRET || !XLSX_SHARE_URL) {
    console.warn('⚠️ Graph not configured — skipping live members refresh.');
    return null;
  }
  try {
    // 1. token (client credentials)
    const tokRes = await fetch(`https://login.microsoftonline.com/${MS_TENANT}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: MS_CLIENT, client_secret: MS_SECRET,
        scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials',
      }),
    });
    const tok = (await tokRes.json()).access_token;
    if (!tok) throw new Error('no Graph token');

    // 2. resolve share link → download xlsx
    const shareId = 'u!' + Buffer.from(XLSX_SHARE_URL).toString('base64')
      .replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
    const dl = await fetch(`https://graph.microsoft.com/v1.0/shares/${shareId}/driveItem/content`, {
      headers: { Authorization: `Bearer ${tok}` },
    });
    if (!dl.ok) throw new Error(`download ${dl.status}`);
    const buf = Buffer.from(await dl.arrayBuffer());

    // 3. parse "דף מסכם" sheet
    const XLSX = require('xlsx');
    const wb = XLSX.read(buf, { type: 'buffer', cellDates: true });
    const ws = wb.Sheets['דף מסכם'];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });
    // cols: 0 שבוע | 1 יום | 2 מצטרפים | 3 עוזבים | 4 בקבוצה | 5 מצטבר
    const series = [];
    rows.slice(1).forEach((r) => {
      const d = r[1];
      if (!(d instanceof Date) || isNaN(d)) return;
      series.push({
        date: d.toISOString().slice(0, 10),
        joined: r[2] ?? null, left: r[3] ?? null,
        inGroup: r[4] ?? null, cumulative: r[5] ?? null,
      });
    });
    const withCum = series.filter((s) => s.cumulative != null);
    const latest = withCum[withCum.length - 1] || null;
    console.log(`✅ Members from SharePoint: ${series.length} rows, latest cumulative=${latest?.cumulative}`);
    return { members: latest?.cumulative ?? null, latest, series };
  } catch (e) {
    console.warn('⚠️ Members fetch failed (keeping snapshot):', e.message);
    return null;
  }
}

/**
 * Fetch Facebook Page + Instagram analytics via the Meta Graph API (app-only
 * Page/System-User token). Returns { facebook, instagram } or null if not
 * configured. Also merges a daily snapshot into data/social-history.json so we
 * build our own long-term history beyond Meta's ~93-day insights window.
 */
// The published social-history.json is the only place our long-running series
// persist (CI never commits data back). Loaded once, with retries; null if it
// could not be reached. Shared by fetchSocial (to skip days already stored)
// and the write step (to extend it).
const LIVE_HIST = 'https://kevincivix-eng.github.io/beitilebeiteh-dashboard/data/social-history.json';
let publishedHistoryPromise = null;
function loadPublishedHistory() {
  if (!publishedHistoryPromise) {
    publishedHistoryPromise = (async () => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const live = await fetch(LIVE_HIST, { cache: 'no-store' });
          if (live.ok) return await live.json();
          console.warn(`   social-history: live fetch HTTP ${live.status} (attempt ${attempt})`);
        } catch (e) { console.warn(`   social-history: live fetch failed (attempt ${attempt}): ${e.message}`); }
        if (attempt < 3) await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
      return null;
    })();
  }
  return publishedHistoryPromise;
}

async function fetchSocial() {
  if (!META_TOKEN) {
    console.warn('⚠️ Meta not configured — keeping social snapshot.');
    return null;
  }
  // A Page access token resolves to its own page via `me`, so we don't need the
  // page id (avoids ID-mismatch errors). META_PAGE stays optional/for reference.
  const FB = 'me';
  const g = async (path, params = {}) => {
    const q = new URLSearchParams({ access_token: META_TOKEN, ...params });
    const res = await fetch(`${GRAPH}/${path}?${q}`);
    const j = await res.json();
    if (j.error) throw new Error(`${path}: ${j.error.message}`);
    return j;
  };
  const sum = (arr, k) => (arr || []).reduce((s, x) => s + (x[k] || 0), 0);
  const insightVal = (data, name) => {
    const m = (data || []).find((d) => d.name === name);
    const v = m && m.values && m.values[m.values.length - 1];
    return v ? v.value : 0;
  };
  const insight28 = (data, name) => {
    const m = (data || []).find((d) => d.name === name);
    return m ? sum(m.values, 'value') : 0;
  };

  try {
    console.log(`ℹ️ Meta cfg: pageId=${META_PAGE}, tokenLen=${(META_TOKEN || '').length}, igId=${META_IG || '(none)'}`);
    // ---- Facebook page ----
    let facebook = null;
    // followers: try followers_count, fall back to fan_count only if it errors
    let pgRaw = await g(`${FB}`, { fields: 'id,followers_count,fan_count,name' }).catch((e) => ({ error: { message: e.message } }));
    if (pgRaw.error) console.warn('⚠️ FB page info error:', pgRaw.error.message);
    let pg = pgRaw.error ? await g(`${FB}`, { fields: 'id,fan_count,name' }).catch(() => ({})) : pgRaw;
    // resolve the concrete page id from the token — /{page-id}/posts behaves
    // differently (and more permissively) than /me/posts.
    const pageId = pg.id || META_PAGE || FB;
    console.log(`ℹ️ FB page resolved: name=${pg.name || '(none)'} id=${pageId} followers=${pg.followers_count ?? pg.fan_count ?? 'n/a'}`);
    // page-level insights (needs read_insights). page_impressions/reach are
    // deprecated in v21; page_post_engagements + page_views_total still work.
    const pIns = await g(`${pageId}/insights`, {
      metric: 'page_post_engagements', period: 'days_28',
    }).catch(() => ({ data: [] }));
    const pViews = await g(`${pageId}/insights`, {
      metric: 'page_views_total', period: 'days_28', // profile visits over 28 days
    }).catch(() => ({ data: [] }));
    // daily follower growth + engagement over the last 90 days, so trend charts
    // have real history immediately (demographics/reach are deprecated in v21).
    const since = Math.floor((Date.now() - 90 * 864e5) / 1000);
    const until = Math.floor(Date.now() / 1000);
    const seriesOf = (res) => (((res.data || [])[0] || {}).values || [])
      .map((v) => ({ date: dayMeasured(v.end_time), value: v.value || 0 }))
      .filter((x) => x.date);
    const pViewers = await g(`${pageId}/insights`, {
      metric: 'page_total_media_view_unique,page_media_view', period: 'days_28',
    }).catch((e) => { console.warn('   ⚠️ FB page viewers:', e.message); return { data: [] }; });
    const pFollows = await g(`${pageId}/insights`, {
      metric: 'page_daily_follows_unique', period: 'day', since, until,
    }).catch(() => ({ data: [] }));
    const pEngDaily = await g(`${pageId}/insights`, {
      metric: 'page_post_engagements', period: 'day', since, until,
    }).catch(() => ({ data: [] }));
    const followsDaily = seriesOf(pFollows);
    const followsSeries = followsDaily.map((x) => ({ date: x.date, follows: x.value }));
    const engagementTrend = seriesOf(pEngDaily).map((x) => ({ date: x.date, engagement: x.value }));
    // Three tiers, degrading gracefully:
    //  ins   = reactions/comments + per-post insights (clicks + video metrics)
    //  rich  = reactions/comments only
    //  basic = text/image/date/shares only
    // (post reach/impressions are deprecated in v21, so not requested.)
    const RICH = 'created_time,message,permalink_url,full_picture,status_type,shares,reactions.summary(true),comments.summary(true)';
    const INS = RICH + ',insights.metric(post_clicks,post_video_views,post_video_avg_time_watched,post_video_view_time,post_reactions_by_type_total)';
    // Facebook retired post reach (post_impressions_unique -> #100 in v21). Its
    // replacement is the "views" family: post_total_media_view_unique = unique
    // viewers (closest to reach), post_media_view = total views. Probed against
    // the live page 2026-09-10. Tried as an extra tier so that if Meta ever
    // rejects them, posts fall back to the existing fields rather than losing
    // clicks/video data.
    const INS_V = INS.replace('post_reactions_by_type_total)',
      'post_reactions_by_type_total,post_total_media_view_unique,post_media_view)');
    let tier = 'insv';
    let fbPostsRaw = await g(`${pageId}/posts`, { fields: INS_V, limit: '15' }).catch((e) => ({ error: { message: e.message } }));
    if (!fbPostsRaw || fbPostsRaw.error) {
      if (fbPostsRaw && fbPostsRaw.error) console.warn('⚠️ FB post viewers unavailable:', fbPostsRaw.error.message);
      tier = 'ins';
      fbPostsRaw = await g(`${pageId}/posts`, { fields: INS, limit: '15' }).catch((e) => ({ error: { message: e.message } }));
    }
    if (!fbPostsRaw || fbPostsRaw.error) {
      if (fbPostsRaw && fbPostsRaw.error) console.warn('⚠️ FB posts+insights unavailable:', fbPostsRaw.error.message);
      tier = 'rich';
      fbPostsRaw = await g(`${pageId}/posts`, { fields: RICH, limit: '15' }).catch((e) => ({ error: { message: e.message } }));
    }
    if (!fbPostsRaw || fbPostsRaw.error) {
      if (fbPostsRaw && fbPostsRaw.error) console.warn('⚠️ FB rich posts unavailable:', fbPostsRaw.error.message);
      tier = 'basic';
      fbPostsRaw = await g(`${pageId}/posts`, {
        fields: 'created_time,message,permalink_url,full_picture,shares', limit: '15',
      }).catch((e) => { console.warn('⚠️ FB posts error:', e.message); return { data: [] }; });
    }
    const rich = tier !== 'basic';
    const hasIns = tier === 'ins' || tier === 'insv';
    const fbPosts = (fbPostsRaw.data || []).map((p) => {
      const likes = rich && p.reactions && p.reactions.summary ? p.reactions.summary.total_count : null;
      const comments = rich && p.comments && p.comments.summary ? p.comments.summary.total_count : null;
      const shares = p.shares ? p.shares.count : 0;
      const ins = (p.insights && p.insights.data) || [];
      const clicks = hasIns ? insightVal(ins, 'post_clicks') : null;
      const vv = hasIns ? insightVal(ins, 'post_video_views') : 0;
      const avgMs = hasIns ? insightVal(ins, 'post_video_avg_time_watched') : 0;
      const viewMs = hasIns ? insightVal(ins, 'post_video_view_time') : 0;
      const reactObj = hasIns ? insightVal(ins, 'post_reactions_by_type_total') : null;
      return {
        id: p.id, date: (p.created_time || '').slice(0, 10), ts: p.created_time || null,
        text: p.message || '', link: p.permalink_url, image: p.full_picture || null,
        type: p.status_type || null,
        // 'reach' here = unique viewers — Facebook's replacement for post reach
        reach: tier === 'insv' ? (insightVal(ins, 'post_total_media_view_unique') || null) : null,
        views: tier === 'insv' ? (insightVal(ins, 'post_media_view') || null) : null,
        likes, comments, shares, clicks,
        reactions: reactObj && typeof reactObj === 'object' ? reactObj : null,
        videoViews: vv > 0 ? vv : null,
        avgWatchSec: avgMs > 0 ? Math.round(avgMs / 100) / 10 : null,
        watchMin: viewMs > 0 ? Math.round(viewMs / 60000) : null,
        engagement: rich ? (likes || 0) + (comments || 0) + shares : shares,
      };
    });
    // reconstruct a daily follower trend by walking today's count backward
    // through the daily net-follow series.
    const followersNow = pg.followers_count || pg.fan_count || 0;
    const followerTrend = [];
    let cum = followersNow;
    for (let k = followsDaily.length - 1; k >= 0; k--) {
      followerTrend[k] = { date: followsDaily[k].date, followers: cum };
      cum -= followsDaily[k].value;
    }

    // Page Insights needs read_insights, which is separate from
    // pages_read_engagement. Without it every /insights call returns an empty
    // data array rather than an error, so the dashboard quietly shows zeros and
    // flat charts — say so loudly instead.
    if (!followsSeries.length && !engagementTrend.length) {
      console.warn('⚠️ Page Insights returned nothing — token is probably missing '
        + 'read_insights. Followers/posts still work; trends and 28-day metrics will be 0.');
    }

    facebook = {
      followsSeries,
      followerTrend,
      engagementTrend,
      page: {
        followers: pg.followers_count || pg.fan_count || 0,
        // page_impressions_unique (reach) is gone in v21; page_total_media_view_unique
        // (28-day unique viewers) is its replacement. days_28 returns a rolling
        // 28-day value — take the latest, never sum (that would count people twice).
        reach28: insightVal(pViewers.data, 'page_total_media_view_unique') || null,
        views28: insightVal(pViewers.data, 'page_media_view') || null,
        // days_28 metrics are rolling 28-day totals — take the latest value, not a sum
        engagement28: insightVal(pIns.data, 'page_post_engagements'),
        profileVisits28: insightVal(pViews.data, 'page_views_total'),
        newFollows28: followsSeries.reduce((s, x) => s + x.follows, 0),
      },
      posts: fbPosts,
    };

    // ---- Instagram ----
    // Isolated on purpose: an Instagram problem must never discard the Facebook
    // data we already fetched successfully. Before this guard, a bad IG id threw
    // out of the whole social block and the dashboard silently kept a stale
    // snapshot even though Facebook was fine.
    let instagram = null;
    if (META_IG) try {
      // Probe the node first so a misconfigured id gives a useful message
      // instead of "nonexisting field (followers_count)".
      const probe = await g(`${META_IG}`, { fields: 'id' }).catch((e) => ({ error: e.message }));
      if (probe.error) {
        throw new Error(`META_IG_USER_ID לא נגיש: ${probe.error}`);
      }
      const ig = await g(`${META_IG}`, { fields: 'followers_count,media_count,username' })
        .catch(async (e) => {
          // Not an IG Business account node — say what it actually is.
          const what = await g(`${META_IG}`, { fields: 'name,username' }).catch(() => ({}));
          throw new Error(`${e.message} — הצומת הזה אינו חשבון אינסטגרם עסקי`
            + (what.name ? ` (נראה כמו: "${what.name}")` : ''));
        });
      // Account insights: 'days_28' was retired for these metrics and now errors
      // with "(#100) periods (days_28) are incompatible with the metric (reach)".
      // The accepted shape is period=day + metric_type=total_value, with an
      // explicit since/until window to aggregate over — verified against the
      // live account (reach/profile_views/accounts_engaged all return values).
      const igSince = Math.floor((Date.now() - 28 * 864e5) / 1000);
      const igUntil = Math.floor(Date.now() / 1000);
      const igIns = await g(`${META_IG}/insights`, {
        metric: 'reach,profile_views,accounts_engaged',
        period: 'day', metric_type: 'total_value', since: igSince, until: igUntil,
      }).catch((e) => { console.warn('   ⚠️ IG account insights:', e.message); return { data: [] }; });

      // Daily engagement. Instagram has no daily series for interactions: both
      // time_series and a multi-day window are refused or return one total. A
      // ONE-day total_value window does work, back at least 85 days (probed
      // 2026-09-14) — so it is one request per day. Days already stored in the
      // published history are skipped; the last 3 are always re-fetched while
      // their numbers can still change. First build backfills 90 days.
      const DAY = 864e5;
      const midnight = new Date(); midnight.setUTCHours(0, 0, 0, 0);
      const published = (await loadPublishedHistory()) || [];
      const stored = new Set(published.filter((r) => typeof r.ig_eng_day === 'number').map((r) => r.date));
      const engJobs = [];
      for (let n = 1; n <= 90; n++) { // n=0 (today) is still accumulating — skip it
        const since = Math.floor((midnight.getTime() - n * DAY) / 1000);
        const date = new Date(since * 1000).toISOString().slice(0, 10);
        if (n > 3 && stored.has(date)) continue;
        engJobs.push({ since, date });
      }
      const igEngagementDaily = [];
      let engFailed = 0;
      for (let i = 0; i < engJobs.length; i += 6) { // small batches — stay well under rate limits
        const got = await Promise.all(engJobs.slice(i, i + 6).map((j) => g(`${META_IG}/insights`, {
          metric: 'total_interactions', period: 'day', metric_type: 'total_value', since: j.since, until: j.since + 86400,
        }).then((r) => {
          const m = (r.data || [])[0];
          return m && m.total_value && typeof m.total_value.value === 'number' ? { date: j.date, value: m.total_value.value } : null;
        }).catch(() => { engFailed++; return null; })));
        got.forEach((x) => { if (x) igEngagementDaily.push(x); });
      }
      igEngagementDaily.sort((a, b) => a.date.localeCompare(b.date));
      console.log(`   IG daily engagement: fetched ${igEngagementDaily.length}/${engJobs.length} days `
        + `(${90 - engJobs.length} already stored)${engFailed ? `, ${engFailed} failed` : ''}`);

      // Follower trend. Instagram exposes only daily NEW followers
      // (follower_count, period=day) for the last 30 days, not a history of the
      // total — so, as on the Facebook side, walk today's total backward
      // through those daily gains. Without this the overview chart has a single
      // history row for Instagram and draws a dot instead of a line.
      const fcSince = Math.floor((Date.now() - 29 * 864e5) / 1000);
      const fcParams = { metric: 'follower_count', period: 'day', since: fcSince, until: igUntil };
      let igFc = await g(`${META_IG}/insights`, fcParams)
        .catch((e) => ({ error: { message: e.message } }));
      if (igFc.error) {
        // some API versions insist on an explicit metric_type for this metric
        igFc = await g(`${META_IG}/insights`, { ...fcParams, metric_type: 'time_series' })
          .catch((e) => { console.warn('   ⚠️ IG follower_count:', e.message); return { data: [] }; });
      }
      const igDaily = (((igFc.data || [])[0] || {}).values || [])
        .map((v) => ({ date: dayMeasured(v.end_time), value: v.value || 0 }))
        .filter((x) => x.date);
      const igFollowerTrend = [];
      let igCum = ig.followers_count || 0;
      for (let k = igDaily.length - 1; k >= 0; k--) {
        igFollowerTrend[k] = { date: igDaily[k].date, followers: igCum };
        igCum -= igDaily[k].value;
      }
      if (!igFollowerTrend.length) {
        console.warn('   ⚠️ IG follower trend empty — follower_count returned no daily values');
      }

      // Per-media insights are a separate permission surface from the media
      // fields themselves, so fall back to plain media rather than losing the
      // posts entirely when insights are refused (same tiering as the FB side).
      // 50 posts (was 12) so the weekday and content-type charts rest on
      // months of posts, not a few weeks. media_product_type tells Reels
      // (REELS) from feed videos — media_type reports both as VIDEO.
      // Tiers fall back so a refused field costs that field, not the posts.
      const IG_MEDIA = 'caption,media_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count';
      const IG_INS = 'insights.metric(reach,saved,shares)';
      const IG_WANT = 50;
      const igTiers = [
        `${IG_MEDIA},media_product_type,${IG_INS}`,
        `${IG_MEDIA},${IG_INS}`,
        `${IG_MEDIA},media_product_type`,
        IG_MEDIA,
      ];
      let igMediaRaw = { data: [] };
      tiers: for (const fields of igTiers) {
        // nested insights on a big page can trip "reduce the amount of data" — retry smaller
        for (const limit of ['50', '25']) {
          const first = await g(`${META_IG}/media`, { fields, limit }).catch((e) => ({ error: { message: e.message } }));
          if (first.error) { console.warn(`   ⚠️ IG media [${limit}] failed:`, first.error.message); continue; }
          const items = [...(first.data || [])];
          let next = first.paging && first.paging.next;
          while (next && items.length < IG_WANT) {
            const page = await fetch(next).then((r) => r.json()).catch(() => ({}));
            if (page.error || !page.data) break;
            items.push(...page.data);
            next = page.paging && page.paging.next;
          }
          igMediaRaw = { data: items.slice(0, IG_WANT) };
          if (fields !== igTiers[0]) console.warn(`   ⚠️ IG media using reduced fields: ${fields}`);
          break tiers;
        }
      }
      const igMedia = (igMediaRaw.data || []).map((m) => {
        const ins = (m.insights && m.insights.data) || [];
        const reach = insightVal(ins, 'reach');
        const saves = insightVal(ins, 'saved');
        const shares = insightVal(ins, 'shares');
        const likes = m.like_count || 0, comments = m.comments_count || 0;
        return {
          id: m.id, date: (m.timestamp || '').slice(0, 10), ts: m.timestamp || null,
          type: m.media_type, productType: m.media_product_type || null,
          text: m.caption || '', link: m.permalink,
          image: m.thumbnail_url || m.media_url || null,
          reach, likes, comments, saves, shares, engagement: likes + comments + saves + shares,
        };
      });
      const igTotal = (name) => {
        const m = (igIns.data || []).find((d) => d.name === name);
        return m ? (m.total_value ? m.total_value.value : sum(m.values, 'value')) : 0;
      };
      instagram = {
        account: {
          username: ig.username || null,
          followers: ig.followers_count || 0,
          reach28: igTotal('reach'),
          engagement28: igTotal('accounts_engaged'),
          profileViews28: igTotal('profile_views'),
        },
        followerTrend: igFollowerTrend,
        // interactions per day (only the days fetched this run; history keeps the rest)
        engagementDaily: igEngagementDaily,
        // daily new followers — same shape as facebook.followsSeries
        followsSeries: igDaily.map((d) => ({ date: d.date, follows: d.value })),
        media: igMedia,
      };
      const igTypes = {};
      igMedia.forEach((x) => { const k = x.productType === 'REELS' ? 'REELS' : x.type; igTypes[k] = (igTypes[k] || 0) + 1; });
      console.log(`   IG media: ${igMedia.length} posts ${JSON.stringify(igTypes)}, `
        + `with reach ${igMedia.filter((x) => x.reach > 0).length}, `
        + `span ${igMedia.length ? igMedia[igMedia.length - 1].date + ' → ' + igMedia[0].date : '-'}`);
    } catch (e) {
      console.warn('⚠️ Instagram skipped (Facebook data kept):', e.message);
      instagram = null;
    }

    console.log(`✅ Social: FB followers=${facebook.page.followers}, viewers28=${facebook.page.reach28}, posts=${facebook.posts.length}` +
      (instagram ? `; IG followers=${instagram.account.followers}, media=${instagram.media.length}, trend=${instagram.followerTrend.length}d` : ''));
    return { updated: new Date().toISOString(), facebook, instagram, tiktok: null };
  } catch (e) {
    console.warn('⚠️ Social fetch failed (keeping snapshot):', e.message);
    return null;
  }
}

(async () => {
  const events = airtableTable('events');
  const items = airtableTable('items');
  console.log(`📦 Airtable snapshot — EVENT: ${events.length}, חפצים מועברים: ${items.length}`);

  // ---- membership tracking (SharePoint Excel via Graph) ----
  const membersData = await fetchMembers();

  // ---- social analytics (Meta Graph API) ----
  const socialData = await fetchSocial();

  // ---- flows.json (origin -> each destination) ----
  const flowMap = {};
  const cities = new Set();
  events.forEach((r) => {
    const from = (f(r, 'מאיפה יוצאת המסירה') || '').trim();
    let dests = f(r, 'לאן נמסרת') || [];
    if (typeof dests === 'string') dests = dests.split(',').map((d) => d.trim());
    if (!from) return;
    cities.add(from);
    dests.forEach((d) => {
      const to = (d || '').trim();
      if (!to) return;
      cities.add(to);
      const key = `${from}|${to}`;
      flowMap[key] = (flowMap[key] || 0) + 1;
    });
  });
  const flows = Object.entries(flowMap).map(([k, count]) => {
    const [from, to] = k.split('|');
    return { from, to, count };
  });

  // ---- KPIs ----
  const totalItems = items.reduce((s, r) => s + (f(r, 'כמות') || 0), 0);
  const totalWeightKg = items.reduce((s, r) => s + (f(r, 'משקל חפץ כפול כמות') || 0), 0);
  const totalPeople = events.reduce((s, r) => s + (f(r, 'אנשים שמועבר עליהם') || 0), 0);
  const kpis = {
    deliveries: events.length,
    items: totalItems,
    weightTon: Math.round((totalWeightKg / 1000) * 100) / 100,
    people: totalPeople,
    cities: cities.size,
    members: membersData?.members ?? null, // latest cumulative joiners (SharePoint)
    updated: new Date().toISOString(),
  };

  // ---- per-city directional breakdown (drives the home-page map filter) ----
  // For each city we compute OUTgoing (city is origin) and INcoming (city is
  // destination) stats separately, so the KPI strip stays correct when the map
  // direction toggle is flipped. Items/weight are joined item→event→destination
  // (items only carry עיר מוצא, but each item links to its delivery via 'העברות',
  // and the delivery carries 'לאן נמסרת'). Multi-destination deliveries split the
  // item totals evenly across their destinations.
  const itemsByEvent = {};
  items.forEach((r) => {
    const evs = f(r, 'העברות') || [];
    const qty = f(r, 'כמות') || 0;
    const w = f(r, 'משקל חפץ כפול כמות') || 0;
    (Array.isArray(evs) ? evs : [evs]).forEach((id) => {
      const a = itemsByEvent[id] || (itemsByEvent[id] = { items: 0, weightKg: 0 });
      a.items += qty; a.weightKg += w;
    });
  });

  // ---- item count per flow (origin -> destination) for the sankey toggle ----
  // Items are attributed to the delivery's destination(s); multi-destination
  // deliveries split the item total evenly, mirroring the per-city logic.
  const flowItemsMap = {};
  events.forEach((r) => {
    const from = (f(r, 'מאיפה יוצאת המסירה') || '').trim();
    if (!from) return;
    let dests = f(r, 'לאן נמסרת') || [];
    if (typeof dests === 'string') dests = dests.split(',').map((d) => d.trim());
    dests = dests.map((d) => (d || '').trim()).filter(Boolean);
    if (!dests.length) return;
    const agg = itemsByEvent[r.id] || { items: 0 };
    const share = agg.items / dests.length;
    dests.forEach((to) => { const key = `${from}|${to}`; flowItemsMap[key] = (flowItemsMap[key] || 0) + share; });
  });
  flows.forEach((fl) => { fl.items = Math.round(flowItemsMap[`${fl.from}|${fl.to}`] || 0); });

  const cityDir = {};
  const ensureDir = (c) =>
    (cityDir[c] = cityDir[c] || {
      out: { deliveries: 0, people: 0, items: 0, weightKg: 0, partners: new Set() },
      in: { deliveries: 0, people: 0, items: 0, weightKg: 0, partners: new Set() },
    });
  events.forEach((r) => {
    const from = (f(r, 'מאיפה יוצאת המסירה') || '').trim();
    let dests = f(r, 'לאן נמסרת') || [];
    if (typeof dests === 'string') dests = dests.split(',').map((d) => d.trim());
    dests = dests.map((d) => (d || '').trim()).filter(Boolean);
    const ppl = f(r, 'אנשים שמועבר עליהם') || 0;
    const agg = itemsByEvent[r.id] || { items: 0, weightKg: 0 };

    if (from) {
      const s = ensureDir(from).out;
      s.deliveries += 1; s.people += ppl; s.items += agg.items; s.weightKg += agg.weightKg;
      dests.forEach((d) => { if (d !== from) s.partners.add(d); });
    }
    const n = dests.length || 1;
    dests.forEach((d) => {
      const s = ensureDir(d).in;
      s.deliveries += 1; s.people += ppl;
      s.items += agg.items / n; s.weightKg += agg.weightKg / n;
      if (from && from !== d) s.partners.add(from);
    });
  });

  const packDir = (s) => ({
    deliveries: s.deliveries,
    people: s.people,
    items: Math.round(s.items),
    weightTon: Math.round((s.weightKg / 1000) * 100) / 100,
    partners: s.partners.size,
  });
  kpis.byCity = {};
  Object.entries(cityDir).forEach(([c, d]) => {
    kpis.byCity[c] = { out: packDir(d.out), in: packDir(d.in) };
  });

  // ---- categories.json (by קטגוריה לBI) + top items ----
  const catMap = {};
  const itemMap = {};
  items.forEach((r) => {
    const cat = (f(r, 'קטגוריה לBI') || 'אחר').trim() || 'אחר';
    const name = (f(r, 'חפץ לBI') || 'אחר').trim() || 'אחר';
    const qty = f(r, 'כמות') || 0;
    const w = f(r, 'משקל חפץ כפול כמות') || 0;
    catMap[cat] = catMap[cat] || { count: 0, weight: 0 };
    catMap[cat].count += qty;
    catMap[cat].weight += w;
    itemMap[name] = (itemMap[name] || 0) + qty;
  });
  const categories = Object.entries(catMap)
    .map(([name, v]) => ({ name, count: v.count, weight: Math.round(v.weight) }))
    .sort((a, b) => b.count - a.count);
  const topItems = Object.entries(itemMap)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  // ---- weights.json (by category, by origin city) ----
  const cityWeight = {};
  items.forEach((r) => {
    const city = (firstVal(f(r, 'עיר מוצא')) || 'אחר').trim() || 'אחר';
    const w = f(r, 'משקל חפץ כפול כמות') || 0;
    cityWeight[city] = (cityWeight[city] || 0) + w;
  });
  const weights = {
    totalTon: kpis.weightTon,
    byCategory: categories.map((c) => ({ name: c.name, ton: Math.round((c.weight / 1000) * 100) / 100 })),
    byCity: Object.entries(cityWeight)
      .map(([name, w]) => ({ name, ton: Math.round((w / 1000) * 100) / 100 }))
      .sort((a, b) => b.ton - a.ton),
  };

  // ---- items-timeline.json (per ISO week, by category) ----
  const isoWeek = (d) => {
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const wk = Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
    return `${date.getUTCFullYear()}-W${String(wk).padStart(2, '0')}`;
  };
  const tlMap = {};
  const catSet = new Set();
  items.forEach((r) => {
    const dRaw = firstVal(f(r, 'תאריך העברה'));
    if (!dRaw) return;
    const d = new Date(dRaw);
    if (isNaN(d)) return;
    const wk = isoWeek(d);
    const cat = (f(r, 'קטגוריה לBI') || 'אחר').trim() || 'אחר';
    const qty = f(r, 'כמות') || 0;
    catSet.add(cat);
    tlMap[wk] = tlMap[wk] || {};
    tlMap[wk][cat] = (tlMap[wk][cat] || 0) + qty;
  });
  const itemsTimeline = {
    categories: [...catSet],
    weeks: Object.keys(tlMap)
      .sort()
      .map((wk) => ({ week: wk, values: tlMap[wk] })),
  };

  // ---- write ----
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const write = (name, obj) => {
    fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(obj));
    console.log(`📝 ${name}`);
  };
  // members.json — refresh from SharePoint when available; else keep the
  // committed snapshot (and backfill kpis.members from it so the card stays populated).
  if (membersData?.series?.length) {
    // The spreadsheet stops where it stops; the chats carry the series on.
    const m = mergeMembers(membersData.series);
    if (m.added) console.log(`➕ members: +${m.added} days from WhatsApp after ${m.from} (cumulative ${m.cumulative})`);
    if (m.cumulative) kpis.members = m.cumulative;
    write('members.json', m.series);
  } else if (kpis.members == null) {
    try {
      const prev = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'members.json'), 'utf8'));
      const lastCum = [...prev].reverse().find((r) => r.cumulative != null);
      if (lastCum) kpis.members = lastCum.cumulative;
      console.log(`↩︎ kept members.json snapshot (members=${kpis.members})`);
    } catch { /* no snapshot yet */ }
  }

  // social.json — refresh from Meta when available; else keep committed snapshot.
  // Also append a daily snapshot to social-history.json (our own long-term series).
  if (socialData) {
    write('social.json', socialData);
    try {
      const histPath = path.join(DATA_DIR, 'social-history.json');
      // CI builds into the Pages artifact and does NOT commit data back, so the
      // repo copy is only the demo seed. To accumulate our own daily series,
      // start from the LAST PUBLISHED history on the live site, then append today.
      // This live copy is the ONLY place the history persists, so a transient
      // failure here would silently truncate it to Meta's window. Retry first.
      let hist = await loadPublishedHistory();
      if (hist === null) {
        console.warn('⚠️ social-history: published history unreachable — starting from the repo copy; '
          + "days older than Meta's window may be lost this run");
        try { hist = JSON.parse(fs.readFileSync(histPath, 'utf8')); } catch { hist = []; }
      } else {
        console.log(`↪︎ social-history: loaded ${hist.length} rows from live site`);
      }
      const today = new Date().toISOString().slice(0, 10);
      const merged = mergeSocialHistory(hist, socialData, today);
      console.log(`   social-history: ${merged.hist.length} rows `
        + `(persisted from trends: fb +${merged.filled.fb}, ig +${merged.filled.ig}; daily engagement updated: fb ${merged.filled.fbEng}, ig ${merged.filled.igEng})`);
      write('social-history.json', merged.hist);
    } catch (e) { console.warn('⚠️ social-history update failed:', e.message); }
  } else {
    console.log('↩︎ kept social.json / social-history.json snapshot');
  }

  // Fold in the WhatsApp-derived numbers so the published data is one combined
  // history. Must happen here, not by editing data/*.json: this build overwrites
  // those files on every run, so an edit would be wiped by the next deploy.
  const merged = mergeWhatsApp({ kpis, categories, topItems, weights, itemsTimeline });

  write('kpis.json', merged.kpis);
  write('flows.json', flows);
  write('categories.json', { categories: merged.categories, topItems: merged.topItems });
  write('weights.json', merged.weights);
  write('items-timeline.json', merged.itemsTimeline);

  console.log('\n✅ Done.', JSON.stringify(kpis));
})().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});
