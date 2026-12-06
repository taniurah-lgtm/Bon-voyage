#!/usr/bin/env node
/*
 * オプチャ「小平市子育て情報」とのコラボページ（docs/homepage/opcha.html）を組む。
 *   node scripts/build-opcha.mjs
 *
 * 2026-12-06 オーナー「公開していいです。タブはまだ作らない。オプチャの人にはリンクだけ」
 *   → はじめの1週間は、リンクを知っている人だけ（data/opcha-faq.json の public が false のあいだは noindex。
 *     ナビのタブ・sitemap には入れない）。ご意見が無ければ public を true にして、タブを足す（docs/opcha-kodaira.md）
 *
 * 型: scripts/templates/opcha.html（見た目・使い方・載せること/載せないこと は型を直す）
 * 中身: data/opcha-faq.json（まとめの項目・話題・サブトークのURL）
 * 「今週のおでかけ」は、最新の送った号（sent.log）に毎回合わせる
 *
 * 🔒 名前・評判・個人の連絡先は載せない。仕組み・道具の名前も書かない（止める）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { latestIssue } from './lib/line-invite.mjs';

const TPL = 'scripts/templates/opcha.html';
const DATA = 'data/opcha-faq.json';
const OUT = 'docs/homepage/opcha.html';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const d = JSON.parse(readFileSync(DATA, 'utf8'));
const cats = d.cats;
const items = d.items;
const catOf = Object.fromEntries(cats.map((c) => [c.key, c]));

// 書いてはいけないものが混ざっていたら止める
const bad = [];
const NG = [/台帳/, /スクリプト/, /巡回/, /Claude/i, /\bE\d{2,3}\b/, /0[789]0-?\d{4}-?\d{4}/, /@[a-z0-9.-]+\.[a-z]{2,}/i, /評判/];
for (const it of items) {
  if (!catOf[it.cat]) bad.push(`${it.q}: 話題「${it.cat}」が cats に無い`);
  const text = [it.q, it.when, ...(it.pts || [])].join('\n');
  for (const re of NG) if (re.test(text)) bad.push(`${it.q}: 「${text.match(re)[0]}」`);
  for (const l of it.links || []) if (!/^https:\/\//.test(l.url)) bad.push(`${it.q}: リンクが https でない`);
}
if (bad.length) {
  console.error('🔴 載せられない書き方があります:\n  ' + bad.join('\n  '));
  process.exit(1);
}

const count = (k) => items.filter((it) => it.cat === k).length;
const chips = '<div class="chips" role="group" aria-label="話題でしぼる">'
  + `<button type="button" data-f="all" aria-pressed="true">すべて<small>${items.length}</small></button>`
  + cats.filter((c) => count(c.key)).map((c) => `<button type="button" data-f="${esc(c.key)}" aria-pressed="false"><span aria-hidden="true">${c.icon}</span>${esc(c.name)}<small>${count(c.key)}</small></button>`).join('')
  + '</div>';

const card = (it) => {
  const c = catOf[it.cat];
  const links = (it.links || []).map((l) => `<a class="lk" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('');
  const foot = it.check || links
    ? `\n      <div class="cf-f">${it.check ? '<span class="chk">詳しくは公式のページでご確認ください</span>' : ''}${links ? `<span class="acts">${links}</span>` : ''}</div>`
    : '';
  return `  <details class="cf" data-cat="${esc(it.cat)}">
    <summary class="cf-h"><span class="cf-n"><span class="catl">${c.icon} ${esc(c.name)}</span><h2>${esc(it.q)}</h2><span class="mo">${esc(it.when)}の声</span></span><span class="chev" aria-hidden="true"></span></summary>
    <div class="cf-b">
      <ul class="kids vo">${(it.pts || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>${foot}
    </div>
  </details>`;
};
// 話題の順に並べる（データの中の順はそのまま）
const order = Object.fromEntries(cats.map((c, i) => [c.key, i]));
const faq = items.map((it, i) => [it, i]).sort((a, b) => order[a[0].cat] - order[b[0].cat] || a[1] - b[1]).map(([it]) => card(it)).join('\n');

const WD = ['日', '月', '火', '水', '木', '金', '土'];
const iss = latestIssue();
if (!iss) { console.error('🔴 送った号が見つからない（reports/free/sent.log）'); process.exit(1); }
const [y, m, dd] = iss.date.split('-').map(Number);
const label = `${m}/${dd}(${WD[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]})号`;

let html = readFileSync(TPL, 'utf8');
const put = (k, v) => {
  if (!html.includes(k)) { console.error(`🔴 型に ${k} が無い`); process.exit(1); }
  html = html.split(k).join(v);
};
put('<!--ROBOTS-->', d.public ? '<link rel="canonical" href="https://bonvoya.nicomaru.tokyo/opcha.html">' : '<meta name="robots" content="noindex,nofollow">');
put('<!--CHIPS-->', chips);
put('<!--FAQ-->', faq);
put('{{ISSUE}}', iss.date);
put('{{ISSUE_LABEL}}', label);
put('{{SUB_URL}}', JSON.stringify(/^https:\/\/line\.me\//.test(d.sub_url || '') ? d.sub_url : ''));

writeFileSync(OUT, html);
console.log(`  ✓ ${OUT}: ${items.length}件（${cats.map((c) => `${c.name} ${count(c.key)}`).join('・')}）／今週のおでかけ ${label}／${d.public ? '公開（検索に出る）' : 'リンクを知っている人だけ（noindex）'}${d.sub_url ? '／サブトークあり' : ''}`);
