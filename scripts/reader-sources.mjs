#!/usr/bin/env node
/*
 * 新しい読者（LINEの友だち）が、どこから来たかを見る。
 * LINE の友だち数の日ごとの増え方と、ホームページの「友だち追加」ボタンの数（入口つき）を、日付でつき合わせる。
 *
 * 使い方: node scripts/reader-sources.mjs                         … 直近4週（昨日まで）
 *         node scripts/reader-sources.mjs 2026-11-01 2026-12-11   … 期間（両端を含む）
 *         node scripts/reader-sources.mjs 2026-11                 … その月
 *         node scripts/reader-sources.mjs … --daily               … 日ごとの表も出す
 * 必要: LINE_CHANNEL_ACCESS_TOKEN（環境変数）と、GoatCounter の鍵（ネットワークシークレット。scripts/lib/goatcounter.mjs）
 *
 * ★2026-12-12 オーナー「LINEの数の増加と見比べて、どこから来た人が読者になっているかを追いたい」で作った。
 *
 * 読み方の注意（docs/tracking.md「8. 新しい読者はどこから来たか」）
 *   - LINE の数は insight/followers の followers（はじめて友だちになった人の累計。ブロックしても減らない）の前日との差。
 *     今日の分は翌日にならないと出ない（status が ready の日まで）
 *   - ボタンの数は「押した人」。押して登録しなかった人・すでに友だちの人も入るので、**多めに出る**。
 *     だから「ボタンを通らずに友だちになった」は**少なくとも**の数
 *   - 入口は、/th・/ig・/f/… を開いてから7日以内にボタンを押した人だけ分かる（assets/analytics.js）。
 *     それ以外は「直接」で、押したページで見分ける
 *   - ボタンの入口つきの数え方は 2026-10-15 から。それより前は出ない
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { api, allHits, range, jst, addDays, die } from './lib/goatcounter.mjs';

const TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
if (!TOKEN) die('LINE_CHANNEL_ACCESS_TOKEN が未設定です。');

const args = process.argv.slice(2);
const DAILY = args.includes('--daily');
const dates = args.filter((a) => /^\d{4}-\d{2}(-\d{2})?$/.test(a));
const yesterday = addDays(jst(), -1);
let start;
let end;
if (dates.length === 1 && /^\d{4}-\d{2}$/.test(dates[0])) {
  start = `${dates[0]}-01`;
  end = addDays(addDays(start, 32).slice(0, 8) + '01', -1);
} else if (dates.length >= 1) {
  [start, end] = [dates[0], dates[1] || yesterday];
} else {
  end = yesterday;
  start = addDays(end, -27);
}
if (end > yesterday) end = yesterday;
if (start < '2026-10-15') console.error('※ ボタンの入口つきの数え方は 2026-10-15 からです。それより前の日はボタンが0になります。');

// ---- LINE: 日ごとの友だち数 ----
// 🔴 LINE の統計は1時間に呼べる回数に上限がある（2026-12-12、続けて2回まわしたら 429 で止まった）。
//    過ぎた日の数は変わらないので data/line-followers.json に控え、無い日だけ取りに行く。
//    上限に当たったら、そこまでの日で出す（残りは1時間ほどあとに、もう一度まわす）。
const CACHE = 'data/line-followers.json';
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
cache._about ||= 'LINE の友だち数の日ごとの控え（insight/followers。followers＝はじめて友だちになった人の累計・targetedReaches＝届く人数・blocks＝ブロック）。scripts/reader-sources.mjs が書き足す。手で書かない';
let limited = false;
function followers(day) {
  if (cache[day]) return cache[day];
  if (limited) return null;
  const out = execFileSync('curl', ['-sS', '-H', '@-', `https://api.line.me/v2/bot/insight/followers?date=${day.replaceAll('-', '')}`], {
    input: `Authorization: Bearer ${TOKEN}\n`,
    encoding: 'utf8',
  });
  const j = JSON.parse(out);
  if (j.status !== 'ready') {
    if (/rate limit/i.test(j.message || '')) limited = true;
    return null;
  }
  cache[day] = { followers: j.followers, targetedReaches: j.targetedReaches, blocks: j.blocks };
  return cache[day];
}
const saveCache = () => {
  const sorted = Object.fromEntries(Object.entries(cache).sort(([x], [y]) => (x < y ? -1 : 1)));
  writeFileSync(CACHE, `${JSON.stringify(sorted, null, 1)}\n`);
};
// 上限に当たっても、取れた日の分は控える。先に期間の日をぜんぶ取りに行く（新しい日ほど後回し）
const days = [];
for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
[addDays(start, -1), ...days].forEach(followers);
saveCache();
const line = {};
let prev = followers(addDays(start, -1));
if (!prev) die(`${addDays(start, -1)} の友だち数が LINE から取れませんでした${limited ? '（1時間あたりの上限。1時間ほどあとに、もう一度）' : ''}。`);
const first = prev;
let last = prev;
for (const d of days) {
  const f = followers(d);
  if (!f) {
    end = addDays(d, -1);
    break;
  }
  line[d] = { add: f.followers - prev.followers, block: f.blocks - prev.blocks };
  prev = last = f;
}
if (limited) console.error(`※ LINE の統計の上限に当たったので、${end} までで出しています。残りは1時間ほどあとに、もう一度まわしてください。`);
const usedDays = days.filter((d) => d <= end);

// ---- GoatCounter: ボタンと入口 ----
const rows = allHits(start, end);
const perDay = (h) => Object.fromEntries((h.stats || []).map((s) => [s.day, s.daily]));

// ボタンが押されたときの「どこから」を1つに決める
const PAGE = { '/': 'トップ', '/opcha.html': 'オプチャのページ', '/school.html': '習い事図鑑', '/cafe.html': 'カフェ', '/calendar.html': 'カレンダー', '/map.html': 'マップ' };
// /f/<code> の名前（scripts/build-flyer-landings.mjs の VENUES。flyer は最初のチラシの /f）
const CODE = {
  flyer: '最初のチラシ', hand: '手渡しのカード', kraft: 'クラフト紙チラシ', hokenshi: '保健師さんの訪問', rokuto: '多摩六都科学館',
  asupia: 'あすぴあ', kodomo: 'おひさまひろば', seibu: 'せいぶ通り商店会', 'kominkan-n': '花小金井北公民館', 'kominkan-s': '花小金井南公民館',
  library: '図書館', jidokan: '児童館', poster: 'ポスター', clinic: '小児科の待合', en: '園の玄関', youchien: '幼稚園協会の15園',
  cook: '料理教室', takenoko: 'たけのこ公園まつり', sticker: 'お店のステッカー', tag: 'ミニカード',
  chat: '東村山のオプチャ', tanashi: '田無のオプチャ', share: '「友だちに教える」のリンク',
};
const LINK = new Set(['chat', 'tanashi', 'share']);
function source(path) {
  const [, from, page] = path.split('｜');
  if (from === 'th') return ['Threads', ''];
  if (from === 'ig') return ['Instagram', ''];
  if (from && from !== '直接') return [LINK.has(from) ? 'オプチャ・紹介のリンク' : '紙', CODE[from] || from];
  const p = (page || '').replace(/index\.html$/, '');
  if (p.startsWith('/week/')) return ['直接', '通信のページ'];
  return ['直接', PAGE[p] || p || '?'];
}
const KINDS = ['Threads', 'Instagram', '紙', 'オプチャ・紹介のリンク', '直接'];
const btn = {}; // day -> kind -> n
const sub = {}; // kind -> 内訳 -> n
for (const h of rows.filter((r) => r.event && r.path.startsWith('LINE追加｜'))) {
  const [kind, detail] = source(h.path);
  for (const [d, n] of Object.entries(perDay(h))) {
    if (!line[d] || !n) continue;
    ((btn[d] ||= {})[kind] = (btn[d][kind] || 0) + n);
    if (detail) ((sub[kind] ||= {})[detail] = (sub[kind][detail] || 0) + n);
  }
}
// 入口のページを開いた人（/th・/ig・/f/…）
const ENTRY = /^\/(th|ig|f)(\/[^/.]*)?\/?$/;
const entry = {}; // day -> {th, ig, f}
for (const h of rows.filter((r) => !r.event && ENTRY.test(r.path))) {
  const k = h.path.startsWith('/th') ? 'th' : h.path.startsWith('/ig') ? 'ig' : 'f';
  for (const [d, n] of Object.entries(perDay(h))) if (line[d]) ((entry[d] ||= { th: 0, ig: 0, f: 0 })[k] += n);
}
const share = rows.filter((r) => r.event && r.path.startsWith('友だちに教える'));
const shareN = share.reduce((n, h) => n + Object.entries(perDay(h)).filter(([d]) => line[d]).reduce((m, [, v]) => m + v, 0), 0);

// ---- まとめ ----
const sumOf = (ds, f) => ds.reduce((n, d) => n + f(d), 0);
const adds = sumOf(usedDays, (d) => line[d].add);
const blocks = sumOf(usedDays, (d) => line[d].block);
const kindSum = (ds, k) => sumOf(ds, (d) => (btn[d] && btn[d][k]) || 0);
const btnAll = (ds) => KINDS.reduce((n, k) => n + kindSum(ds, k), 0);
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
const pad = (s, n) => String(s).padStart(n);
const out = [];
const p = (s = '') => out.push(s);

p(`■ 新しい読者は、どこから来たか ${md(start)}〜${md(end)}`);
p(`  LINEの友だち: ${first.targetedReaches} → ${last.targetedReaches}（届く人数）`);
p(`  新しく友だちになった: ${adds}人 ／ ブロック: ${blocks}人`);
p();
const NAME = { Threads: 'Threads から来た人', Instagram: 'Instagram から来た人', 紙: 'チラシ・カードのQRから', 'オプチャ・紹介のリンク': 'オプチャ・紹介のリンクから', 直接: '入口の分からない人' };
p(`  ホームページの「友だち追加」ボタンが押された: ${btnAll(usedDays)}`);
for (const k of KINDS) {
  const n = kindSum(usedDays, k);
  if (!n) continue;
  p(`    ${NAME[k]}: ${n}`);
  if (sub[k]) p(`      ${k === '直接' ? '押したページ' : '内わけ'}: ${Object.entries(sub[k]).sort((a, b) => b[1] - a[1]).map(([x, v]) => `${x} ${v}`).join('・')}`);
}
const rest = adds - btnAll(usedDays);
p(`  ボタンを通らずに友だちになった: ${rest > 0 ? `少なくとも ${rest}人` : '0人（ボタンの数のほうが多い）'}`);
p('    （LINEの中で紹介された・アカウント検索・オプチャから直接・紙のLINE用QR など。ホームページを通っていない人）');
if (shareN) p(`  「友だちに教える」が押された: ${shareN}`);
p();

// 週ごと（水〜火＝号の週）
const weeks = [];
for (const d of usedDays) {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  if (!weeks.length || dow === 3) weeks.push([]);
  weeks[weeks.length - 1].push(d);
}
const row = (label, ds) => {
  const e = ds.reduce((a, d) => ({ th: a.th + ((entry[d] && entry[d].th) || 0), ig: a.ig + ((entry[d] && entry[d].ig) || 0), f: a.f + ((entry[d] && entry[d].f) || 0) }), { th: 0, ig: 0, f: 0 });
  return `  ${label.padEnd(12)}${pad(`+${sumOf(ds, (d) => line[d].add)}`, 5)}${pad(btnAll(ds), 7)}   ${KINDS.map((k) => kindSum(ds, k)).join('/').padEnd(16)}${pad(e.th, 6)}${pad(e.ig, 4)}${pad(e.f, 4)}`;
};
p('■ 週ごと（水〜火＝号の週）');
p('  週           友だち  ボタン  Th/IG/紙/リンク/直接   入口: /th /ig /f');
for (const w of weeks) p(row(`${md(w[0])}〜${md(w[w.length - 1])}`, w));
if (DAILY) {
  p();
  p('■ 日ごと');
  p('  日           友だち  ボタン  Th/IG/紙/リンク/直接   入口: /th /ig /f');
  for (const d of usedDays) p(row(`${md(d)}(${'日月火水木金土'[new Date(`${d}T00:00:00Z`).getUTCDay()]})`, [d]));
}
// 友だちが多く増えた日は、その日の紹介元も出す（何があった日かの手がかり）
const spikes = usedDays.filter((d) => line[d].add >= 8);
if (spikes.length) {
  p();
  p('■ 多く増えた日（+8人以上）と、その日の紹介元');
  for (const d of spikes) {
    const refs = (api('/stats/toprefs', { ...range(d, d), limit: 4 }).stats || []).map((r) => `${r.name || '直接・QR・アプリの中'} ${r.count}`);
    const b = btn[d] || {};
    p(`  ${md(d)}(${'日月火水木金土'[new Date(`${d}T00:00:00Z`).getUTCDay()]}) +${line[d].add}  ボタン（Th/IG/紙/リンク/直接）${KINDS.map((k) => b[k] || 0).join('/')}  ← ${refs.join('・')}`);
  }
}
console.log(out.join('\n'));
