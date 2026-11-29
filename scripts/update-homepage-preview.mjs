#!/usr/bin/env node
/*
 * reports/free/ の最新号を読み、ホームページの「最新号のプレビュー」を書き換える。
 *
 * 使い方: node scripts/update-homepage-preview.mjs <index.htmlのパス> [レポートのパス]
 *   例) node scripts/update-homepage-preview.mjs site/docs/homepage/index.html
 * レポート省略時は reports/free/ の最新日付のファイルを使う。
 *
 * index.html 側の <!-- ISSUE:START --> 〜 <!-- ISSUE:END --> の間だけを差し替える。
 * 変更が無ければ何も書かない(終了コード0・"NO_CHANGE" を出力)。
 *
 * ⚠️ このファイルを動かしている workflow は
 *    .github/workflows/update-homepage-preview.yml で、**rfwmo8 ブランチ**にある。
 *    ここ（homepage 側のブランチ）を直しても、rfwmo8 に反映しないと本番は変わらない。
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const HTML_PATH = process.argv[2];
if (!HTML_PATH) { console.error('使い方: node scripts/update-homepage-preview.mjs <index.html> [report.md]'); process.exit(2); }

// ★「いちばん新しいファイル」ではなく「いちばん最後に配信した号」を使う。
//   下書きを置いた時点でサイトが書き換わっていたため、2026-09-09 は
//   ホームページが LINE より1時間ほど先に今週号を出していた。
//   紙面を最初に受け取るのは読者であるべきなので、配信の記録を通す。
//   記録を書くのは scripts/line_report.sh（送信が200で返ったときだけ）。
function lastSentReport() {
  const log = 'reports/free/sent.log';
  if (!existsSync(log)) {
    console.log('NO_CHANGE（配信の記録 reports/free/sent.log が無いので、何も書き換えない）');
    process.exit(0);
  }
  const rows = readFileSync(log, 'utf8').split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('\t')[1])
    .filter((f) => f && /^reports\/free\/\d{4}-\d{2}-\d{2}\.md$/.test(f))
    .sort();
  if (!rows.length) {
    console.log('NO_CHANGE（配信の記録に号がまだ1件もない）');
    process.exit(0);
  }
  const path = rows[rows.length - 1];
  if (!existsSync(path)) {
    console.log(`NO_CHANGE（配信の記録にある ${path} が見つからない）`);
    process.exit(0);
  }
  return path;
}
// 2026-11-29 オーナー「11/18のみんデパの時の配信をプレビューで表示しましょう。もっとちゃんとLINE画面っぽく」
//   → トップの見本は 11/18号に固定する（毎週は差し替えない）。読者より先に今週号が出ることも、もう無い。
//     別の号に替えるときは、ここの1行を替える（配信済み＝sent.log にある号だけにする）
const SAMPLE = 'reports/free/2026-11-18.md';
const REPORT_PATH = process.argv[3] || (existsSync(SAMPLE) ? SAMPLE : lastSentReport());

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// 全角括弧に寄せ、通信のプレーンテキストをHTML向けに整える
const tidy = (s) => esc(s.trim()).replace(/\(/g, '（').replace(/\)/g, '）');

// 「👶○(...) / 🧒◎ / 🎒◎」→ 「👶 ○　🧒 <b>◎</b>　🎒 <b>◎</b>」
function agesHtml(line) {
  const out = [];
  for (const m of line.matchAll(/(👶|🧒|🎒)\s*([◎○△✕×])/g)) {
    out.push(`${m[1]} ${m[2] === '◎' ? `<b>${m[2]}</b>` : m[2]}`);
  }
  return out.length ? `<div class="ages">${out.join('　')}</div>` : '';
}

function parseReport(text) {
  // 🔴 2026-09-27: 下書きの指示ブロック（<!-- -->）は読者に届いていない。ここでも必ず落とす
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const head = lines.find(l => l.includes('ぼんぼやーじゅ通信')) || '';
  const md = head.match(/(\d{1,2})\s*\/\s*(\d{1,2})\s*[（(]\s*(.)\s*[）)]/);
  const year = (REPORT_PATH.match(/(\d{4})-\d{2}-\d{2}/) || [])[1] || new Date().getFullYear();
  const dateLabel = md ? `${year} / ${md[1]} / ${md[2]}（${md[3]}）号` : `${year} 最新号`;

  // ■見出し ごとに本文をまとめる（━ の区切り以降＝フッターは捨てる）
  const sections = [];
  let cur = null;
  for (const raw of lines) {
    const l = raw.trim();
    if (/^[━─-]{5,}/.test(l)) break;
    if (l.startsWith('■')) { cur = { title: l.replace(/^■\s*/, ''), body: [] }; sections.push(cur); continue; }
    if (cur && l) cur.body.push(l);
  }
  return { dateLabel, sections };
}

