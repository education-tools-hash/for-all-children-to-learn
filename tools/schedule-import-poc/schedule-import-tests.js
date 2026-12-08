#!/usr/bin/env node
// SCHEDULE-IMPORT-SAFETY-1: schedule-app.html の sanitizeSchedulePayload を取り出して検証する。
// Usage: node tools/schedule-import-poc/schedule-import-tests.js
// 新規external dependencyなし。ブラウザ実機の確認の代わりにはならない(コード経路の確認のみ)。
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'schedule-app.html'), 'utf8');

function extract(startMarker) {
  const i = src.indexOf(startMarker);
  if (i < 0) throw new Error('marker not found: ' + startMarker);
  return i;
}
// const 定義群(SCHEDULE_IMPORT_*) から sanitizeSchedulePayload の閉じ括弧まで
const a = extract('const SCHEDULE_IMPORT_MAX_ITEMS');
const fnStart = extract('function sanitizeSchedulePayload');
const fnEnd = src.indexOf('\n}\n', fnStart) + 3;
const code = src.slice(a, fnEnd);
let idCounter = 0;
const factory = new Function('genId', code + '\nreturn sanitizeSchedulePayload;');
const sanitize = factory(function () { return 'gen' + (++idCounter); });

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; } else { fail++; console.log('FAIL: ' + name); }
}
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const JPG = 'data:image/jpeg;base64,/9j/4AAQ';
const mk = (o) => Object.assign({ id: 1.5, uuid: 'u1', label: 'あ', yomi: 'い', time: '09:00', place: '', note: '', img: '' }, o || {});

