import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BlobsServer } from '@netlify/blobs/server'
import manage from '../netlify/functions/manage.mts'
import list from '../netlify/functions/drivers.mts'
import join from '../netlify/functions/join.mts'
import feedback from '../netlify/functions/feedback.mts'
import feedbackList from '../netlify/functions/feedback-list.mts'
import backup from '../netlify/functions/backup.mts'
import { backupStore, keep, prune } from '../netlify/lib/backup.mts'
import requests from '../netlify/functions/requests.mts'

// the real functions against Netlify's own local store
test('changes need the code, reach the site at once, and never overwrite each other', async (t) => {
  const server = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'blobs-')), token: 't' })
  const { port } = await server.start()
  t.after(() => server.stop())
  const url = `http://localhost:${port}`
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ edgeURL: url, uncachedEdgeURL: url, siteID: 's', token: 't' })).toString('base64')
  let key = 'right'
  globalThis.Netlify = { env: { get: (name) => (name === 'REPORT_KEY' ? key : process.env[name]) } }

  const send = (method, body, code = 'right') =>
    manage(new Request('http://x/api/manage', { method, body: JSON.stringify(body), headers: { authorization: `Bearer ${code}` } }), {})
  const live = async () => (await list(new Request('http://x/api/drivers'), {})).json()
  const driver = (i) => ({ name: `בדיקה ${i}`, phone: `050000000${i}`, home: 'רהט', areas: ['south'], vehicle: 'private' })

  assert.equal((await send('POST', { driver: driver(1) }, 'wrong')).status, 401)
  assert.equal((await send('POST', { driver: driver(1) }, '')).status, 401)
  key = undefined
  assert.equal((await send('POST', { driver: driver(1) }, 'undefined')).status, 503)
  key = 'right'
  assert.deepEqual(await live(), [])

  // someone else's change lands between our read and our write. (Netlify's local
  // store checks and writes in two steps, so truly simultaneous calls prove nothing.)
  assert.equal((await send('POST', { driver: driver(1) })).status, 200)
  const realFetch = globalThis.fetch
  let interrupted = false
  globalThis.fetch = async (url, options) => {
    if (options?.method?.toUpperCase() === 'PUT' && !interrupted) {
      interrupted = true
      assert.equal((await send('POST', { driver: driver(2) })).status, 200)
    }
    return realFetch(url, options)
  }
  assert.equal((await send('POST', { driver: driver(3) })).status, 200)
  globalThis.fetch = realFetch
  assert.ok(interrupted)
  assert.deepEqual((await live()).map((d) => d.name), ['בדיקה 1', 'בדיקה 2', 'בדיקה 3'])
  const [first] = await live()
  assert.equal((await send('PUT', { id: first.id, driver: driver(9) })).status, 200)
  assert.equal((await live())[0].name, 'בדיקה 9')

  // on a break: off the public list, kept in full behind the code, and an edit does not bring her back
  const all = async (code = 'right') => manage(new Request('http://x/api/manage', { headers: { authorization: `Bearer ${code}` } }), {})
  const [shown] = await live()
  assert.equal((await send('PUT', { id: first.id, hidden: true }, 'wrong')).status, 401)
  assert.equal((await send('PUT', { id: 'nobody', hidden: true })).status, 404)
  assert.equal((await send('PUT', { id: first.id, hidden: true })).status, 200)
  assert.ok(!JSON.stringify(await live()).includes(first.id))
  assert.equal((await all('wrong')).status, 401)
  assert.deepEqual((await (await all()).json())[0], { ...shown, hidden: true })
  assert.equal((await send('PUT', { id: first.id, driver: { ...driver(9), hidden: false } })).status, 200)
  assert.equal((await live()).length, 2)
  assert.equal((await send('POST', { driver: driver(9) })).status, 409) // her phone is still taken
  assert.equal((await send('PUT', { id: first.id, hidden: false })).status, 200)
  assert.deepEqual((await live())[0], shown)

  assert.equal((await send('DELETE', { id: first.id })).status, 200)
  assert.equal((await live()).length, 2)

  // every change leaves the version before it; copies past 30 days go
  const copies = async () => (await backupStore({}).list()).blobs.map((b) => b.key).sort()
  const before = await backupStore({}).get((await copies()).at(-1), { type: 'json' })
  assert.deepEqual([before.length, before[0].name], [3, 'בדיקה 9']) // the driver just removed is still there
  const many = (await copies()).length
  await backup(new Request('http://x'), {})
  assert.equal((await copies()).length, many + 1)
  assert.deepEqual(await backupStore({}).get((await copies()).at(-1), { type: 'json' }), await live())
  await keep({}, [], new Date(Date.now() - 31 * 86400_000))
  assert.equal(await prune({}), 1)
  assert.equal((await copies()).length, many + 1)

  // joining: private until approved, then on the site and no longer waiting
  const apply = (body) => join(new Request('http://x/api/join', { method: 'POST', body: JSON.stringify(body) }), {})
  const waiting = (method = 'GET', body, code = 'right') =>
    requests(new Request('http://x/api/requests', { method, body: body && JSON.stringify(body), headers: { authorization: `Bearer ${code}` } }), {})
  const wish = { ...driver(5), sizes: ['large'], email: ' amal@example.com ', consent: true }
  for (const [field, value] of [['name', ''], ['phone', '12'], ['phone', '050000006'], ['phone', '05000000066'], ['phone', '0501234567'], ['phone', '0522222222'], ['phone', '0850000006'], ['email', 'x@y'], ['email', 'a b@c.com'], ['areas', []], ['vehicle', undefined], ['home', ''], ['consent', 'yes']]) {
    const res = await apply({ ...wish, [field]: value })
    assert.equal(res.status, 400)
    assert.deepEqual(await res.json(), { error: field })
  }
  assert.equal((await apply(null)).status, 400)
  assert.equal((await apply({ ...wish, website: 'spam' })).status, 204) // dropped quietly
  assert.deepEqual(await (await waiting()).json(), [])
  assert.equal((await apply(wish)).status, 204)
  assert.equal((await apply({ ...wish, name: 'שם מתוקן', nameAr: 'x', extra: 'x' })).status, 204) // same phone: replaces
  assert.equal((await waiting('GET', undefined, 'wrong')).status, 401)
  assert.equal((await waiting('DELETE', { id: 'x' }, 'wrong')).status, 401)
  assert.equal((await waiting('DELETE', { id: '../list' })).status, 400)
  const [request, ...rest] = await (await waiting()).json()
  assert.equal(rest.length, 0)
  assert.deepEqual(Object.keys(request).sort(), ['areas', 'at', 'email', 'home', 'id', 'name', 'phone', 'vehicle']) // sizes are not asked for, so not kept
  assert.equal(request.name, 'שם מתוקן')
  assert.equal((await live()).length, 2)
  assert.equal((await send('POST', { driver: { ...request, phone: 'bad' }, request: request.id })).status, 400)
  assert.equal((await (await waiting()).json()).length, 1) // a failed approval keeps it
  assert.equal((await send('POST', { driver: { ...request, sizes: ['large', 'small', 'huge'] }, request: request.id })).status, 200)
  assert.deepEqual((await live()).at(-1).sizes, ['small', 'large'])
  assert.equal((await (await all()).json()).at(-1).email, 'amal@example.com')
  assert.ok(!JSON.stringify(await live()).includes('example.com')) // never public
  assert.deepEqual(await (await waiting()).json(), [])
  await apply({ ...wish, email: '', phone: '٠٥٠-٠٠٠-٠٠٠٦' }) // no email is fine, and so are Arabic digits
  const [other] = await (await waiting()).json()
  assert.deepEqual([other.phone, 'email' in other], ['0500000006', false])

  // feedback: anyone can send it, only the code reads it, and the public list never carries it
  const rate = (body) => feedback(new Request('http://x/api/feedback', { method: 'POST', body: JSON.stringify(body) }), {})
  const said = (method = 'GET', body, code = 'right') =>
    feedbackList(new Request('http://x/api/feedback-list', { method, body: body && JSON.stringify(body), headers: { authorization: `Bearer ${code}` } }), {})
  const about = (await live())[0].id
  for (const [body, error] of [[null, 'driver'], [{ driver: 'nobody', stars: 5 }, 'driver'], [{ driver: about, stars: 6 }, 'stars'],
    [{ driver: about, stars: '5' }, 'stars'], [{ driver: about, stars: 5, text: 'x'.repeat(501) }, 'text']]) {
    const res = await rate(body)
    assert.equal(res.status, 400)
    assert.deepEqual(await res.json(), { error })
  }
  assert.equal((await rate({ driver: about, stars: 5, website: 'spam' })).status, 204) // dropped quietly
  assert.equal((await rate({ driver: about, stars: 2, text: ' איחרה ', extra: 'x' })).status, 204)
  assert.equal((await said('GET', undefined, 'wrong')).status, 401)
  assert.equal((await said('DELETE', { id: 'x' }, 'wrong')).status, 401)
  assert.equal((await said('DELETE', { id: '../list' })).status, 400)
  const [opinion, ...others] = await (await said()).json()
  assert.equal(others.length, 0)
  assert.deepEqual([Object.keys(opinion).sort(), opinion.stars, opinion.text], [['at', 'driver', 'id', 'stars', 'text'], 2, 'איחרה'])
  assert.ok(!JSON.stringify(await live()).includes('stars'))
  assert.deepEqual(await (await said('DELETE', { id: opinion.id })).json(), [])

  // the email: once per new request, with no personal details, and its failure changes nothing
  const posts = []
  const jobs = []
  globalThis.fetch = async (url, options) => {
    if (String(url) !== 'https://live.example') return realFetch(url, options)
    posts.push(Object.fromEntries(new URLSearchParams(options.body)))
    throw new Error('mail is down')
  }
  const production = { deploy: { context: 'production' }, site: { url: 'https://live.example' }, waitUntil: (p) => jobs.push(p) }
  const applyLive = (body) => join(new Request('http://x/api/join', { method: 'POST', body: JSON.stringify(body) }), production)
  const logged = t.mock.method(console, 'error', () => {})
  assert.equal((await applyLive(wish)).status, 204)
  assert.equal((await applyLive(wish)).status, 204)
  await Promise.all(jobs)
  globalThis.fetch = realFetch
  assert.deepEqual(posts, [{ 'form-name': 'join-notice', subject: 'בקשת הצטרפות חדשה למאגר השליחות: רהט', town: 'רהט', manage: 'https://live.example/report.html' }])
  assert.equal(logged.mock.callCount(), 1)
  assert.deepEqual(await (await waiting('DELETE', { id: other.id })).json(), [])
})