// セクション本文を「項目」に割る。
// 行頭の絵文字（🎯 📚 🚒 など）が新しい項目の始まり。
// ★ここが無いと、1つのセクションに2件あるとき本文と年齢目安が融合する。
//   2026-08-19号で「🎯こだわり縁日」と「📚クラシックポップアップ絵本展」が
//   1件に混ざり、年齢目安が「👶○🧒◎🎒◎ 👶○🧒◎🎒◎」と二重に出ていた。
const LEADS_ITEM = (l) =>
  // 絵文字（記号・その他）で始まり、年齢目安の行ではないもの
  /^\p{Extended_Pictographic}/u.test(l) && !/^(👶|🧒|🎒|📍|🔗|⚠)/u.test(l);

function splitItems(body) {
  const groups = [];
  for (const l of body) {
    if (LEADS_ITEM(l) || !groups.length) groups.push([l]);
    else groups[groups.length - 1].push(l);
  }
  return groups.filter((g) => g.length);
}

// 「🎇 西武園ゆうえんち 大夏祭り・花火(7/25土 19:30〜約6分)」＋説明＋年齢行 → item HTML
function itemHtml(body) {
  if (!body.length) return '';
  const first = body[0];
  const sp = first.indexOf(' ');
  const emoji = sp > 0 ? first.slice(0, sp) : '🎈';
  const name = sp > 0 ? first.slice(sp + 1) : first;
  const desc = [], ages = [];
  for (const l of body.slice(1)) {
    if (/^(👶|🧒|🎒)/.test(l)) { ages.push(l); continue; }
    if (/^📍|^🔗|^https?:/.test(l)) continue;   // 地図・URLはホームページでは出さない
    desc.push(l);
  }
  return `          <div class="item">
            <div class="h"><span class="em">${esc(emoji)}</span>${tidy(name)}</div>
            <div class="m">${tidy(desc.join(' '))}</div>
            ${agesHtml(ages.join(' '))}
          </div>`;
}

// 2026-11-29 作り直し: 「こんなふうに届きます」。実際に送った号の本文を、そのまま LINE のトーク画面の形で見せる
//   （上のバー・日付・アイコンと吹き出し・時刻・下の入力欄）。本文の中のホームページのURLは、サイトの中のリンクにする
const ICON = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v3.5"/></svg>',
};
function lineHtml(text) {
  return text.split(/\r?\n/).map((l) => {
    const t = esc(l.replace(/\s+$/, ''));
    return t.replace(/https:\/\/bonvoya\.nicomaru\.tokyo(\/[^\s<]*)?/g, (u, p) => `<a href="${p || '/'}">${u}</a>`);
  }).join('<br>');
}
function buildHtml({ dateLabel, raw }) {
  const body = raw.replace(/^\s+|\s+$/g, '').replace(/\n{3,}/g, '\n\n');
  const sent = sentAt(REPORT_PATH);
  const day = dateLabel.replace(/^\d{4} \/ /, '').replace(/ \/ /g, '/').replace(/号$/, '');
  return `        <figure class="phone" aria-label="${esc(day)}にLINEで届いた号">
          <div class="ph-screen">
            <div class="ln-top" aria-hidden="true"><span class="ln-i">${ICON.back}</span><b>ぼんぼやーじゅ通信</b><span class="ln-i">${ICON.search}</span><span class="ln-i">${ICON.menu}</span></div>
            <div class="ln-body">
              <p class="ln-day"><span>${esc(day)}</span></p>
              <div class="ln-msg">
                <span class="ph-av" aria-hidden="true"></span>
                <div class="ln-bubble">${lineHtml(body)}</div>
                ${sent ? `<span class="ln-time">${esc(sent)}</span>` : ''}
              </div>
            </div>
            <div class="ln-input" aria-hidden="true"><span class="ln-i">${ICON.plus}</span><span class="ln-field">Aa</span><span class="ln-i">${ICON.mic}</span></div>
          </div>
        </figure>`;
}

// 送った時刻（sent.log の3列目・UTC）を、日本時間の「9:01」に
function sentAt(path) {
  try {
    const row = readFileSync('reports/free/sent.log', 'utf8').split(/\r?\n/).map((l) => l.split('\t')).find((c) => c[1] === path);
    if (!row || !row[2]) return '';
    const d = new Date(Date.parse(row[2]) + 9 * 3600e3);
    return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  } catch { return ''; }
}

