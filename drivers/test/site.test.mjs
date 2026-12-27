import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { report, reportFor, eventKey } from '../netlify/lib/events.mts'

import { applyChange, checkDriver } from '../netlify/lib/drivers.mts'

const m = { exports: {} }
vm.runInNewContext(fs.readFileSync(new URL('../public/towns.js', import.meta.url), 'utf8'), { module: m })
const { TOWNS, findTown, suggestTowns, driversFor, normTown } = m.exports

test('spelling variants and Arabic find the same town', () => {
  for (const s of ['רהט', ' רהט ', 'رهط']) assert.equal(findTown(s).he, 'רהט')
  for (const s of ['אלקסום', 'אל קסום', 'אל-קסום']) assert.equal(findTown(s).he, 'אל קסום')
  assert.equal(findTown('קרית גת').he, 'קריית גת')
  assert.equal(findTown(''), null)
})
test('"ערערה" offers both towns of that name', () => {
  assert.deepEqual([...suggestTowns('ערערה')].map((t) => t.he).sort(), ['ערערה (ואדי עארה)', 'ערערה בנגב'])
})
test('no spelling belongs to two towns, apart from the Arabic name both Araras share', () => {
  const seen = new Map()
  for (const t of TOWNS) for (const k of new Set([t.he, t.ar, ...t.alt].map(normTown))) {
    assert.ok(!seen.has(k), `${k}: ${seen.get(k)} / ${t.he}`); seen.set(k, t.he)
  }
})
test('region covers its towns; residents come first; a town-only driver stays in her town', () => {
  const D = [
    { name: 'region', home: 'רהט', areas: ['south'] },
    { name: 'townOnly', home: 'ערערה בנגב', areas: ['ערערה בנגב'] },
  ]
  const names = (t) => [...driversFor(D, findTown(t))].map((d) => d.name)
  assert.deepEqual(names('ערערה בנגב'), ['townOnly', 'region'])
  assert.deepEqual(names('חורה'), ['region'])
  assert.deepEqual(names('חיפה'), [])
})
const a = '11111111-1111-4111-8111-111111111111', b = a.replaceAll('1', '2')
test('only known events are recorded, by Israeli day', () => {
  const late = new Date('2026-12-22T22:30:00Z') // already the 23rd in Israel
  assert.ok(eventKey(late, { type: 'visit', id: a }).startsWith('visit/2026-12-23/-/'))
  assert.ok(eventKey(late, { type: 'call', id: a, target: '0a1b2c3d' }))
  for (const x of [null, {}, { type: 'visit', id: '../x' }, { type: 'call', id: a }, { type: 'call', id: a, target: '0501234567' },
    { type: 'search', id: a, target: 'x/y' }, { type: 'toString', id: a }]) assert.equal(eventKey(late, x), null)
  for (const t of [...TOWNS.map((t) => t.he), 'south', 'all']) assert.ok(eventKey(late, { type: 'search', id: a, target: t }), t)
})
test('counts per day, town and driver, and compares only full periods', () => {
  const keys = [`visit/2026-12-01/-/${a}/1`, `visit/2026-12-22/-/${a}/2`, `visit/2026-12-22/-/${b}/3`,
    ...[['רהט', a, 4], ['רהט', a, 5], ['חורה', b, 6]].map(([target, id, s]) => eventKey(new Date(Date.UTC(2026, 11, 22, 8, 0, s)), { type: 'search', target, id })),
    `reveal/2026-12-22/0a1b2c3d/${a}/7`, `reveal/2026-12-22/0a1b2c3d/${b}/8`, `call/2026-12-22/0a1b2c3d/${a}/9`, `whatsapp/2026-12-22/0a1b2c3d/${a}/10`]
  for (const k of keys) assert.match(k, /^[\w\/-]+$/) // plain characters only
  const r = report(keys)
  assert.deepEqual(r.towns, [{ target: 'רהט', count: 2, people: 1 }, { target: 'חורה', count: 1, people: 1 }])
  assert.deepEqual(r.drivers, { '0a1b2c3d': { reveal: 2, call: 1, whatsapp: 1, people: 1 } })
  assert.deepEqual([r.visits, r.users, r.revealed, r.contacted], [3, 2, 2, 1])
  assert.equal(report(keys, '2026-12-22').visits, 2)
  assert.deepEqual(r.daily, [{ date: '2026-12-01', visits: 1, users: 1, contacts: 0 }, { date: '2026-12-22', visits: 2, users: 2, contacts: 2 }])
  const at = (days) => reportFor(keys, days, new Date('2026-12-22T10:00:00Z'))
  assert.deepEqual([at(7).since, at(7).visits, at(7).previous.visits], ['2026-12-16', 2, 0])
  assert.equal(at(11).previous.visits, 1) // 1-11 December, all of it counted
  assert.equal(at(12).previous, null) // would start before the counting did
  assert.deepEqual([at(0).since, at(0).visits, at(0).previous], ['2026-12-01', 3, null])
  assert.deepEqual([reportFor([], 7).visits, reportFor([], 7).previous], [0, null])
})

const noa = { name: ' נועה  כהן ', nameAr: '', phone: '+972 50-111-2222', home: 'רהט', areas: ['south', 'south'], vehicle: 'private' }
test('a driver is cleaned and checked before she is saved', () => {
  assert.deepEqual(checkDriver(noa).ok, { name: 'נועה כהן', phone: '0501112222', home: 'רהט', areas: ['south'], vehicle: 'private' })
  for (const [field, value] of Object.entries({ name: '', phone: '08-1234567', home: '<b>', areas: [], vehicle: 'x' }))
    assert.deepEqual(checkDriver({ ...noa, [field]: value }), { bad: field })
  assert.ok(checkDriver(null).bad)
  for (const t of TOWNS) assert.ok(checkDriver({ ...noa, home: t.he, areas: [t.he, t.region] }).ok, t.he)
})
test('add, edit and delete', () => {
  const one = applyChange([], 'POST', { driver: noa })
  const { id } = one[0]
  assert.match(id, /^[0-9a-f]{8}$/)
  assert.equal(applyChange(one, 'POST', { driver: noa }).status, 409) // one phone, one card
  const edited = applyChange(one, 'PUT', { id, driver: { ...noa, phone: '0503334444' } })
  assert.deepEqual([edited[0].id, edited[0].phone], [id, '0503334444']) // her counts follow her
  const two = applyChange(edited, 'POST', { driver: noa })
  assert.notEqual(two[1].id, id)
  assert.equal(applyChange(two, 'PUT', { id, driver: noa }).status, 409)
  assert.deepEqual(applyChange(two, 'DELETE', { id }), [two[1]])
  assert.equal(applyChange(two, 'DELETE', {}).status, 404)
})
