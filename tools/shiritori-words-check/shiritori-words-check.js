#!/usr/bin/env node
/*
 * しりとりあそび（shiritori2.html）単語データ整合性チェック
 *
 * 使い方: node tools/shiritori-words-check/shiritori-words-check.js
 *
 * shiritori2.html に埋め込まれた words / trapWords / normalizeChar を
 * そのまま読み込んで検証する（期待件数などの固定値は持たない）。
 * 1件でも違反があれば内容を表示して exit 1。
 *
 * 検証内容:
 *  1. 通常単語: start が単語の1文字目と一致
 *  2. 通常単語: end が「末尾の『ー』を取り除いた最後の文字」と一致
 *  3. 通常単語: すべての end（正規化後）から始まる単語が存在（行き止まりなし）
 *  4. 通常単語: 単語の重複なし・絵文字の重複なし
 *  5. ひっかけ単語: 全件「ん」で終わり、startN が単語の1文字目（正規化後）と一致
 *  6. ひっかけ単語: 絵文字の重複なし・通常単語の絵文字との重複なし
 *  (補) ひっかけ単語: startN が通常単語の start / end（正規化後）に現れる、
 *       通常単語との単語重複なし、通常単語に「ん」で終わる語がない
 *
 * 注意: 絵文字が端末で正しく表示されるか・絵として分かるかは検証できない
 *       （実機確認の領域）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = path.join(__dirname, '..', '..', 'shiritori2.html');
const src = fs.readFileSync(APP, 'utf8');

function extract(re, label) {
  const m = src.match(re);
  if (!m) { console.error('FAIL: shiritori2.html から ' + label + ' を取り出せません'); process.exit(1); }
  return m[0];
}
const code = [
  extract(/const words = \[[\s\S]*?\n\];/, 'words'),
  extract(/const trapWords = \[[\s\S]*?\n\];/, 'trapWords'),
  extract(/function normalizeChar\(c\) \{[\s\S]*?\n\}/, 'normalizeChar'),
  ';({ words, trapWords, normalizeChar });',
].join('\n');
const { words, trapWords, normalizeChar } = vm.runInNewContext(code);

let pass = 0;
const failures = [];
function check(name, violations) {
  if (violations.length === 0) { pass++; console.log('PASS: ' + name); }
  else { failures.push(name); console.log('FAIL: ' + name); violations.forEach(v => console.log('   - ' + v)); }
}
const firstChar = w => Array.from(w)[0];
const lastCharIgnoringChoon = w => Array.from(w.replace(/ー+$/, '')).pop();
function duplicates(list, key) {
  const seen = new Map();
  list.forEach(x => seen.set(x[key], (seen.get(x[key]) || []).concat(x.word)));
  return [...seen.entries()].filter(([, ws]) => ws.length > 1).map(([k, ws]) => k + ' → ' + ws.join(' / '));
}

check('データが空でない', [
  ...(Array.isArray(words) && words.length > 0 ? [] : ['words が空']),
  ...(Array.isArray(trapWords) && trapWords.length > 0 ? [] : ['trapWords が空']),
]);

check('1. 通常単語: start が1文字目と一致',
  words.filter(w => w.start !== firstChar(w.word)).map(w => `${w.word}: start=${w.start}`));

check('2. 通常単語: end が「末尾のーを除いた最後の文字」と一致',
  words.filter(w => w.end !== lastCharIgnoringChoon(w.word))
       .map(w => `${w.word}: end=${w.end} 期待=${lastCharIgnoringChoon(w.word)}`));

const startSet = new Set(words.map(w => normalizeChar(w.start)));
const endSet = new Set(words.map(w => normalizeChar(w.end)));
check('3. 通常単語: 行き止まりなし（すべての end から始まる単語がある）',
  words.filter(w => !startSet.has(normalizeChar(w.end))).map(w => `${w.word}: 「${normalizeChar(w.end)}」から始まる単語がない`));

check('4a. 通常単語: 単語の重複なし', duplicates(words, 'word'));
check('4b. 通常単語: 絵文字の重複なし', duplicates(words, 'emoji'));
check('(補) 通常単語: 「ん」で終わる語がない',
  words.filter(w => normalizeChar(w.end) === 'ん').map(w => w.word));

check('5a. ひっかけ単語: 全件「ん」で終わる',
  trapWords.filter(t => !t.word.endsWith('ん')).map(t => t.word));
check('5b. ひっかけ単語: startN が1文字目と一致',
  trapWords.filter(t => t.startN !== normalizeChar(firstChar(t.word))).map(t => `${t.word}: startN=${t.startN}`));
check('(補) ひっかけ単語: startN が通常単語の start / end に現れる',
  trapWords.filter(t => !startSet.has(t.startN) && !endSet.has(t.startN)).map(t => `${t.word}: ${t.startN}`));

check('6a. ひっかけ単語: 絵文字の重複なし', duplicates(trapWords, 'emoji'));
const wordEmoji = new Map(words.map(w => [w.emoji, w.word]));
check('6b. ひっかけ単語: 通常単語との絵文字の重複なし',
  trapWords.filter(t => wordEmoji.has(t.emoji)).map(t => `${t.emoji} → ${t.word} / ${wordEmoji.get(t.emoji)}`));
check('(補) ひっかけ単語: 単語の重複なし（ひっかけ内・通常単語との間）', [
  ...duplicates(trapWords, 'word'),
  ...trapWords.filter(t => words.some(w => w.word === t.word)).map(t => `${t.word}（通常単語にもある）`),
]);

console.log(`\n対象: 通常単語 ${words.length}語 / ひっかけ単語 ${trapWords.length}語（データから集計）`);
console.log(`${pass} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