function sentReports() {
  const log = 'reports/free/sent.log';
  if (!existsSync(log)) return [];
  return readFileSync(log, 'utf8').split(/\r?\n/)
    .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('\t')[1])
    .filter((f) => f && /^reports\/free\/\d{4}-\d{2}-\d{2}\.md$/.test(f) && existsSync(f))
    .sort().reverse();
}
const firstPick = (sections) => {
  const pick = sections.find((s) => /一推し|おすすめ/.test(s.title) && !/室内|雨/.test(s.title));
  return pick ? splitItems(pick.body)[0] : null;
};
const noLeadEmoji = (s) => s.replace(/^\p{Extended_Pictographic}️?\s*/u, '');
const mdOf = (path) => { const m = path.match(/\d{4}-(\d{2})-(\d{2})/); return `${+m[1]}/${+m[2]}`; };

function sideHtml(latestPath, { dateLabel, sections }) {
  // 一推しが見つからない号（形が変わったとき）は、抜き書きの箱ごと出さない
  const first = firstPick(sections);
  const title = first ? noLeadEmoji(first[0]) : '';
  const desc = first ? first.slice(1).filter((l) => !/^(👶|🧒|🎒|📍|🔗|https?:)/u.test(l)).join(' ') : '';
  // 抜き書きは2文まで。歩いた時間の話は入れない（2026-10-21 オーナー: 小金井公園まで歩くのは現実的でない）
  let excerpt = '';
  for (const x of desc.split(/(?<=。)/).map((y) => y.trim()).filter((y) => y && !/歩/.test(y))) {
    if (!excerpt) excerpt = x.length > 95 ? x.slice(0, 94) + '…' : x;
    else if ((excerpt + x).length <= 95) excerpt += x;
    else break;
  }
  const ages = first ? first.slice(1).filter((l) => /^(👶|🧒|🎒)/u.test(l)).join(' ') : '';
  const backs = sentReports().filter((p) => p !== latestPath).slice(0, 5).map((p) => {
    let t = '';
    try { const f = firstPick(parseReport(readFileSync(p, 'utf8')).sections); if (f) t = noLeadEmoji(f[0]); } catch { /* 読めない号は題なしで */ }
    t = t.split(/\s*〜|\s+(?=\d{1,2}\/\d|\d{1,2}:\d{2}|土日)/)[0];
    return { md: mdOf(p), t: t.length > 30 ? t.slice(0, 29) + '…' : t };
  });
  const issueMd = dateLabel.replace(/^\d{4} \/ /, '').replace(/ \/ /g, '/').replace(/号$/, '');
  // 2026-11-29 作り直し: トップの写真に重ねる札（最新号の一推し）。押すと、下の「こんなふうに届きます」へ
  void desc; void excerpt; void backs;
  return `    <a class="pick" href="#sample">
      <span class="tag">最新号 ${esc(issueMd)}・今週の一推し</span>
      <b>${tidy(title || '今週の号')}</b>
      <small><span>${esc(ages)}</span><i>中を見る ↓</i></small>
    </a>`;
}

const report = readFileSync(REPORT_PATH, 'utf8');
const parsed = { ...parseReport(report), raw: report.replace(/<!--[\s\S]*?-->/g, '') };
if (!parsed.sections.length) { console.error(`レポートに ■ セクションがありません: ${REPORT_PATH}`); process.exit(1); }

const html = readFileSync(HTML_PATH, 'utf8');
const START = '<!-- ISSUE:START', END = '<!-- ISSUE:END -->';
const si = html.indexOf(START), ei = html.indexOf(END);
if (si < 0 || ei < 0) { console.error('index.html に ISSUE:START / ISSUE:END マーカーがありません'); process.exit(1); }
const startTagEnd = html.indexOf('-->', si) + 3;

let next = html.slice(0, startTagEnd) + '\n' + buildHtml(parsed) + '\n    ' + html.slice(ei);
// 右の列（ISSUE-SIDE）。目印が無いページ（古い index.html）では何もしない
const SS = '<!-- ISSUE-SIDE:START', SE = '<!-- ISSUE-SIDE:END -->';
const ssi = next.indexOf(SS), sei = next.indexOf(SE);
if (ssi >= 0 && sei > ssi) {
  const sTagEnd = next.indexOf('-->', ssi) + 3;
  next = next.slice(0, sTagEnd) + '\n' + sideHtml(REPORT_PATH, parsed) + '\n    ' + next.slice(sei);
}
if (next === html) { console.log('NO_CHANGE'); process.exit(0); }
writeFileSync(HTML_PATH, next);
console.log(`UPDATED ${HTML_PATH} <- ${REPORT_PATH} (${parsed.dateLabel})`);