// 1. 往復(envelope / 旧形式)
{
  const data = { name: 'きょうのよてい', items: [mk({ id: 11.25, img: PNG }), mk({ id: 12.5, label: 'いい', img: JPG })], checks: { '11.25': true } };
  const env = JSON.parse(JSON.stringify({ formatVersion: '1.0', schemaVersion: 1, app: 'schedule-app', data }));
  const r1 = sanitize(env.data);
  check('envelope ok', r1.ok);
  check('envelope name', r1.name === data.name);
  check('envelope items equal', JSON.stringify(r1.items) === JSON.stringify(data.items));
  check('envelope checks equal', JSON.stringify(r1.checks) === JSON.stringify(data.checks));
  check('envelope no drop/trunc', r1.droppedImages === 0 && r1.truncated === false);
  const legacy = JSON.parse(JSON.stringify({ version: 1, name: data.name, items: data.items, checks: data.checks, exportedAt: 'x' }));
  const r2 = sanitize(legacy);
  check('legacy ok & equal', r2.ok && JSON.stringify(r2.items) === JSON.stringify(data.items) && JSON.stringify(r2.checks) === JSON.stringify(data.checks));
}
// 2. 危険な img
{
  const r = sanitize({ items: [mk({ id: 1, img: 'https://example.com/x.png' }), mk({ id: 2, img: 'javascript:alert(1)' }), mk({ id: 3, img: 'data:image/svg+xml;base64,PHN2Zz4=' }), mk({ id: 4, img: PNG })] });
  check('bad imgs dropped', r.ok && r.items[0].img === '' && r.items[1].img === '' && r.items[2].img === '' && r.items[3].img === PNG);
  check('droppedImages counted', r.droppedImages === 3);
  const big = sanitize({ items: [mk({ id: 1, img: 'data:image/png;base64,' + 'A'.repeat(1000000) })] });
  check('oversize img dropped', big.items[0].img === '' && big.droppedImages === 1);
  const empty = sanitize({ items: [mk({ id: 1, img: '' })] });
  check('empty img not counted', empty.droppedImages === 0);
}
// 3. __proto__ 等
{
  const p = JSON.parse('{"items":[{"id":1,"label":"x","__proto__":{"polluted":1},"evil":"y","constructor":{"a":1}}],"checks":{"__proto__":true,"1":true},"__proto__":{"polluted2":1}}');
  const r = sanitize(p);
  check('proto: ok', r.ok);
  check('proto: Object.prototype clean', ({}).polluted === undefined && ({}).polluted2 === undefined && ({}).a === undefined);
  check('proto: extra keys dropped', !('evil' in r.items[0]) && !Object.prototype.hasOwnProperty.call(r.items[0], 'constructor'));
  check('proto: keys limited', Object.keys(r.items[0]).sort().join() === 'id,img,label,note,place,time,yomi');
  check('proto: checks only valid ids', JSON.stringify(r.checks) === '{"1":true}');
  const r2 = sanitize({ items: [mk({ id: '__proto__' })] });
  check('id __proto__ reissued', r2.ok && r2.items[0].id !== '__proto__');
}
// 4. 不正な構造
{
  check('item non-object -> false', sanitize({ items: [mk(), 'x'] }).ok === false);
  check('item null -> false', sanitize({ items: [null] }).ok === false);
  check('item array -> false', sanitize({ items: [[]] }).ok === false);
  check('items not array -> false', sanitize({ items: 'x' }).ok === false);
  check('payload null -> false', sanitize(null).ok === false);
  check('payload array -> false', sanitize([]).ok === false);
  check('no items -> false', sanitize({ name: 'a' }).ok === false);
}
// 5. 件数
{
  const mkN = (n) => ({ items: Array.from({ length: n }, (_, i) => mk({ id: i + 1 })) });
  check('200 ok', sanitize(mkN(200)).ok === true);
  check('201 -> false', sanitize(mkN(201)).ok === false);
  check('201 default (undefined) -> false', sanitize(mkN(201), undefined).ok === false);
  const inf = sanitize(mkN(201), Infinity);
  check('201 with Infinity -> ok, count kept', inf.ok === true && inf.items.length === 201);
  check('1000 with Infinity -> ok', sanitize(mkN(1000), Infinity).items.length === 1000);
  check('201 with explicit 200 -> false', sanitize(mkN(201), 200).ok === false);
  const bad = mkN(201); bad.items[5] = 'x';
  check('Infinity still rejects non-object item', sanitize(bad, Infinity).ok === false);
  check('Infinity still rejects non-array items', sanitize({ items: {} }, Infinity).ok === false);
}
// 6. 切り詰め
{
  const r = sanitize({ name: 'あ'.repeat(201), items: [mk({ label: 'a'.repeat(501), time: 't'.repeat(101), note: 'n'.repeat(5001) })] });
  check('name clipped 200', Array.from(r.name).length === 200);
  check('label clipped 500', r.items[0].label.length === 500);
  check('time clipped 100', r.items[0].time.length === 100);
  check('note clipped 5000', r.items[0].note.length === 5000);
  check('truncated flag', r.truncated === true);
  const ok = sanitize({ name: 'a'.repeat(200), items: [mk({ label: 'a'.repeat(500), note: 'n'.repeat(5000) })] });
  check('at limit: not truncated', ok.truncated === false);
  const emoji = sanitize({ name: '😀'.repeat(201), items: [] });
  check('name counted by code points', Array.from(emoji.name).length === 200 && emoji.truncated);
  check('name default', sanitize({ name: 5, items: [] }).name === 'よみこみデータ' && sanitize({ name: '   ', items: [] }).name === 'よみこみデータ');
  check('non-string fields -> empty', (() => { const x = sanitize({ items: [mk({ label: 5, yomi: null, time: {}, place: [], note: 1 })] }).items[0]; return x.label === '' && x.yomi === '' && x.time === '' && x.place === '' && x.note === ''; })());
}
// 7. checks / id
{
  const r = sanitize({ items: [mk({ id: 5 }), mk({ id: 5 }), mk({ id: '5' }), mk({ id: 'a b' }), mk({ id: 7.5 })], checks: { '5': true, '7.5': true, zzz: true, '999': true } });
  const ids = r.items.map(i => String(i.id));
  check('duplicate ids reissued (unique)', new Set(ids).size === 5);
  check('first id kept', r.items[0].id === 5);
  check('bad id reissued', r.items[3].id !== 'a b');
  check('numeric id kept & checks matched', r.items[4].id === 7.5 && r.checks['7.5'] === true && r.checks['5'] === true);
  check('extra check keys dropped', !('zzz' in r.checks) && !('999' in r.checks));
  const r2 = sanitize({ items: [mk({ id: 1 })], checks: { '1': 'true' } });
  check('non-true value dropped', Object.keys(r2.checks).length === 0);
  const r3 = sanitize({ items: [mk({ id: 1 })], checks: [true] });
  check('checks array -> empty', Object.keys(r3.checks).length === 0);
  const u = sanitize({ items: [mk({ uuid: 'x'.repeat(65) }), mk({ id: 2, uuid: 5 })] });
  check('bad uuid dropped', !('uuid' in u.items[0]) && !('uuid' in u.items[1]));
}
// 8. 非破壊
{
  const input = { name: ' x ', items: [mk({ id: 1, label: 'a'.repeat(600), img: 'http://e/x', extra: 1 })], checks: { '1': true, z: true } };
  const before = JSON.stringify(input);
  const r = sanitize(input);
  check('input unchanged', JSON.stringify(input) === before);
  check('output is new objects', r.items[0] !== input.items[0] && r.checks !== input.checks);
}
console.log(pass + '/' + (pass + fail) + ' checks passed.' + (fail ? ' FAILURES: ' + fail : ' ALL PASS.'));
process.exit(fail ? 1 : 0);
