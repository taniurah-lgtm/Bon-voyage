#!/usr/bin/env node
/*
 * 月刊誌（両面A4）を組んで、検査する。クリニックやカフェに置いてもらう紙（2026-12-06 オーナー）。
 *   node scripts/make-monthly.mjs 2026-12
 *
 * 入力:
 *   docs/print/monthly/specs/<月>.json      … 載せる催し・カレンダーに入れる短い名前・期間中の催し・今月の3つ
 *   docs/homepage/data/events-public.json   … 日付・年齢の目安（ここに無い催し・PR の催しは載せない）
 *   data/event-geo.json                     … 地図の位置（無いものは spec の geo / geoFrom、それも無ければ地図に出さない）
 *   docs/print/mascot/                      … マスコット（月刊誌のストック。docs/mascots.md）
 * 出力: docs/print/monthly/<月>/
 *   omote.html・ura.html   表・裏
 *   monthly-<月>.pdf       ★刷るのはこれ（A4・両面）
 *   omote.png・ura.png     見た目の確認（2倍）
 *
 * 表: 題字（看板のマスコットに「12月」）・月のカレンダー（マスに番号と短い名前）・期間中ずっと・今月の3つ
 * 裏: 地図（駅と線路の略図に番号）・催しの一覧（日付順・番号）・LINE とカレンダーの QR・発行者
 *
 * 🔒 紙面に作り方・道具・台帳のことを書かない。個人の連絡先は書かない。評価の言葉（おすすめ・人気）を盛らない。
 *    書いていないことは（要確認）。宛先は「小平」。
 * ★書体は bash scripts/setup-fonts.sh（Zen Maru Gothic・Zen Kaku Gothic New・Mochiy Pop One・Kiwi Maru）
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { checkTextOverlap } from './lib/check-layout.mjs';

const month = process.argv[2];
if (!/^\d{4}-\d{2}$/.test(month || '')) { console.error('使い方: node scripts/make-monthly.mjs 2026-12'); process.exit(1); }
const spec = JSON.parse(readFileSync(`docs/print/monthly/specs/${month}.json`, 'utf8'));
const pub = JSON.parse(readFileSync('docs/homepage/data/events-public.json', 'utf8'));
const GEO = existsSync('data/event-geo.json') ? JSON.parse(readFileSync('data/event-geo.json', 'utf8')) : {};
const OUT = `docs/print/monthly/${month}`;
mkdirSync(OUT, { recursive: true });
const [Y, M] = month.split('-').map(Number);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const wd = (iso) => WD[new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).getUTCDay()];
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

// ── 載せてよいか ───────────────────────────────
const byId = new Map(pub.events.map((e) => [e.id, e]));
const problems = [];
const LEAK = /\bE\d{2,3}\b|台帳|巡回|スクリプト|Claude|\.json\b|\.md\b|裏取り|確度/;
const EVAL = /おすすめ|人気の|大人気|最高|ぴったり|子育てしやすい|お得/;
const PHONE = /0[789]0-?\d{4}-?\d{4}|@[a-z0-9.-]+\.[a-z]{2,}/i;
const textCheck = (where, s) => {
  if (LEAK.test(s)) problems.push(`${where}: 作り方の言葉「${s.match(LEAK)[0]}」`);
  if (EVAL.test(s)) problems.push(`${where}: 評価の言葉「${s.match(EVAL)[0]}」`);
  if (PHONE.test(s)) problems.push(`${where}: 個人の連絡先らしきもの`);
};
textCheck('リード', spec.lead || '');

const items = spec.items.map((it) => {
  const e = byId.get(it.id);
  if (!e) { problems.push(`${it.id}: 公開データに無い（公式URLが無いか、日程が仮）`); return null; }
  if (e.pr) problems.push(`${it.id}: PR の催しは載せない`);
  if (!e.url) problems.push(`${it.id}: 公式URLが無い`);
  const dates = (e.dates || []).filter((d) => d && d.startsWith(month));
  if (!dates.length) problems.push(`${it.id}: ${month} の日付が無い`);
  for (const k of ['short', 'name', 'time', 'place', 'cost']) textCheck(`${it.id}.${k}`, it[k] || '');
  let geo = null;
  if (!it.nomap) {
    const g = it.geo ? { lat: it.geo[0], lng: it.geo[1] } : GEO[it.geoFrom || it.id];
    if (g && g.lat) geo = { lat: g.lat, lng: g.lng };
  }
  const t = (it.time || '').match(/(\d{1,2}):(\d{2})/);
  return { ...it, e, dates, geo, sortKey: (dates[0] || '9') + (t ? String(t[1]).padStart(2, '0') + t[2] : '99') };
}).filter(Boolean).sort((a, b) => a.sortKey.localeCompare(b.sortKey));
items.forEach((it, i) => { it.n = i + 1; });

const spans = (spec.spans || []).map((s) => {
  for (const id of s.ids) { const e = byId.get(id); if (!e) problems.push(`${s.key}: ${id} が公開データに無い`); else if (e.pr) problems.push(`${s.key}: PR の催し`); }
  for (const k of ['name', 'place', 'cost', 'time']) textCheck(`${s.key}.${k}`, s[k] || '');
  const g = s.nomap ? null : (s.geo ? { lat: s.geo[0], lng: s.geo[1] } : GEO[s.ids[0]]);
  // 期間（公開データの span の from〜to。複数の催しをまとめたものは、いちばん早い日〜いちばん遅い日）
  const rs = s.ids.map((id) => byId.get(id)?.span).filter((x) => x && x.from && x.to);
  if (!rs.length) problems.push(`${s.key}: 期間（span）が公開データに無い`);
  const from = rs.map((x) => x.from).sort()[0], to = rs.map((x) => x.to).sort().pop();
  return { ...s, from, to, geo: g && g.lat ? { lat: g.lat, lng: g.lng } : null };
});
for (const p of spec.picks || []) { if (!items.some((it) => it.id === p.id)) problems.push(`今月の3つ: ${p.id} が一覧に無い`); textCheck(`今月の3つ ${p.id}`, p.text); }
if (problems.length) { console.error('🔴 載せられないものがあります:\n  ' + problems.join('\n  ')); process.exit(1); }

const ageMarks = (e) => {
  const a = e.ages || {};
  const one = (k, ic) => { const v = a[k] || a.overall || ''; return v && v !== '✕' ? `<span class="ag">${ic}${esc(v)}</span>` : ''; };
  return `<span class="ags">${one('baby', '👶') + one('pre', '🧒') + one('elem', '🎒')}</span>`;
};

// ── 表: カレンダー ─────────────────────────────
const first = new Date(Date.UTC(Y, M - 1, 1));
const days = new Date(Date.UTC(Y, M, 0)).getUTCDate();
const lead = first.getUTCDay();
const cells = [];
for (let i = 0; i < lead; i++) cells.push(null);
for (let d = 1; d <= days; d++) cells.push(d);
while (cells.length % 7) cells.push(null);
const onDay = (d) => { const iso = `${month}-${String(d).padStart(2, '0')}`; return items.filter((it) => it.dates.includes(iso)); };
// 12/6 オーナー「期間中ずっと は、カレンダーの中に帯で入れてしまいましょう」→ 週ごとに、日付の行・帯の行・催しの行の3段
const iso = (d) => `${month}-${String(d).padStart(2, '0')}`;
const COLW = ['17.5%', '13%', '13%', '13%', '13%', '13%', '17.5%'];
const calRows = [];
for (let r = 0; r < cells.length / 7; r++) {
  const wk = cells.slice(r * 7, r * 7 + 7);
  const cls = (d, c) => [!d ? 'out' : '', c === 0 ? 'sun' : c === 6 ? 'sat' : ''].filter(Boolean).join(' ');
  calRows.push(`<tr class="dr">${wk.map((d, c) => `<td class="${cls(d, c)}">${d ? `<span class="dn">${d}</span>` : ''}</td>`).join('')}</tr>`);
  const segs = [];
  for (const sp of spans) {
    const cols = wk.map((d, c) => (d && iso(d) >= sp.from && iso(d) <= sp.to ? c : -1)).filter((c) => c >= 0);
    if (!cols.length) continue;
    const a = cols[0], b = cols[cols.length - 1], n = b - a + 1;
    const end = sp.to.startsWith(month) ? `〜${md(sp.to)}` : `〜${md(sp.to)}`;
    const nm = sp.short || sp.name, bare = nm.replace(/（[^）]*）/g, '');
    const label = n >= 3 ? `${nm}（${end}${sp.time ? '・' + sp.time : ''}）` : n === 2 ? `${bare}（${end}）` : bare;
    segs.push(`<div class="bd b${esc(sp.key)}" style="grid-column:${a + 1}/${b + 2};grid-row:${segs.length + 1}"><i>${esc(sp.key)}</i><span>${esc(label)}</span></div>`);
  }
  if (segs.length) calRows.push(`<tr class="br"><td colspan="7"><div class="bg" style="grid-template-rows:repeat(${segs.length},2.9mm)">${wk.map((d, c) => `<div class="bgc${d ? '' : ' out'}" style="grid-column:${c + 1}"></div>`).join('')}${segs.join('')}</div></td></tr>`);
  calRows.push(`<tr class="ir">${wk.map((d, c) => { const list = d ? onDay(d) : []; return `<td class="${cls(d, c)}">${list.length ? `<ul>${list.map((it) => `<li><i>${it.n}</i>${esc(it.short)}</li>`).join('')}</ul>` : ''}</td>`; }).join('')}</tr>`);
}
const pickHtml = (spec.picks || []).map((p) => {
  const it = items.find((x) => x.id === p.id);
  const ds = it.dates.map((d) => `${md(d)}(${wd(d)})`).join('・');
  return `<div class="pk"><div class="pk-h"><i>${it.n}</i><span class="pk-d">${esc(ds)} ${esc(it.time)}</span></div><b class="pk-n">${esc(it.name)}</b><p>${esc(p.text)}</p><div class="pk-f"><span class="pk-p">${esc(it.place)}</span>${ageMarks(it.e)}</div></div>`;
}).join('');

// ── 裏: 地図（駅と線路の略図） ──────────────────
// 12/6 オーナー「地図はもう少し右側にもひろげて、凡例の方を小さくして、地図を大きめに」→ 東は東伏見まで・幅140mm
const B = spec.map?.bounds || { w: 139.428, e: 139.578, s: 35.697, n: 35.763 };
const MW = 140; // mm
const KX = 90.4, KY = 111.0; // 1度あたりのkm（北緯35.7度）
const MH = +(MW * ((B.n - B.s) * KY) / ((B.e - B.w) * KX)).toFixed(1);
const px = (lng) => +(((lng - B.w) / (B.e - B.w)) * MW).toFixed(2);
const py = (lat) => +(((B.n - lat) / (B.n - B.s)) * MH).toFixed(2);
const ST = {
  花小金井: [35.726182, 139.513224], 小平: [35.737024, 139.488237], 一橋学園: [35.722431, 139.47986], 鷹の台: [35.723453, 139.461202],
  小川: [35.737516, 139.462842], 新小平: [35.730238, 139.471463], 萩山: [35.74083, 139.476998], 青梅街道: [35.730646, 139.476559],
  東大和市: [35.73289, 139.434521], 田無: [35.727814, 139.540378], 東久留米: [35.760251, 139.534085], 久米川: [35.749785, 139.471858],
  東村山: [35.759889, 139.465953], 国分寺: [35.700243, 139.48031], 武蔵小金井: [35.701108, 139.506789], 東小金井: [35.702188, 139.524679],
  東伏見: [35.728702, 139.564236], ひばりヶ丘: [35.75171, 139.54525],
};
// 線路は駅を結んだ略図（駅の位置は確かめたもの。線の曲がりは描かない）
const LINES = [
  { n: '西武新宿線', c: '#4A7FB0', w: 1.1, p: ['東村山', '久米川', '小平', '花小金井', '田無', [35.7287, 139.5642]] },
  { n: '西武拝島線', c: '#4A7FB0', w: 0.8, p: ['小平', '萩山', '小川', '東大和市', [35.7316, 139.405]] },
  { n: '西武国分寺線', c: '#4A7FB0', w: 0.8, p: ['東村山', '小川', '鷹の台', '国分寺'] },
  { n: '西武多摩湖線', c: '#4A7FB0', w: 0.8, p: ['国分寺', '一橋学園', '青梅街道', '萩山', [35.7505, 139.4705]] },
  { n: 'JR中央線', c: '#E07A3F', w: 1.1, p: [[35.6997, 139.44], '国分寺', '武蔵小金井', '東小金井', [35.7023, 139.5433], [35.703, 139.57]] },
  { n: 'JR武蔵野線', c: '#E07A3F', w: 0.6, dash: '1.2 0.8', p: [[35.6997, 139.4656], '新小平', [35.7787, 139.4923]] },
  { n: '西武池袋線', c: '#4A7FB0', w: 0.8, p: [[35.764, 139.522], '東久留米', [35.7517, 139.5453]] },
];
const pt = (p) => (typeof p === 'string' ? ST[p] : p);
const lineSvg = LINES.map((l) => `<polyline points="${l.p.map((q) => { const [la, ln] = pt(q); return `${px(ln)},${py(la)}`; }).join(' ')}" fill="none" stroke="${l.c}" stroke-width="${l.w}" stroke-linecap="round" stroke-linejoin="round"${l.dash ? ` stroke-dasharray="${l.dash}"` : ''} opacity=".75" class="rl ${/^JR/.test(l.n) ? 'jr' : 'sb'}${l.dash ? ' dsh' : ''}"/>`).join('');
// 小金井公園（おおよその広がり）
const park = (() => { const x1 = px(139.505), x2 = px(139.531), y1 = py(35.7215), y2 = py(35.7115); return `<rect x="${x1}" y="${y1}" width="${(x2 - x1).toFixed(2)}" height="${(y2 - y1).toFixed(2)}" rx="2.5" fill="#DCEBD3" class="pkr"/><text x="${((x1 + x2) / 2).toFixed(2)}" y="${(y2 - 1.2).toFixed(2)}" class="pkl" text-anchor="middle">小金井公園</text>`; })();
// 駅名の置き方（近い駅どうしで重ならないように。既定は駅の下のまん中）
const STL = { 新小平: { dx: -1.6, dy: 0.9, a: 'end' }, 青梅街道: { dx: 1.6, dy: 0.9, a: 'start' }, 鷹の台: { dx: -1.6, dy: 0.9, a: 'end' }, 東大和市: { dx: 0, dy: -2.4 }, 田無: { dx: 0, dy: -2.4 }, 萩山: { dx: 1.6, dy: -0.9, a: 'start' } };
const STFS = 2.45;
const obstacles = [];
const stSvg = Object.entries(ST).map(([name, [la, ln]]) => {
  const x = px(ln), y = py(la);
  if (x < 0 || x > MW || y < 0 || y > MH) return '';
  const o = STL[name] || { dx: 0, dy: 3.6 - 0.9 };
  const a = o.a || 'middle', tx = x + o.dx, ty = y + o.dy + 0.9;
  const w = name.length * STFS * 1.0;
  const x1 = a === 'middle' ? tx - w / 2 : a === 'end' ? tx - w : tx;
  obstacles.push({ x1: x - 1.2, x2: x + 1.2, y1: y - 1.2, y2: y + 1.2 }, { x1: x1 - 0.3, x2: x1 + w + 0.3, y1: ty - STFS * 0.85, y2: ty + STFS * 0.2 });
  return `<rect x="${(x - 1).toFixed(2)}" y="${(y - 1).toFixed(2)}" width="2" height="2" rx=".5" fill="#fff" stroke="#3A4A57" stroke-width=".35" class="stm"/><text class="stl" x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="${a}">${name}</text>`;
}).join('');
// 同じ場所の催しは1つの札にまとめる
const groups = [];
for (const it of [...items.filter((x) => x.geo).map((x) => ({ key: String(x.n), geo: x.geo })), ...spans.filter((s) => s.geo).map((s) => ({ key: s.key, geo: s.geo }))]) {
  const g = groups.find((q) => Math.hypot((q.geo.lat - it.geo.lat) * KY, (q.geo.lng - it.geo.lng) * KX) < 0.15);
  if (g) g.keys.push(it.key); else groups.push({ geo: it.geo, keys: [it.key] });
}
const FS = 2.55; // mm（約7.2pt）
const placed = [...obstacles];
const pinSvg = groups.map((g) => {
  const label = g.keys.join('・');
  const w = +(label.length * FS * 0.62 + 2.6).toFixed(2), h = 4.2;
  const x0 = px(g.geo.lng), y0 = py(g.geo.lat);
  const tries = [[0, -3.2]];
  for (let r = 1; r <= 8; r++) for (const [dx, dy] of [[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]]) tries.push([dx * r * 3.2, -3.2 + dy * r * 3.2]);
  let pos = null;
  for (const [dx, dy] of tries) {
    const cx = Math.min(Math.max(x0 + dx, w / 2 + 0.5), MW - w / 2 - 0.5), cy = Math.min(Math.max(y0 + dy, h / 2 + 0.5), MH - h / 2 - 0.5);
    const box = { x1: cx - w / 2 - 0.4, x2: cx + w / 2 + 0.4, y1: cy - h / 2 - 0.4, y2: cy + h / 2 + 0.4 };
    if (!placed.some((b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2))) { pos = { cx, cy, box }; break; }
  }
  if (!pos) pos = { cx: x0, cy: y0 - 3.2, box: { x1: 0, x2: 0, y1: 0, y2: 0 } };
  placed.push(pos.box);
  return `<line x1="${x0}" y1="${y0}" x2="${pos.cx.toFixed(2)}" y2="${pos.cy.toFixed(2)}" stroke="#C8553D" stroke-width=".35" class="pinl"/><circle cx="${x0}" cy="${y0}" r=".8" fill="#C8553D" class="pinc"/>`
    + `<rect x="${(pos.cx - w / 2).toFixed(2)}" y="${(pos.cy - h / 2).toFixed(2)}" width="${w}" height="${h}" rx="${h / 2}" fill="#C8553D" class="pinr"/>`
    + `<text class="pin" x="${pos.cx.toFixed(2)}" y="${(pos.cy + FS * 0.36).toFixed(2)}" text-anchor="middle">${esc(label)}</text>`;
}).join('');
const scaleBar = `<g transform="translate(${(MW - 15).toFixed(1)},${(MH - 3).toFixed(1)})"><line x1="0" y1="0" x2="${(KX * 0 + 11.5).toFixed(1)}" y2="0" stroke="#3A4A57" stroke-width=".4"/><line x1="0" y1="-1" x2="0" y2="0" stroke="#3A4A57" stroke-width=".4"/><line x1="11.5" y1="-1" x2="11.5" y2="0" stroke="#3A4A57" stroke-width=".4"/><text class="stl" x="5.75" y="-1.3" text-anchor="middle">1km</text></g>`;
// 1km の長さ（mm）
const KM = MW / ((B.e - B.w) * KX);
const mapSvg = `<svg class="map" viewBox="0 0 ${MW} ${MH}" width="${MW}mm" height="${MH}mm" xmlns="http://www.w3.org/2000/svg">
  <rect width="${MW}" height="${MH}" fill="#F7F3EA" class="mbg"/>${park}${lineSvg}${stSvg}${pinSvg}
  <g transform="translate(${(MW - KM - 3).toFixed(1)},${(MH - 2.5).toFixed(1)})"><line x1="0" y1="0" x2="${KM.toFixed(2)}" y2="0" stroke="#3A4A57" stroke-width=".4"/><text class="stl" x="${(KM / 2).toFixed(2)}" y="-1.2" text-anchor="middle">1km</text></g>
</svg>`;
void scaleBar;
const noMap = [...items.filter((x) => !x.geo).map((x) => `${x.n} ${x.place}`), ...spans.filter((s) => !s.geo).map((s) => `${s.key} ${s.place}`)];

// ── 裏: 一覧 ──────────────────────────────────
const spanList = spans.map((sp) => `<li class="spn"><i class="k b${esc(sp.key)}">${esc(sp.key)}</i><div><p class="l1"><b>${esc(sp.period)}</b> ${esc(sp.time || '')}　${esc(sp.name)}</p><p class="l2">${esc([sp.place, sp.cost].filter(Boolean).join('・'))}</p></div></li>`).join('');
const listHtml = items.map((it) => {
  const ds = it.dates.map((d) => `${md(d)}(${wd(d)})`).join('・');
  return `<li><i>${it.n}</i><div><p class="l1"><b>${esc(ds)}</b> ${esc(it.time)}　${esc(it.name)}</p><p class="l2">${esc(it.place)}・${esc(it.cost)} ${ageMarks(it.e)}</p></div></li>`;
}).join('');

const asof = spec.asof;
const asofJ = `${Number(asof.slice(5, 7))}月${Number(asof.slice(8, 10))}日`;
const FONTS = `@font-face{font-family:"Emoji";src:local("Noto Color Emoji");}`;
const CSS = `${FONTS}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#ddd}
body{font-family:"Zen Kaku Gothic New","Zen Maru Gothic","Emoji",sans-serif;color:#2A3A47;-webkit-font-smoothing:antialiased}
.page{width:210mm;height:297mm;margin:0 auto;background:#FFFDF7;position:relative;overflow:hidden;padding:8mm 8.5mm;display:flex;flex-direction:column;gap:3mm}
@page{size:A4;margin:0}
@media print{html,body{background:none}.page{margin:0;page-break-after:always}}
h2{font-family:"Zen Maru Gothic",sans-serif;font-weight:900;font-size:12pt;color:#7A5444;letter-spacing:.04em;display:flex;align-items:baseline;gap:2mm}
h2 small{font-family:"Zen Kaku Gothic New",sans-serif;font-weight:500;font-size:7.5pt;color:#6B7A86;letter-spacing:0}
.ag{display:inline-block;font-size:7.5pt;margin-left:.8mm;white-space:nowrap}
/* 表 */
.hd{display:flex;align-items:stretch;gap:3mm;border-bottom:.6mm solid #469197;padding-bottom:2mm}
.hd-t{flex:1;display:flex;flex-direction:column;justify-content:center;gap:1mm}
.to{font-family:"Zen Maru Gothic",sans-serif;font-weight:700;font-size:9.5pt;color:#469197;letter-spacing:.03em}
.brand{font-family:"Kiwi Maru",serif;font-weight:500;font-size:29pt;color:#7A5444;letter-spacing:.03em;line-height:1.15;paint-order:stroke fill;-webkit-text-stroke:.012em currentColor}  /* 12/6 オーナー「この月刊誌は③でよい」＝案内画像の見出しと同じ Kiwi Maru */
.lead{font-size:8.5pt;line-height:1.55;color:#4A5A66}
.badge{position:relative;width:31mm;flex:none}
.badge img{width:31mm;display:block}
.badge .bt{position:absolute;left:30%;top:62%;width:40%;height:20%;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:"Zen Maru Gothic",sans-serif;font-weight:900;color:#7A5444;line-height:1}
.badge .bt b{font-size:12pt;white-space:nowrap}.badge .bt small{font-size:7pt;font-weight:700;margin-top:.3mm}
.cal{display:flex;flex-direction:column;gap:1.2mm}
.cal table{width:100%;border-collapse:collapse;table-layout:fixed}
.cal th{font-family:"Zen Maru Gothic",sans-serif;font-size:8pt;font-weight:900;color:#5C6B77;padding:.6mm 0;background:#F1ECE2}
.cal th.sun{color:#C8553D}.cal th.sat{color:#2F6FA3}
.cal col.we{width:17.5%}.cal col.wd{width:13%}
.cal td{border-left:.25mm solid #E3DACB;border-right:.25mm solid #E3DACB;vertical-align:top;padding:0 1mm;background:#fff;overflow:hidden}
.cal tr.dr td{border-top:.25mm solid #E3DACB;padding-top:.7mm;height:4.6mm}
.cal tr.ir td{border-bottom:.25mm solid #E3DACB;padding-bottom:.9mm;padding-top:.8mm;height:11mm}
.cal tr.br td{padding:0;border-left:.25mm solid #E3DACB;border-right:.25mm solid #E3DACB}
.bg{display:grid;grid-template-columns:${COLW.join(' ')};row-gap:.35mm;position:relative}
.bgc{grid-row:1/-1;border-left:.25mm solid #E3DACB;background:#fff}.bgc:first-child{border-left:0}.bgc.out{background:#F4F0E8}
.bd{position:relative;z-index:1;margin:0 .6mm;display:flex;align-items:center;gap:.8mm;border-radius:1.8mm;padding:0 1.2mm 0 .4mm;font-size:6.5pt;font-weight:700;line-height:1;white-space:nowrap;overflow:hidden;color:#2A3A47}
.bd i{flex:none;font-style:normal;width:2.6mm;height:2.6mm;border-radius:.8mm;display:inline-flex;align-items:center;justify-content:center;color:#fff;font-family:"Zen Maru Gothic",sans-serif;font-weight:900;font-size:6.5pt}
.bd span{overflow:hidden;text-overflow:clip}
.bA{background:#FBE3DC}.bA i,i.k.bA{background:#C8553D}
.bB{background:#DCEFEF}.bB i,i.k.bB{background:#3B8F94}
.bC{background:#E1E6F3}.bC i,i.k.bC{background:#4A5F9E}
.bD{background:#F7EBCB}.bD i,i.k.bD{background:#B2862A}
.bE{background:#E3F0DA}.bE i,i.k.bE{background:#5E8A4E}
.cal td.out{background:#F4F0E8}
.cal td.sun .dn{color:#C8553D}.cal td.sat .dn{color:#2F6FA3}
.dn{display:block;font-family:"Zen Maru Gothic",sans-serif;font-weight:900;font-size:10pt;line-height:1;color:#3A4A57;margin-bottom:.6mm}
.cal ul{list-style:none;display:flex;flex-direction:column;gap:.5mm}
.cal li{display:flex;gap:.6mm;letter-spacing:-.01em;font-size:7pt;line-height:1.2;font-weight:700;color:#2A3A47}
.cal li i,.pk i,.lst li>i{flex:none;font-style:normal;font-family:"Zen Maru Gothic",sans-serif;font-weight:900;display:inline-flex;align-items:center;justify-content:center;border-radius:99px;background:#C8553D;color:#fff}
.cal li i{min-width:3.4mm;height:3.4mm;font-size:6.5pt;padding:0 .5mm;margin-top:.1mm}
.picks .row{display:grid;grid-template-columns:repeat(3,1fr);gap:2.5mm;margin-top:1.2mm}
.pk{background:#fff;border:.35mm solid #EADFD3;border-radius:3mm;padding:2mm 2.4mm;display:flex;flex-direction:column;gap:.8mm}
.pk-h{display:flex;align-items:center;gap:1.2mm}
.pk i{min-width:4.4mm;height:4.4mm;font-size:7.5pt;padding:0 .8mm}
.pk-d{font-family:"Zen Maru Gothic",sans-serif;font-weight:900;font-size:8.5pt;color:#7A5444}
.pk-n{font-size:9pt;line-height:1.35;color:#2A4B67}
.pk p{font-size:7.5pt;line-height:1.55;color:#3A4A57;flex:1}
.pk-f{display:flex;flex-wrap:wrap;align-items:center;gap:.5mm 1mm;font-size:7.5pt;color:#5C6B77;border-top:.25mm dashed #E3DACB;padding-top:.8mm}
.pk-p{margin-right:auto}
/* 裏 */
.mrow{display:flex;gap:3mm;align-items:flex-start}
.map{display:block;border:.35mm solid #D9CFBF;border-radius:2mm;flex:none}
.map .stl{font-family:"Zen Kaku Gothic New",sans-serif;font-size:2.45px;font-weight:700;fill:#3A4A57;paint-order:stroke;stroke:#F7F3EA;stroke-width:.7px}
.map .pkl{font-family:"Zen Maru Gothic",sans-serif;font-size:2.6px;font-weight:700;fill:#5E8A4E}
.map .pin{font-family:"Zen Maru Gothic",sans-serif;font-size:2.55px;font-weight:900;fill:#fff}
.mside{flex:1;min-width:0;display:flex;flex-direction:column;gap:1.4mm;font-size:6.8pt;line-height:1.45;color:#3A4A57}
.mside h2{font-size:10pt}
.mside .lg{display:flex;flex-wrap:wrap;gap:.6mm 2.5mm}
.mside .lg span{display:flex;align-items:center;gap:1.2mm}
.mside .sw{display:inline-block;width:6mm;height:1mm;border-radius:1mm}
.mside ul{list-style:none;display:flex;flex-direction:column;gap:.3mm}
.lst ol{list-style:none;columns:2;column-gap:4mm;margin-top:1.2mm}
.lst li{break-inside:avoid;display:flex;gap:1.3mm;padding:.5mm 0;border-bottom:.2mm solid #EFE8DC}
.lst li>i{min-width:4.4mm;height:4.4mm;font-size:7.5pt;padding:0 .7mm;margin-top:.2mm}
.lst li>i.k{border-radius:1mm}
.lst .l1{font-size:8pt;line-height:1.35;font-weight:700}
.lst .l1 b{font-family:"Zen Maru Gothic",sans-serif;font-weight:900;color:#7A5444}
.ags{white-space:nowrap}
.lst .nm{font-weight:700}
.lst .l2{font-size:7.2pt;line-height:1.35;color:#5C6B77}
.ft{margin-top:auto;display:grid;grid-template-columns:1fr 1fr;gap:3mm}
.qb{display:flex;align-items:center;gap:2mm;background:#fff;border:.35mm solid #EADFD3;border-radius:3mm;padding:1mm 2mm}
.qb img.m{height:16.5mm;width:auto;flex:none}
.qb img.q{width:17mm;height:17mm;flex:none}
.qb p{font-size:7.5pt;line-height:1.5;color:#3A4A57}
.qb p b{display:block;font-family:"Zen Maru Gothic",sans-serif;font-weight:900;font-size:9.5pt;color:#2A4B67;margin-bottom:.4mm}
.colo{font-size:7pt;line-height:1.55;color:#5C6B77;border-top:.25mm solid #E3DACB;padding-top:1.2mm}
`;
const mascot = (n) => `../../mascot/mascot-tanuki-${n}.png`;
const omote = `<div class="page omote">
  <header class="hd">
    <div class="hd-t">
      <p class="to">小平の、赤ちゃん・未就学児・小学生のいるご家庭へ</p>
      <h1 class="brand">ぼんぼやーじゅ通信</h1>
      <p class="lead">${esc(spec.lead)}</p>
    </div>
    <div class="badge"><img src="${mascot('kanban')}" alt=""><span class="bt"><b>${M}月号</b><small>${Y}</small></span></div>
  </header>
  <section class="cal">
    <h2>${M}月のカレンダー<small>数字とA〜Eは、裏の一覧と地図の番号です。帯は期間中ずっと</small></h2>
    <table><colgroup><col class="we"><col class="wd"><col class="wd"><col class="wd"><col class="wd"><col class="wd"><col class="we"></colgroup>
      <tr>${WD.map((w, i) => `<th class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</th>`).join('')}</tr>
      ${calRows.join('\n      ')}
    </table>
  </section>
  <section class="picks"><h2>今月の3つ</h2><div class="row">${pickHtml}</div></section>
</div>`;
const ura = `<div class="page ura">
  <div class="mrow">
    ${mapSvg}
    <div class="mside">
      <h2>地図</h2>
      <p>赤い札の数字とA〜Eは、カレンダーと下の一覧の番号です。駅と線路の略図なので、場所はおおよそです。</p>
      <div class="lg"><span><i class="sw sb" style="background:#4A7FB0"></i>西武線</span><span><i class="sw jr" style="background:#E07A3F"></i>JR線</span></div>
      <div><b>地図にないもの</b><ul>${noMap.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
    </div>
  </div>
  <section class="lst"><h2>${M}月の催し<small>日付の順。👶赤ちゃん 🧒未就学 🎒小学生（◎ぴったり ○だいじょうぶ △ひと工夫）</small></h2><ol>${listHtml}${spanList}</ol></section>
  <div class="ft">
    <div class="qb"><img class="m" src="${mascot('otodoke')}" alt=""><p><b>毎週水曜の朝に、LINEで</b>今週末のおでかけを、赤ちゃん・未就学・小学生の年齢別に。友だち追加で届きます（無料）</p><img class="q" src="../../../homepage/assets/qr/f-clinic.svg" alt=""></div>
    <div class="qb"><img class="q" src="../qr-calendar.svg" alt=""><p><b>カレンダーは毎日更新</b>この紙を刷ったあとに決まった催しや、中止・変更も、ホームページのカレンダーで</p><img class="m" src="${mascot('sumaho')}" alt=""></div>
  </div>
  <p class="colo">${asofJ}時点の情報です。中止・変更があります。お出かけ前に、市や施設の公式ページでご確認ください。（要確認）は、公式の案内に書いていないことです。<br>発行: ぼんぼやーじゅ通信（小平市民活動支援センター あすぴあ 登録団体 第254号）。花小金井に住む親が、市や施設の公式ページで一件ずつ確かめてまとめています。</p>
</div>`;
const doc = (title, body) => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
writeFileSync(`${OUT}/omote.html`, doc(`月刊 ${M}月号（表）`, omote));
writeFileSync(`${OUT}/ura.html`, doc(`月刊 ${M}月号（裏）`, ura));
writeFileSync(`${OUT}/both.html`, doc(`月刊 ${M}月号`, omote + ura));

// ── PDF・検査 ──────────────────────────────────
const { chromium } = await import('playwright').catch(async () => {
  const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
  return import(pathToFileURL(root + '/playwright/index.mjs').href);
});
const browser = await chromium.launch();
const U = (f) => pathToFileURL(resolve(`${OUT}/${f}`)).href;
let ng = false;
for (const [f, png] of [['omote.html', 'omote.png'], ['ura.html', 'ura.png']]) {
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
  await page.goto(U(f), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const r = await page.evaluate(() => {
    const pg = document.querySelector('.page');
    const pr = pg.getBoundingClientRect();
    let maxB = 0, minFont = 99, minTxt = '', boxOver = 0, broken = 0;
    pg.querySelectorAll('*').forEach((e) => {
      const b = e.getBoundingClientRect(); if (b.height > 0) maxB = Math.max(maxB, b.bottom);
      if (e.children.length === 0 && e.textContent.trim() && !(e.closest('svg'))) { const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < minFont) { minFont = fs; minTxt = e.textContent.trim().slice(0, 12); } }
    });
    pg.querySelectorAll('.cal td,.pk,.qb,.bd').forEach((e) => { if (e.scrollHeight - e.clientHeight > 1 || e.scrollWidth - e.clientWidth > 1) { boxOver++; console.log('溢れ', e.className, e.textContent.slice(0, 20)); } });
    pg.querySelectorAll('img').forEach((i) => { if (!i.complete || !i.naturalWidth) broken++; });
    return { over: pg.scrollHeight - pg.clientHeight, gapMm: (pr.bottom - maxB) / (96 / 25.4), minPt: minFont * 0.75, minTxt, boxOver, broken };
  });
  const { hits } = await checkTextOverlap(page);
  const bad = r.over > 1 || r.boxOver || r.broken || hits.length || r.minPt < 6.4;
  if (bad) ng = true;
  console.log(`${bad ? '🔴' : '  '} ${f}  はみ出し ${r.over}px  下の余白 ${r.gapMm.toFixed(1)}mm  いちばん小さい字 ${r.minPt.toFixed(1)}pt「${r.minTxt}」  箱の溢れ ${r.boxOver}  絵の読み込み失敗 ${r.broken}  文字の重なり ${hits.length}`);
  hits.slice(0, 8).forEach((h) => console.error('     ' + h));
  await page.screenshot({ path: `${OUT}/${png}` });
  await page.close();
}
{
  const page = await browser.newPage();
  await page.goto(U('both.html'), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: `${OUT}/monthly-${month}.pdf`, format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  await page.close();
}
// ── リソグラフ用（12/6 オーナー「リソグラフで白黒印刷するものと、白黒印刷したあとにカラー印刷する2枚。両面なので4枚」） ──
// 黒版 … あすぴあのリソグラフ（白黒1色）で刷る。文字・線・QR・地図の線と札のふち・マスコットの線。これだけでも読めるように
// 色版 … 刷った黒の上に、家のプリンターで重ねる。黒は入れない（数字の丸・帯・札・線路の色・マスコットの塗り・見出しの下の線）
//        色は 0.3〜0.45mm 太らせてある（少しずれても白いすき間が出ない）。チラシの重ね刷りと同じ考え方（docs/distribution.md）
// ずれ: チラシで確かめた家のプリンターのずれ（右1mm・下5mm）を既定に。直すときは --dx= --dy=（mm。右・下がプラス）
// 位置合わせ用（-check）: 色版に、黒版の枠（カレンダー・地図・QRの箱・今月の3つの箱）を赤紫の細い線で足したもの。1枚だけ刷って重なりを見る
const numArg = (k, def) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? (parseFloat(a.split('=')[1]) || 0) : def; };
const OV_DX = numArg('dx', 1), OV_DY = numArg('dy', 5);
const RISO = `${OUT}/riso`;
mkdirSync(RISO, { recursive: true });
const risoBody = (html, mode) => html
  .replace(/mascot-tanuki-([a-z]+)\.png/g, `mascot-tanuki-$1-${mode === 'k' ? 'k' : 'ov'}.png`)
  .replace(/<span class="ag">👶/g, '<span class="ag">赤').replace(/<span class="ag">🧒/g, '<span class="ag">未').replace(/<span class="ag">🎒/g, '<span class="ag">小')
  .replace('日付の順。👶赤ちゃん 🧒未就学 🎒小学生', '日付の順。赤＝赤ちゃん 未＝未就学 小＝小学生');
const BANDC = { A: '#FBE3DC', B: '#DCEFEF', C: '#E1E6F3', D: '#F7EBCB', E: '#E3F0DA' };
const KEYC = { A: '#C8553D', B: '#3B8F94', C: '#4A5F9E', D: '#B2862A', E: '#5E8A4E' };
const CSS_K = `
html.k body,html.k .page{background:#fff !important}
html.k .page *{color:#000 !important;box-shadow:none !important;text-shadow:none !important;border-color:#000 !important}
html.k .page *:not(svg):not(svg *){background:transparent !important}
html.k .cal li i,html.k .pk i,html.k .lst li>i{border:.25mm solid #000;line-height:1}
html.k .page .cal .bd{border:0}  /* 12/6 オーナー「帯は黒で囲わなくていい」 */
/* 12/6 オーナー「縦の線は切らなくていい（色を刷るとき、上から帯がかかっても問題ない）」→ 帯の地は抜いて、縦の線は通す。字の後ろだけ白くして読めるように */
html.k .page .cal .bd span,html.k .page .cal .bd i{background:#fff !important}
html.k .page .cal .bd span{padding:0 .4mm}
html.k .bd i{border:.2mm solid #000}
html.k .lst li{border-bottom:.15mm dotted #000}
html.k .pk,html.k .qb{border:.25mm solid #000}
html.k .map .mbg{fill:#fff}
html.k .map .pkr{fill:none;stroke:#000;stroke-width:.25;stroke-dasharray:.8 .6}
html.k .map .stl{fill:#000;stroke:#fff}
html.k .map .pkl{fill:#000;stroke:none}
html.k .map .rl{stroke:#000;opacity:1;stroke-width:.45}
html.k .map .rl.jr{stroke-dasharray:1.6 .9}
html.k .map .rl.dsh{stroke-dasharray:.5 .7}
html.k .map .stm{stroke:#000}
html.k .map .pinr{fill:#fff;stroke:#000;stroke-width:.3}
html.k .map .pin{fill:#000}
html.k .map .pinl{stroke:#000}
html.k .map .pinc{fill:#000}
html.k .sw.sb{background:#000 !important}
html.k .sw.jr{background:repeating-linear-gradient(90deg,#000 0 1.6mm,transparent 1.6mm 2.5mm) !important}
`;
const CSS_OV = (dx, dy, check) => `
html.ov body,html.ov .page{background:#fff !important}
html.ov .page{transform:translate(${dx}mm,${dy}mm)}
html.ov .page *{color:transparent !important;border-color:transparent !important;text-shadow:none !important}
html.ov .page img.q{visibility:hidden}
html.ov .pk,html.ov .qb{background:transparent !important;box-shadow:none !important}
html.ov .cal li i,html.ov .pk i,html.ov .lst li>i{box-shadow:0 0 0 .45mm #C8553D !important}
${Object.keys(KEYC).map((k) => `html.ov .lst li>i.k.b${k}{box-shadow:0 0 0 .45mm ${KEYC[k]} !important}\nhtml.ov .bd.b${k}{box-shadow:0 0 0 .3mm ${BANDC[k]}}\nhtml.ov .bd.b${k} i{box-shadow:0 0 0 .3mm ${KEYC[k]}}`).join('\n')}
html.ov .hd{border-bottom-color:${check ? '#E0007A' : '#469197'} !important}
html.ov .map .stl,html.ov .map .pkl,html.ov .map .pin{fill:transparent;stroke:none}
html.ov .map .stm{fill:none;stroke:none}
html.ov .map .pinr{stroke:#C8553D;stroke-width:.9}
html.ov .map .rl{opacity:1}
${check ? `html.ov .cal table,html.ov .map,html.ov .qb,html.ov .pk{outline:.25mm solid #E0007A;outline-offset:0}` : ''}
`;
const rdoc = (title, body, cls, css) => `<!doctype html><html lang="ja" class="${cls}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}${css}</style></head><body>${body}</body></html>`;
const SIDES = [['omote', '表', omote], ['ura', '裏', ura]];
for (const [side, jp, html] of SIDES) {
  writeFileSync(`${OUT}/${side}-k.html`, rdoc(`月刊 ${M}月号（${jp}・黒版）`, risoBody(html, 'k'), 'k', CSS_K));
  writeFileSync(`${OUT}/${side}-ov.html`, rdoc(`月刊 ${M}月号（${jp}・色版）`, risoBody(html, 'ov'), 'ov', CSS_OV(OV_DX, OV_DY, false)));
  writeFileSync(`${OUT}/${side}-ov-check.html`, rdoc(`月刊 ${M}月号（${jp}・色版・位置合わせ）`, risoBody(html, 'ov'), 'ov', CSS_OV(OV_DX, OV_DY, true)));
  writeFileSync(`${OUT}/${side}-ov-preview.html`, rdoc(`月刊 ${M}月号（${jp}・色版・見本用）`, risoBody(html, 'ov'), 'ov', CSS_OV(0, 0, false)));
}
for (const [side] of SIDES) {
  // 黒版も、はみ出し・文字の重なりを見る（絵文字を文字にしたので幅が変わる）
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
  await page.goto(U(`${side}-k.html`), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => { const pg = document.querySelector('.page'); let bo = 0; pg.querySelectorAll('.cal td,.pk,.qb,.bd').forEach((e) => { if (e.scrollHeight - e.clientHeight > 1 || e.scrollWidth - e.clientWidth > 1) bo++; }); return { o: pg.scrollHeight - pg.clientHeight, bo }; });
  const { hits } = await checkTextOverlap(page);
  const bad = over.o > 1 || over.bo || hits.length;
  if (bad) ng = true;
  console.log(`${bad ? '🔴' : '  '} ${side}-k.html（黒版）  はみ出し ${over.o}px  箱の溢れ ${over.bo}  文字の重なり ${hits.length}`);
  await page.screenshot({ path: `${RISO}/${side}-k.png` });
  await page.goto(U(`${side}-ov-preview.html`), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${RISO}/.${side}-ov.png` });
  await page.close();
  for (const [f, out] of [[`${side}-k.html`, `${side}-1-kuro-riso.pdf`], [`${side}-ov.html`, `${side}-2-iro-kasane.pdf`], [`${side}-ov-check.html`, `${side}-2-iro-kasane-ichiawase.pdf`]]) {
    const pg = await browser.newPage();
    await pg.goto(U(f), { waitUntil: 'networkidle' });
    await pg.evaluate(() => document.fonts.ready);
    await pg.pdf({ path: `${RISO}/${out}`, format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
    await pg.close();
  }
}
await browser.close();
// 重ねた見本（黒版 × 色版。ずれなし）
try {
  execSync(`python3 - <<'PY'
from PIL import Image, ImageChops
for s in ['omote', 'ura']:
    k = Image.open('${RISO}/' + s + '-k.png').convert('RGB'); o = Image.open('${RISO}/.' + s + '-ov.png').convert('RGB')
    ImageChops.multiply(o, k).save('${RISO}/' + s + '-kasane-mihon.png')
PY`, { stdio: 'inherit', shell: '/bin/bash' });
  for (const s of ['omote', 'ura']) rmSync(`${RISO}/.${s}-ov.png`, { force: true });
} catch { console.log('  （重ねた見本は作れなかった。Pillow が要る）'); }
console.log(`  ✓ ${RISO}/ 表・裏の 黒版（リソ）と色版（家のプリンターで重ねる）の4枚＋位置合わせ用2枚（色版のずれ 右${OV_DX}mm・下${OV_DY}mm）`);
console.log(`  ✓ ${OUT}/monthly-${month}.pdf（${items.length}件・期間中 ${spans.length}件・地図 ${groups.length}か所）`);
if (ng) process.exit(1);
