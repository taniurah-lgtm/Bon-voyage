#!/usr/bin/env node
/*
 * ホームページの数字（GoatCounter）を、API で直接読んでまとめる。
 *
 * 使い方: node scripts/gc-stats.mjs                         … 直近7日（今日を含む）
 *         node scripts/gc-stats.mjs 2026-12-01 2026-12-12   … 期間を指定（両端を含む）
 *         node scripts/gc-stats.mjs 2026-11                 … その月まるごと
 *         node scripts/gc-stats.mjs … --raw                 … 行をそのまま JSON で出す
 *
 * 鍵: 作業場所の「ネットワークシークレット」に bonvoya.goatcounter.com 用の
 *     Authorization: Bearer … が入っている（2026-12-12 オーナーが登録。権限は「統計を読む」だけ）。
 *     通信のときに外側で付くので、このスクリプトもリポジトリも鍵を持たない。
 *     🔴 鍵をリポジトリ・環境変数・チャットに書かない。
 *
 * ★2026-12-12 オーナー「goatcounterのapi連携をやりたい」で作った。
 *   それまでは画面のスクショを送ってもらって読んでいた（docs/school-guide-marketing.md の月はじめの数字など）。
 *
 * 数の意味: GoatCounter の「訪問者」。同じ人が続けて見直しても1と数える（ページビューではない）。
 *   ボタン（data-goatcounter-click）の数も同じ数え方。
 *   🔴 Content-Type: application/json を付けないと、API が HTML のエラー画面を返す。
 */
import { execFileSync } from 'node:child_process';

const BASE = 'https://bonvoya.goatcounter.com/api/v0';
const args = process.argv.slice(2);
const RAW = args.includes('--raw');
const dates = args.filter((a) => /^\d{4}-\d{2}(-\d{2})?$/.test(a));

const jst = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(d);
const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
let start;
let end;
if (dates.length === 1 && /^\d{4}-\d{2}$/.test(dates[0])) {
  start = `${dates[0]}-01`;
  end = addDays(addDays(start, 32).slice(0, 8) + '01', -1);
  if (end > jst(new Date())) end = jst(new Date());
} else if (dates.length >= 1) {
  [start, end] = [dates[0], dates[1] || jst(new Date())];
} else {
  end = jst(new Date());
  start = addDays(end, -6);
}

function die(msg) {
  console.error(msg);
  process.exit(1);
}
function api(path, params = {}) {
  const q = new URLSearchParams(params).toString();
  let out;
  try {
    out = execFileSync('curl', ['-sS', '-H', 'Content-Type: application/json', '-H', 'Accept: application/json', `${BASE}${path}${q ? `?${q}` : ''}`], {
      encoding: 'utf8',
      maxBuffer: 64 << 20,
    });
  } catch (e) {
    die(`GoatCounter に届きませんでした: ${e.message.split('\n')[0]}`);
  }
  if (out.trimStart().startsWith('<')) {
    die('GoatCounter が JSON を返しませんでした。鍵（ネットワークシークレット）が入っていないか、権限が足りない可能性があります。');
  }
  const j = JSON.parse(out);
  if (j.error || j.errors) die(`GoatCounter のエラー: ${JSON.stringify(j.error || j.errors)}`);
  return j;
}

// ---- 取得 ----
// 🔴 日付だけ（2026-12-12）を渡すと UTC で区切られ、日本時間の朝9時で切れる（2026-12-12 に気づいた。
//    夜の臨時のおしらせのあとの数字がまるごと抜けていた）。日本時間の 0:00〜23:59 を UTC に直して渡す。
//    「+09:00」の書き方は日の振り分けが合わない（12/12 が 298＋翌日0 と出た）。UTC の時刻（Z）で渡すと 306 で合う。
const range = { start: `${addDays(start, -1)}T15:00:00Z`, end: `${end}T14:59:59Z` };
const total = api('/stats/total', range);
const rows = [];
for (let i = 0; i < 30; i++) {
  const p = { ...range, limit: 100 };
  if (rows.length) p.exclude_paths = rows.map((h) => h.path_id).join(',');
  const j = api('/stats/hits', p);
  rows.push(...j.hits);
  if (!j.more) break;
}
const refs = api('/stats/toprefs', { ...range, limit: 12 }).stats || [];

if (RAW) {
  console.log(JSON.stringify({ start, end, total: total.total, total_events: total.total_events, rows: rows.map(({ stats, ...r }) => r), refs }, null, 2));
  process.exit(0);
}

// ---- まとめ ----
const pages = rows.filter((h) => !h.event);
const events = rows.filter((h) => h.event);
const sum = (a) => a.reduce((n, h) => n + h.count, 0);
const ev = (prefix) => events.filter((h) => h.path.split('｜')[0] === prefix);
const label = (h) => h.path.split('｜').slice(1).join('｜');
const page = (p) => sum(pages.filter((h) => h.path.replace(/\/$/, '') === p));
const out = [];
const line = (s = '') => out.push(s);
const top = (list, n, name = label) =>
  [...list].sort((a, b) => b.count - a.count).slice(0, n).map((h) => `  ${String(h.count).padStart(4)}  ${name(h)}`);

line(`■ ホームページの数字 ${start} 〜 ${end}`);
line(`  ページを見た: ${total.total}  ／ ボタンを押した: ${total.total_events}`);
line(`  日ごと: ${(total.stats || []).map((d) => `${d.day.slice(5).replace('-', '/')} ${d.daily}`).join('・')}`);
line();

line('■ よく見られたページ');
out.push(...top(pages, 12, (h) => h.path));
line();

// 年齢別ページ（号ごと）
const WEEK = /^\/week\/(\d{4}-\d{2}-\d{2})\/(baby|pre|elem)\/?$/;
const issues = {};
for (const h of pages) {
  const m = h.path.match(WEEK);
  if (!m) continue;
  (issues[m[1]] ||= { baby: 0, pre: 0, elem: 0 })[m[2]] += h.count;
}
const issueKeys = Object.keys(issues).sort().reverse();
if (issueKeys.length) {
  line('■ 年齢別ページ（号ごと）  👶 / 🧒 / 🎒 / 計');
  for (const k of issueKeys) {
    const v = issues[k];
    line(`  ${k.slice(5).replace('-', '/')}号  ${v.baby} / ${v.pre} / ${v.elem} / ${v.baby + v.pre + v.elem}`);
  }
  line();
}

// 近場の習い事図鑑
const school = ev('スクール公式');
line('■ 近場の習い事図鑑');
line(`  ページ: ${page('/school.html')}  ／ 教室の公式へのクリック: ${sum(school)}（${school.length}教室）`);
out.push(...top(school, 10));
const schoolOther = ev('スクール');
if (schoolOther.length) line(`  そのほかのボタン: ${schoolOther.map((h) => `${label(h)} ${h.count}`).join('・')}`);
line();

// カフェ
const cafe = [...ev('カフェマップ'), ...ev('カフェ公式'), ...ev('カフェ地図')];
const byShop = {};
for (const h of cafe) byShop[label(h)] = (byShop[label(h)] || 0) + h.count;
line('■ 子連れで入りやすいカフェ');
line(`  ページ: ${page('/cafe.html')}  ／ お店のボタン: ${sum(cafe)}（地図のピン ${sum(ev('カフェマップ'))}・公式 ${sum(ev('カフェ公式'))}・地図 ${sum(ev('カフェ地図'))}）`);
for (const [k, v] of Object.entries(byShop).sort((a, b) => b[1] - a[1]).slice(0, 6)) line(`  ${String(v).padStart(4)}  ${k}`);
line();

// LINE の友だち追加ボタン
const add = ev('LINE追加');
if (add.length) {
  const by = (i) => {
    const m = {};
    for (const h of add) {
      const k = h.path.split('｜')[i] || '?';
      m[k] = (m[k] || 0) + h.count;
    }
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('・');
  };
  line('■ LINEの友だち追加ボタン');
  line(`  押された: ${sum(add)}`);
  line(`  どこから来た人が: ${by(1)}`);
  line(`  どのボタンを: ${by(3)}`);
  line();
}

// 入口（短いURL）
const ENTRY = /^\/(th|ig|f|n)(\/[^/.]*)?\/?$/;
const entries = pages.filter((h) => ENTRY.test(h.path));
if (entries.length) {
  line('■ 入口（プロフィール・チラシのURL）');
  line(`  ${[...entries].sort((a, b) => b.count - a.count).map((h) => `${h.path} ${h.count}`).join('・')}`);
  line();
}

// 催しのカード
const cardKinds = ['公式', '様子', '地図', '行く予定'];
line('■ 年齢別ページ・カレンダーの催しのボタン');
line(`  ${cardKinds.map((k) => `${k} ${sum(ev(k))}`).join('・')}`);
const byEvent = {};
for (const k of cardKinds) for (const h of ev(k)) byEvent[label(h)] = (byEvent[label(h)] || 0) + h.count;
for (const [k, v] of Object.entries(byEvent).sort((a, b) => b[1] - a[1]).slice(0, 8)) line(`  ${String(v).padStart(4)}  ${k}`);
line();

// 紹介元
line('■ どこから来たか（紹介元）');
for (const r of refs.slice(0, 10)) {
  const name = r.name === '' ? '（直接・QR・LINEなどアプリの中）' : r.name;
  line(`  ${String(r.count).padStart(4)}  ${name}`);
}

console.log(out.join('\n'));
