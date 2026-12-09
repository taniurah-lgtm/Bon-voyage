#!/usr/bin/env node
/*
 * 号ごとの「年齢別ページ」を作る（2026-09-30号から）。
 *   node scripts/build-weekly.mjs
 *
 * LINEの本文は「今週の一推し」と、年齢別ページへのリンク3本だけにする。
 * 中身（公式リンク・地図つきの全件）はこのページに置く。
 *
 * 入力:
 *   reports/free/web/YYYY-MM-DD.json … その号に載せるイベント（台帳ID）と、ひとこと
 *   docs/homepage/data/events-public.json … 台帳から作った公開データ（build-calendar.mjs が先に作る）
 *   reports/free/sent.log … **送った号だけ**を公開する
 *   data/sponsors.json … 協賛（無ければ出さない）
 * 出力:
 *   docs/homepage/week/YYYY-MM-DD/index.html        … 年齢別と同じ中身（赤ちゃんのタブから）
 *   docs/homepage/week/YYYY-MM-DD/{baby,pre,elem}/  … 年齢別
 *
 * 🔴 公開するのは **"ready": true の号か、送った号（sent.log）だけ。**
 *    2026-09-27 オーナー決定で、ページはLINEの1時間前（準備Routineの push）に出す。
 *    ホームページ・カレンダー・サイトマップからは辿れない（2026-09-09 の「ホームページが先に読める」は起きない）。
 *    ホームページの「最新号のプレビュー」は、これまでどおり sent.log で切り替わる。
 *
 * 🔒 ページにもURLにも、計測の仕組みを書かない。/week/日付/baby は「赤ちゃん向けのページ」であって、
 *    計測用のコードではない（見る人にとって意味のある名前にしてある）。
 *
 * 入力の形（reports/free/web/2026-10-07.json）:
 *   {
 *     "date": "2026-10-07",
 *     "pick": "E105",                                   // 今週の一推し（items の中の1件）
 *     "items": [ { "id": "E105", "note": "ひとこと" }, ... ],   // 今週末・連休
 *     "ahead": [ { "id": "E111", "note": "締切10/5" }, ... ]    // 先取り・締切
 *   }
 *   協賛（紹介型・1回3,000円）の催しには "pr": "お店の名前" を足す → カードの頭に「PR　〇〇のご協賛で掲載」。
 *   1号に1件まで・一推しにはしない（docs/sponsor-plan.md §14。消費者庁のステマ規制の運用基準に合わせて、頭に・周りと同じ大きさで）
 *   🔴 協賛は LINE の本文（reports/free/<日付>.md）に載せない。これから送る号で見つけたらビルドを止める（2026-10-28）
 *   各ページは、台帳の年齢の目安（◎○）で自動で絞る。一推しをいちばん上に、あとは日付順（同じ日は◎を先に）。
 */
import { navSub } from './lib/nav.mjs';
import { INVITE_CSS, inviteCard, latestIssue } from './lib/line-invite.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { esc } from './lib/gate.mjs';
import { GOING, goKey, GOING_MIN } from './lib/going.mjs';

// 🆕 2026-12-05 オーナー「年齢別の各イベントに『行く予定』ボタンを」（12/9号から）。
//    data/going.json: { "url": "https://script.google.com/macros/s/…/exec", "from": "2026-12-09" }
//    url が空なら、ボタンは出さない（数を数える先は scripts/gas/going-counter.gs）。
//    鍵は台帳IDから作る12文字（ページに台帳IDを出さない）。同じ催しは号をまたいで同じ鍵＝数が続く
const goingOn = (date) => Boolean(GOING.url) && date >= (GOING.from || '9999-12-31');
// 手を上げるホンドタヌキの親子（ぼんぼやのマスコット。2026-12-05 オーナーが Gemini で描いたもの。原画 docs/homepage/assets/brand/mascot-tanuki-hai-512.png。
// ボタン用は 78px（26px の3倍。いまは 30px で表示）。同じ画像なので、ページで1回だけ読まれる）
const GO_ICON = '<img src="/assets/brand/mascot-tanuki-go.png" width="26" height="26" alt="" decoding="async">';

const SRC_DIR = 'reports/free/web';
const OUT_DIR = 'docs/homepage/week';
const SITE = 'https://bonvoya.nicomaru.tokyo';

const AGES = [
  { key: 'baby', icon: '👶', tab: '赤ちゃん', label: '赤ちゃん連れ', long: '赤ちゃん（0〜2歳）連れのご家庭へ' },
  { key: 'pre', icon: '🧒', tab: '未就学', label: '未就学の子', long: '未就学の子（3〜6歳）のいるご家庭へ' },
  { key: 'elem', icon: '🎒', tab: '小学生', label: '小学生', long: '小学生のいるご家庭へ' },
];
const WD = ['日', '月', '火', '水', '木', '金', '土'];

// --- 送った号だけ ---
const sent = new Set(
  existsSync('reports/free/sent.log')
    ? readFileSync('reports/free/sent.log', 'utf8').split('\n').map((l) => l.split(/\s+/)[0]).filter(Boolean)
    : []
);

const pub = JSON.parse(readFileSync('docs/homepage/data/events-public.json', 'utf8'));
const byId = new Map(pub.events.map((e) => [e.id, e]));
const sponsors = existsSync('data/sponsors.json') ? JSON.parse(readFileSync('data/sponsors.json', 'utf8')) : [];
// 公園の催しに添える「買い出しのお店」（2026-10-08 オーナー: チラシを置いてくれたお店。店主の了解済み）
//   data/picnic.json: [{ parks: ["小金井公園"], name, spot, hours, instagram, closedWeekdays: [0..6] | null }]
//   🔴 instagram が空・休みの曜日が分からない（null）あいだは出さない。催しの日に閉まっている店へ行かせない
// 🆕 2026-11-11 子連れで入りやすいカフェ（「雨の日の寄り道」）。web の "cafes": ["id", …]（2軒まで）で出す。中身は data/cafes.json（公式に書いてあることだけ）
const cafeData = existsSync('data/cafes.json') ? (JSON.parse(readFileSync('data/cafes.json', 'utf8')).cafes || []) : [];
const picnic = existsSync('data/picnic.json') ? JSON.parse(readFileSync('data/picnic.json', 'utf8')) : [];
// 📷 インスタの「その時の様子」（2026-10-10 オーナー指示）
//   web/<日付>.json の item に "insta": [{ "url": "https://www.instagram.com/p/…/", "when": "2025-10", "by": "アカウント名" }]（2件まで）
//   ボタンは「3か月前の様子」「昨年10月の様子」と、いつの投稿かをはっきり書く（今年と中身が違うことがあるので「雰囲気」でごまかさない）。
//   写真は取り込まない（リンクだけ）。日時・料金は公式から書くので、インスタは様子を見るためだけ
let ISSUE = '';
const INSTA_URL = /^https:\/\/www\.instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:p|reel)\/[A-Za-z0-9_-]+\/?/;
function instaLabel(when) {
  const [iy, im] = ISSUE.split('-').map(Number);
  const [y, m] = when.split('-').map(Number);
  const diff = (iy - y) * 12 + (im - m);
  if (diff <= 0) return '最近の様子';
  if (iy === y) return `${diff}か月前の様子`;
  if (iy - y === 1) return `昨年${m}月の様子`;
  return `${y}年${m}月の様子`;
}
// 2026-10-10: インスタだけでなく、主催の「開催しました」報告ページや、催しを訪ねた記事にも付けられるようにした
//   （津田塾祭は大学の報告ページとガクユニの訪問記があった）。インスタ以外は "by" にサイト名（例「津田塾大学」）を書く
const WEB_URL = /^https:\/\/[^\s"'<>]+$/;
const isInsta = (u) => /^https:\/\/www\.instagram\.com\//.test(u || '');
const sceneOk = (x) => x && /^\d{4}-\d{2}$/.test(x.when || '') && (isInsta(x.url)
  ? INSTA_URL.test(x.url) && /^[A-Za-z0-9._]{1,30}$/.test(x.by || '')
  : WEB_URL.test(x.url || '') && /^[^<>]{1,20}$/.test(x.by || '') && !LEAK.test(x.by));
const okInsta = (it) => (Array.isArray(it.insta) ? it.insta : []).slice(0, 2).filter(sceneOk);
// インスタは追跡用のパラメータ（igsh・mdxt など）を落とす。何枚目の写真か（img_index）だけは残す（選んだ写真が開くように）
const sceneHref = (x) => {
  if (!isInsta(x.url)) return x.url;
  const base = x.url.match(INSTA_URL)[0].replace(/\/?$/, '/');
  const n = (x.url.match(/[?&]img_index=(\d{1,2})/) || [])[1];
  return n ? `${base}?img_index=${n}` : base;
};
const isYoutube = (u) => /^https:\/\/(www\.youtube\.com|youtu\.be)\//.test(u || '');
const sceneBy = (x) => (isInsta(x.url) ? `Instagram @${x.by}` : isYoutube(x.url) ? `${x.by}のYouTube` : `${x.by}のページ`);
function instaProblems(it) {
  const list = it.insta || [];
  if (!Array.isArray(list)) return [`${it.id} の insta は [ ] で書く`];
  const out = [];
  if (list.length > 2) out.push(`${it.id} の insta は2件まで`);
  for (const x of list) {
    if (!x) { out.push(`${it.id} の insta に空の行がある`); continue; }
    if (!/^\d{4}-\d{2}$/.test(x.when || '')) out.push(`${it.id} の insta に様子の年月（"when": "2025-10"）が無い`);
    if (isInsta(x.url)) {
      if (!INSTA_URL.test(x.url)) out.push(`${it.id} の insta の URL が投稿の形（instagram.com/p/… か /reel/…）になっていない: ${x.url}`);
      if (!/^[A-Za-z0-9._]{1,30}$/.test(x.by || '')) out.push(`${it.id} の insta に投稿したアカウント名（"by"）が無い・形が違う`);
    } else {
      if (!WEB_URL.test(x.url || '')) out.push(`${it.id} の insta の URL が https で始まっていない: ${x.url}`);
      if (!/^[^<>]{1,20}$/.test(x.by || '') || LEAK.test(x.by || '')) out.push(`${it.id} の insta にサイト名（"by"・20字まで）が無い`);
    }
  }
  return out;
}

function picnicFor(ev) {
  const where = `${ev.name} ${ev.place || ''} ${ev.mapq || ''}`;
  const days = (ev.dates || []).map((d) => new Date(d + 'T00:00:00Z').getUTCDay());
  return picnic.find((p) => p.instagram && Array.isArray(p.closedWeekdays)
    && p.parks.some((k) => where.includes(k))
    && (!days.length || days.some((w) => !p.closedWeekdays.includes(w))));
}

// 🔒 ひとことに内部の話が混ざっていたら止める（台帳ID・仕組み・ファイル名）
const LEAK = /\bE\d{2,3}\b|台帳|巡回|スクリプト|Routine|Claude|GoatCounter|\/f\/|\.md\b|\.json\b|裏取り|確度/;

const mapUrl = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const rank = (m) => ({ '◎': 0, '○': 1 }[m] ?? 9);
// 会期もの（〜11/8 など）。公開データでは dates に初日だけが入っている
const isPeriod = (ev) => !!(ev.span && ev.span.to) && ev.span.to > ((ev.dates || []).slice().sort().pop() || '');
// 並べる日は、左の日付の札と同じにする: 開催日のあるもの（初日 → 最終日の早い順）→ 会期もの（終わりの早い順）→ 日付の無いもの
const dayKey = (ev) => {
  if (isPeriod(ev)) return `1${ev.span.to}`;
  const ds = (ev.dates || []).slice().sort();
  return ds.length ? `0${ds[0]}${ds[ds.length - 1]}` : '2';
};
const startKey = (ev) => (ev.start ? ev.start.padStart(5, '0') : '99:99');
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// --- カレンダー登録（2026-10-04 オーナー指示: 10/7号から「公式・地図」に加えてカレンダー登録も） ---
// Android・パソコン → Googleカレンダーの登録画面。iPhone → .ics を開くと標準のカレンダーに入る。
// 🔴 時刻が分からないものは終日にする。終わりの時刻が無いものは「開始と同じ時刻」にして、長さを推測しない。
const ymd = (iso) => iso.replace(/-/g, '');
const nextDay = (iso) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
const hhmm = (t) => (t || '').replace(':', '').padStart(4, '0') + '00';
function calData(ev) {
  const ds = (ev.dates || []).slice().sort();
  if (!ds.length) return null; // 会期もの・日付の無いものは出さない
  const timed = ds.length === 1 && ev.start && !ev.timeUncertain;
  const details = [ev.when, ev.url ? `公式: ${ev.url}` : '', ev.mapq ? `地図: ${mapUrl(ev.mapq)}` : '',
    'おでかけの前に、公式サイトで最新の情報をご確認ください。', `ぼんぼやーじゅ通信 ${SITE}/`].filter(Boolean).join('\n');
  return {
    title: ev.name, place: (ev.place || '').split(/\s*[—–]\s*/)[0].trim(), details, timed,
    from: timed ? `${ymd(ds[0])}T${hhmm(ev.start)}` : ymd(ds[0]),
    to: timed ? `${ymd(ds[0])}T${hhmm(ev.end || ev.start)}` : ymd(nextDay(ds[ds.length - 1])),
    startMin: timed ? Number(ev.start.split(':')[0]) * 60 + Number(ev.start.split(':')[1]) : 0,
  };
}
const googleCal = (c) => 'https://calendar.google.com/calendar/render?action=TEMPLATE'
  + `&text=${encodeURIComponent(c.title)}&dates=${c.from}/${c.to}`
  + (c.timed ? '&ctz=Asia/Tokyo' : '')
  + `&details=${encodeURIComponent(c.details)}` + (c.place ? `&location=${encodeURIComponent(c.place)}` : '');
// iCalendar は1行75バイトまで（日本語は文字の途中で切らない）
function fold(line) {
  const out = []; let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 73) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur); return out.join('\r\n');
}
const icsEsc = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
function icsText(c, uid) {
  const dt = (k, v) => c.timed ? `${k};TZID=Asia/Tokyo:${v}` : `${k};VALUE=DATE:${v}`;
  // 前日の18:00に知らせる（開始からさかのぼる分数）
  const before = c.timed ? c.startMin + 6 * 60 : 6 * 60;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//bonvoya//weekly//JA', 'CALSCALE:GREGORIAN',
    'BEGIN:VTIMEZONE', 'TZID:Asia/Tokyo', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'TZNAME:JST', 'END:STANDARD', 'END:VTIMEZONE',
    'BEGIN:VEVENT', `UID:${uid}@bonvoya.nicomaru.tokyo`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    dt('DTSTART', c.from), dt('DTEND', c.to), `SUMMARY:${icsEsc(c.title)}`,
    c.place ? `LOCATION:${icsEsc(c.place)}` : '', `DESCRIPTION:${icsEsc(c.details)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(c.title)}`, `TRIGGER:-PT${before}M`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].filter(Boolean);
  return lines.map(fold).join('\r\n') + '\r\n';
}
let CAL = new Map(); // 号ごとに作り直す: 台帳ID → { google, ics }

// --- 見た目（2026-09-27 オーナー指示: 30代のお母さんに刺さる、雑誌のような落ち着いたページに） ---
const WDJ = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const ICON = {
  when: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  where: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10" r="2.3"/></svg>',
  cost: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M9 8l3 4 3-4M9 13h6M9 16h6M12 12v6"/></svg>',
  who: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6"/></svg>',
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/></svg>',
  out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M18 14v4a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18V7.5A1.5 1.5 0 0 1 5.5 6H10"/></svg>',
};
const AGE_SHORT = { baby: '赤ちゃん', pre: '未就学', elem: '小学生' };
const markClass = (m) => ({ '◎': 'm-best', '○': 'm-ok', '△': 'm-maybe' }[m] || 'm-no');

// 日付の札（左の大きい数字）。複数日は「10/3–4」、長い会期は「〜12/27」
//   ★会期ものに初日を出すと、号より前に始まったもの（10/14号の「10/6 TUE」）が、過ぎた催しに見える。終わりの日を出す
function dateChip(ev, extra = '') {
  const ds = (ev.dates || []).slice().sort();
  const fmt = (iso) => { const [, m, d] = iso.split('-').map(Number); return { m, d, w: WDJ[new Date(iso + 'T00:00:00Z').getUTCDay()] }; };
  if (isPeriod(ev)) { const b = fmt(ev.span.to); return `<div class="chip"><span class="md"><small>〜</small>${b.m}/${b.d}</span><span class="wd">UNTIL</span>${extra}</div>`; }
  if (ds.length) {
    const a = fmt(ds[0]);
    if (ds.length === 1) return `<div class="chip"><span class="md">${a.m}/${a.d}</span><span class="wd">${a.w}</span>${extra}</div>`;
    const b = fmt(ds[ds.length - 1]);
    // 月をまたぐとき（11/22–12/20）は札の幅に入らず、となりの題名に重なっていた。終わりの日を次の行に送る（2026-11-11）
    const tail = b.m === a.m ? `<small>–${b.d}</small>` : `<small style="display:block">–${b.m}/${b.d}</small>`;
    return `<div class="chip"><span class="md">${a.m}/${a.d}${tail}</span><span class="wd">${ds.length}DAYS</span>${extra}</div>`;
  }
  return `<div class="chip"><span class="md">—</span><span class="wd">OPEN</span>${extra}</div>`;
}

// 行く予定（2026-12-05）。日付の札の下の空いているところに置く（12/6 オーナー「そこじゃなくて、ここ（日付の下）にしたら？『行く予定』みたいな言葉もあると良い」）
const goBtn = (ev) => `<button type="button" class="go" data-k="${goKey(ev.id)}" data-n="${esc(ev.name)}" aria-pressed="false" title="行く予定" data-goatcounter-click="${esc('行く予定｜' + ev.name)}"><span class="goi">${GO_ICON}</span><span class="gol">行く予定</span><span class="gon" aria-hidden="true"></span></button>`;

// 🆕 2026-12-09 オーナー「今週のおでかけの上に、左に行く予定ボタン、右に LINE の画像と同じ説明を。ページが長くならないよう、細く小さく」
//    ボタンの絵は見本（押せない）。文は 12/9 の案内画像（docs/print/line/going-2026-12-09.html）のとおり
const GO_LEGEND = `<div class="golegend"><span class="gl-btn" aria-hidden="true"><span class="goi">${GO_ICON}</span><span class="gol">行く予定</span></span><ol class="gl-list" aria-label="「行く予定」ボタンの使い方"><li><b>行きたい催しの、日付の下のボタンを押すだけ</b><span>もう一度押すと、取り消せます</span></li><li><b>名前も連絡先も、いりません</b><span>数えるのは、押された数だけです</span></li><li><b>3人以上になると、ボタンに人数が出ます</b><span>「ほかの家族も行くんだ」の目安に</span></li></ol></div>`;

function card(item, ev, { pick = false, age = '' } = {}) {
  const a = ev.ages || {};
  const ages = AGES.map((g) => `<span class="age ${markClass(a[g.key])}" title="${AGE_SHORT[g.key]}">${g.icon}<b>${esc(a[g.key] || '？')}</b></span>`).join('');
  const rokuto = /多摩六都/.test(`${ev.name}${ev.place}`);
  // 🆕 2026-11-04 オーナー: 年齢別のページに差をつける。同じ催しでも、ひとことを年齢ごとに書き分けてよい
  //    web の item に "notes": {"baby": "…", "pre": "…", "elem": "…"}（無い年齢は "note" を使う）
  const note = (item.notes && age && item.notes[age]) || item.note || ev.kidsNote || '';
  const cal = CAL.get(ev.id);
  const pic = picnicFor(ev);
  return `
  <article class="card${pick ? ' pick' : ''}">
    ${pick ? '<p class="ribbon"><span>PICK UP</span>今週の一推し</p>' : ''}
    ${item.pr ? `<p class="ribbon pr"><span>PR</span>${esc(item.pr)}のご協賛で掲載</p>` : ''}
    <div class="row">
      ${dateChip(ev, goingOn(ISSUE) ? goBtn(ev) : '')}
      <div class="body">
        <h3>${esc(ev.name)}</h3>
        <ul class="facts">
          <li>${ICON.when}<span>${esc(ev.when || '')}</span></li>
          ${ev.place ? `<li>${ICON.where}<span>${esc(ev.place)}</span></li>` : ''}
          ${ev.cost ? `<li>${ICON.cost}<span>${esc(ev.cost)}</span></li>` : ''}
          ${ev.target ? `<li>${ICON.who}<span>${esc(ev.target)}</span></li>` : ''}
        </ul>
      </div>
    </div>
    ${note ? `<p class="note">${esc(note)}</p>` : ''}
    ${Array.isArray(item.photos) && item.photos.length ? `<div class="photos">${item.photos.map((ph) => `<img src="${esc(ph.src)}" alt="${esc(ph.alt)}" loading="lazy" decoding="async">`).join('')}</div>` : ''}
    ${pic ? `<p class="picnic">🥐 お昼は、${esc(pic.spot)}の「${esc(pic.name)}」で買ってピクニックも（${esc(pic.hours)}）。予約はお店のInstagram（<a href="https://www.instagram.com/${esc(pic.instagram)}/" target="_blank" rel="noopener" data-goatcounter-click="${esc('ピクニック｜' + pic.name)}">@${esc(pic.instagram)}</a>）へ。<small>通信のチラシを置いてくださっているお店です。</small></p>` : ''}
    ${okInsta(item).length ? `<div class="insta">${okInsta(item).map((x) => `<a href="${esc(sceneHref(x))}" target="_blank" rel="noopener" data-goatcounter-click="${esc('様子｜' + ev.name)}"><span class="ig">📷 ${esc(instaLabel(x.when))}</span><small>${esc(sceneBy(x))}</small></a>`).join('')}</div>` : ''}
    <div class="foot">
      <div class="ages">${ages}</div>
      <div class="acts">
        ${ev.url ? `<a class="btn ghost" href="${esc(ev.url)}" target="_blank" rel="noopener" data-goatcounter-click="${esc('公式｜' + ev.name)}">公式</a>` : ''}
        ${cal ? `<button type="button" class="btn ghost cal" aria-label="カレンダーに登録" aria-expanded="false" data-goatcounter-click="${esc('カレンダー｜' + ev.name)}">${ICON.cal}登録</button>` : ''}
        ${ev.mapq ? `<a class="btn solid" href="${esc(mapUrl(ev.mapq))}" target="_blank" rel="noopener" data-goatcounter-click="${esc('地図｜' + ev.name)}">地図</a>` : ''}
      </div>
    </div>
    ${cal ? `<div class="calmenu" hidden>
      <a class="cm cm-ics" href="${esc(cal.ics)}" data-goatcounter-click="${esc('カレンダー(iPhone)｜' + ev.name)}"><span class="cm-dev">iPhone</span>のカレンダーに入れる</a>
      <a class="cm" href="${esc(cal.google)}" target="_blank" rel="noopener" data-goatcounter-click="${esc('カレンダー(Google)｜' + ev.name)}">Googleカレンダーに入れる</a>
      <button type="button" class="cm cm-copy" data-copy="${esc(cal.copy)}" data-goatcounter-click="${esc('カレンダー(コピー)｜' + ev.name)}">TimeTreeなどに貼る（予定をコピー）</button>
      <p class="cm-hint" hidden></p>
    </div>` : ''}
    ${rokuto ? '<p class="fine">※最新の情報は多摩六都科学館ウェブサイトでご確認ください。</p>' : ''}
  </article>`;
}

// 協賛（2026-09-27 オーナー決定: A案＝ロゴ入りのカード）
// data/sponsors.json: [{ "name": "…", "url": "…", "note": "ひとこと", "logo": "/assets/sponsors/xxx.png", "color": "#C9755B" }]
//   logo が無ければ、頭文字の丸いマーク（color で色を変えられる）
function sponsorBlock() {
  if (!Array.isArray(sponsors) || !sponsors.length) return '';
  const cards = sponsors.map((s) => {
    const mark = s.logo
      ? `<img src="${esc(s.logo)}" alt="" loading="lazy">`
      : `<span class="mono" style="${s.color ? `background:${esc(s.color)}` : ''}">${esc([...String(s.name)][0] || '')}</span>`;
    const inner = `<span class="logo">${mark}</span><span class="txt"><b>${esc(s.name)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</span>`;
    return s.url
      ? `<a class="sp" href="${esc(s.url)}" target="_blank" rel="noopener sponsored">${inner}</a>`
      : `<div class="sp">${inner}</div>`;
  }).join('');
  return `
  <section class="sponsors">
    <p class="kicker">SUPPORTED BY</p>
    <p class="sp-lead">この通信は、次の方々のご協賛で運営しています。</p>
    <div class="sp-grid">${cards}</div>
  </section>`;
}

const page = ({ title, desc, path, head, body }) => `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}${path}">
<meta property="og:type" content="article">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}/assets/hero-park.jpg">
<meta property="og:locale" content="ja_JP">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jost:wght@400;500&family=Zen+Maru+Gothic:wght@500;700&display=swap">
<link rel="stylesheet" href="/assets/bv-tokens.css">
<link rel="stylesheet" href="/assets/bv-nav.css">
<script src="/assets/analytics.js" defer></script>
<style>
  :root {
    --w-bg:#FAF6F0; --w-card:#FFFFFF; --w-ink:#3B3530; --w-soft:#6E635A; --w-faint:#74695F; --w-line:#EEE5D9;
    --w-accent:#C9755B; --w-accent-ink:#934A34; --w-on-accent:#FFFFFF; --w-wash:#F8EAE2; --w-sage:#7E9A7A; --w-sage-wash:#EBF0E7; --w-shadow:0 1px 2px rgba(80,60,40,.04),0 6px 18px rgba(80,60,40,.06); --w-pr:#5E5148; --w-pr-on:#FFFFFF;
    --w-en:"Jost","Helvetica Neue",Arial,sans-serif; --w-maru:"Zen Maru Gothic",var(--maru);
  }
  body { background: var(--w-bg); color: var(--w-ink); }
  .hero { position: relative; overflow: hidden; padding: 1.5rem 0 1.1rem; }
  /* 2026-11-29 色のぼかしの飾りは外した（テンプレートっぽい） */
  .hero .wrap { position: relative; z-index: 1; }
  .kicker { display: none; font-family: var(--w-en); font-size: .68rem; letter-spacing: .22em; color: var(--w-accent-ink); margin: 0; }
  .hero h1 { font-family: var(--w-maru); font-weight: 700; font-size: 1.55rem; letter-spacing: .04em; line-height: 1.35; margin: .25rem 0 .2rem; }
  .hero .issue { font-size: .76rem; color: var(--w-soft); }
  main { padding: 0 0 1.5rem; font-size: .84rem; }
  .tabs { position: sticky; top: 0; z-index: 5; display: flex; gap: .25rem; padding: .3rem; margin: 0 0 1rem; background: color-mix(in srgb, var(--w-line) 70%, var(--w-bg)); border-radius: 999px; box-shadow: 0 0 0 .45rem var(--w-bg); }
  .tabs a { flex: 1; text-align: center; font-family: var(--w-maru); font-weight: 700; font-size: .8rem; text-decoration: none; color: var(--w-soft); border-radius: 999px; padding: .5rem .2rem; min-height: 44px; display: flex; align-items: center; justify-content: center; transition: background .2s, color .2s; }
  .tabs a[aria-selected="true"] { background: var(--w-card); color: var(--w-accent-ink); box-shadow: var(--w-shadow); }
  .sec { display: flex; align-items: baseline; gap: .6rem; margin: 1.3rem 0 .6rem; }
  .sec .kicker { flex: none; }
  .sec h2 { font-family: var(--w-maru); font-weight: 700; font-size: .95rem; margin: 0; color: var(--w-ink); }
  .sec::after { content: ""; flex: 1; height: 1px; background: var(--w-line); align-self: center; }
  .card { background: var(--w-card); border-radius: 18px; padding: .8rem .85rem .75rem; margin-bottom: .6rem; box-shadow: var(--w-shadow); }
  .card.pick { background: linear-gradient(160deg, var(--w-wash), var(--w-card) 60%); outline: 1px solid color-mix(in srgb, var(--w-accent) 35%, transparent); }
  .ribbon { display: flex; align-items: center; gap: .5rem; font-family: var(--w-maru); font-weight: 700; font-size: .74rem; color: var(--w-accent-ink); margin: 0 0 .4rem; }
  .ribbon span { font-family: var(--w-en); font-weight: 500; font-size: .62rem; letter-spacing: .18em; color: var(--w-on-accent); background: var(--w-accent-ink); border-radius: 999px; padding: .12rem .55rem; }
  /* 協賛（紹介型）の「PR」。周りの文字より小さくしない・薄くしない・頭に置く（消費者庁 運用基準 第3-1(2)オ〜キ） */
  .ribbon.pr { color: var(--w-ink); }
  .ribbon.pr span { font-family: var(--w-maru); font-weight: 700; font-size: .74rem; letter-spacing: .1em; color: var(--w-pr-on); background: var(--w-pr); padding: .08rem .6rem; }
  .row { display: flex; gap: .8rem; }
  .chip { flex: none; width: 4.1rem; white-space: nowrap; text-align: center; padding-top: .1rem; border-right: 1px solid var(--w-line); padding-right: .7rem; }
  .chip .md { display: block; font-family: var(--w-en); font-weight: 500; font-size: 1.1rem; line-height: 1.15; color: var(--w-ink); letter-spacing: .01em; }
  .chip .md small { font-size: .72rem; color: var(--w-soft); }
  .chip .wd { display: block; font-family: var(--w-en); font-size: .6rem; letter-spacing: .16em; color: var(--w-accent-ink); margin-top: .15rem; }
  .body { min-width: 0; flex: 1; }
  .card h3 { font-family: var(--w-maru); font-weight: 700; font-size: .9rem; line-height: 1.5; margin: 0 0 .3rem; }
  .facts { list-style: none; margin: 0; padding: 0; font-size: .71rem; line-height: 1.55; color: var(--w-soft); }
  .facts li { display: flex; gap: .35rem; align-items: flex-start; overflow-wrap: anywhere; }
  .facts svg { flex: none; width: 13px; height: 13px; margin-top: .22rem; fill: none; stroke: var(--w-faint); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .note { font-size: .73rem; line-height: 1.65; margin: .45rem 0 0; padding: .4rem .6rem; background: color-mix(in srgb, var(--w-sage-wash) 70%, transparent); border-radius: 12px; }
  .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .4rem .3rem; margin-top: .5rem; }
  .ages { display: flex; flex-wrap: nowrap; gap: .18rem; min-width: 0; }
  .age { font-size: .7rem; color: var(--w-soft); border-radius: 999px; padding: .05rem .3rem; white-space: nowrap; border: 1px solid var(--w-line); }
  .age b { font-weight: 700; margin-left: .08rem; }
  .age.m-best { background: var(--w-wash); border-color: transparent; color: var(--w-accent-ink); }
  .age.m-ok { background: var(--w-sage-wash); border-color: transparent; color: color-mix(in srgb, var(--w-sage) 70%, var(--w-ink)); }
  .age.m-no { opacity: .55; }
  .acts { display: flex; gap: .2rem; flex: none; margin-left: auto; }
  .btn { display: inline-flex; align-items: center; justify-content: center; gap: .15rem; min-height: 44px; padding: 0 .75rem; border-radius: 999px; font-family: var(--w-maru); font-weight: 700; font-size: .76rem; text-decoration: none; white-space: nowrap; }
  .btn svg { width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .btn.ghost { color: var(--w-ink); border: 1px solid var(--w-line); background: transparent; }
  .btn.solid { color: var(--w-on-accent); background: var(--w-accent-ink); }
  button.btn { cursor: pointer; font-size: .76rem; line-height: 1; color: inherit; }
  button.btn.ghost { color: var(--w-ink); }
  /* 行く予定（2026-12-05）: 縦に増やさない（オーナー）→ 日付の札の下の空いているところに、手を上げるタヌキの親子と「行く予定」の文字（12/6 オーナー）。数は右上の小さな丸（3人から） */
  .chip .go { position: relative; display: flex; flex-direction: column; align-items: center; gap: 1px; width: 100%; max-width: 3.5rem; margin: .55rem auto 0; padding: 4px 0 4px; border: 1px solid var(--w-line); border-radius: 12px; background: transparent; color: var(--w-accent-ink); font-family: var(--w-maru); font-size: .64rem; font-weight: 700; line-height: 1.2; letter-spacing: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .chip .go[aria-pressed="true"] { background: var(--w-wash); border-color: var(--w-accent); }
  .chip .go .goi img { display: block; width: 30px; height: 30px; }
  .chip .go .gon { position: absolute; top: -7px; right: -7px; box-sizing: border-box; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: var(--w-accent-ink); color: var(--w-on-accent); font-family: var(--w-en); font-size: .62rem; font-weight: 700; line-height: 18px; text-align: center; letter-spacing: 0; }
  .chip .go .gon:empty { display: none; }
  /* 行く予定の使い方（2026-12-09 オーナー「細く小さく」）: 今週のおでかけの上に1枚。左にボタンの見本、右に3行 */
  .golegend { display: flex; align-items: center; gap: .5rem; margin: .8rem 0 0; padding: .3rem .55rem; border: 1px solid var(--w-line); border-radius: 12px; background: var(--w-card); }
  .golegend + .sec { margin-top: .85rem; }
  .golegend .gl-btn { flex: none; display: flex; flex-direction: column; align-items: center; gap: 1px; width: 2.8rem; padding: 2px 0; border: 1px solid var(--w-line); border-radius: 9px; color: var(--w-accent-ink); font: 700 .54rem/1.2 var(--w-maru); }
  .golegend .gl-btn img { display: block; width: 22px; height: 22px; }
  .gl-list { list-style: none; margin: 0; padding: 0; counter-reset: gl; font-size: .64rem; line-height: 1.4; color: var(--w-ink); word-break: auto-phrase; }
  .gl-list li { counter-increment: gl; position: relative; padding-left: 1.35em; }
  .gl-list li::before { content: counter(gl); position: absolute; left: 0; top: .2em; width: 1.1em; height: 1.1em; border-radius: 50%; background: var(--w-wash); color: var(--w-accent-ink); font: 700 .56rem/1.1em var(--w-en); text-align: center; }
  .gl-list b { font-weight: 700; }
  .gl-list span { color: var(--w-soft); font-size: .58rem; margin-left: .4em; }
  .gotoast { position: fixed; left: 12px; right: 12px; bottom: 18px; margin: 0 auto; z-index: 20; max-width: 420px; padding: .6rem .9rem; border-radius: 12px; background: var(--w-ink); color: #fff; font-size: .78rem; line-height: 1.5; box-shadow: var(--w-shadow); }
  /* カレンダーの選択肢（2026-10-08: iPhone の LINE の中で .ics が開かず「押しても反応しない」と言われた） */
  .calmenu { display: flex; flex-direction: column; gap: .3rem; margin-top: .5rem; padding: .55rem; border-radius: 14px; background: var(--w-bg); }
  .calmenu[hidden] { display: none; }
  .cm { display: block; width: 100%; box-sizing: border-box; padding: .6rem .8rem; border-radius: 12px; border: 1px solid var(--w-line); background: var(--w-card); color: var(--w-ink); font: 700 .74rem/1.4 var(--w-maru); text-align: left; text-decoration: none; cursor: pointer; }
  .cm-hint { font-size: .68rem; line-height: 1.6; color: var(--w-soft); margin: .1rem .2rem 0; }
  .cm-hint textarea { width: 100%; box-sizing: border-box; margin-top: .3rem; font-size: .72rem; }
  /* 2026-10-10 オーナー: 余白を詰めて、縦に伸ばさない（1件1行のピル。2件なら横に並ぶ） */
  .more-cafes > summary { cursor: pointer; list-style: none; text-align: center; font-family: var(--w-maru); font-weight: 700; font-size: .82rem; color: var(--w-ink); border: 1px solid var(--w-line); border-radius: 999px; padding: .55rem 1rem; margin: .2rem 0 .8rem; background: var(--w-card); min-height: 44px; }
  .more-cafes > summary::-webkit-details-marker { display: none; }
  .more-cafes[open] > summary { display: none; }
  .kidlist { margin: .45rem 0 0; padding-left: 1.15rem; font-size: .8rem; line-height: 1.75; color: var(--w-ink); }
  .card.cafe h3 { margin-bottom: .35rem; }
  .photos { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: .35rem; margin: .5rem 0 0; }
  .photos img { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: .5rem; }
  .insta { display: flex; flex-wrap: wrap; gap: .25rem; margin: .4rem 0 0; }
  .insta a { display: inline-flex; align-items: center; gap: .35rem; max-width: 100%; min-height: 44px; padding: .2rem .7rem; border-radius: 999px; border: 1px solid var(--w-line); background: var(--w-card); color: var(--w-ink); text-decoration: none; line-height: 1.4; }
  .insta .ig { font-family: var(--w-maru); font-weight: 700; font-size: .68rem; color: var(--w-accent-ink); white-space: nowrap; }
  .insta small { font-size: .6rem; color: var(--w-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .picnic { font-size: .72rem; line-height: 1.65; margin: .45rem 0 0; padding: .4rem .6rem; border-radius: 12px; border: 1px dashed var(--w-line); }
  .picnic a { color: var(--w-accent-ink); font-weight: 700; }
  .picnic small { display: block; font-size: .64rem; color: var(--w-faint); }
  .fine { font-size: .7rem; color: var(--w-soft); margin: .35rem 0 0; }
  .empty { color: var(--w-faint); font-size: .8rem; text-align: center; padding: 1.2rem 0; }
  .sponsors { margin-top: 1.8rem; }
  .sp-lead { font-size: .74rem; color: var(--w-soft); margin: .2rem 0 .6rem; }
  .sp-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; }
  .sp { display: flex; flex-direction: column; align-items: center; text-align: center; gap: .4rem; padding: .8rem .5rem .7rem; background: var(--w-card); border-radius: 16px; box-shadow: var(--w-shadow); text-decoration: none; color: var(--w-ink); }
  .sp .logo { width: 64px; height: 64px; border-radius: 14px; display: flex; align-items: center; justify-content: center; overflow: hidden; background: var(--w-bg); }
  .sp .logo img { width: 100%; height: 100%; object-fit: contain; }
  .sp .mono { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-family: var(--w-maru); font-weight: 700; font-size: 1.5rem; color: #fff; background: var(--w-accent); }
  .sp .txt { display: flex; flex-direction: column; gap: .1rem; min-width: 0; }
  .sp b { font-family: var(--w-maru); font-weight: 700; font-size: .78rem; line-height: 1.4; }
  .sp small { font-size: .66rem; color: var(--w-soft); line-height: 1.45; }
  @media (min-width: 560px) { .sp-grid { grid-template-columns: repeat(3, 1fr); } }
  /* 毎週くり返す会は号に載せきれないので、まとめページへ（👶・🧒のタブだけ） */
  .entei { display: block; margin-top: 1.2rem; padding: .75rem .95rem; border-radius: 16px; background: var(--w-card); box-shadow: var(--w-shadow); text-decoration: none; color: var(--w-ink); font-size: .8rem; }
  .entei b { font-family: var(--w-maru); font-weight: 700; font-size: .86rem; color: var(--w-accent-ink); }
  .entei span { display: block; margin-top: .15rem; color: var(--w-soft); font-size: .72rem; line-height: 1.6; }
  .stamp { font-size: .7rem; color: var(--w-faint); margin-top: 1.4rem; line-height: 1.8; text-align: center; }
  .back { font-size: .8rem; }
</style>
<style>${INVITE_CSS}</style>
</head>
<body>
<nav class="bvnav" aria-label="サイト内">
  <div class="bvnav-in">
    <a class="bvnav-brand" href="/">ぼんぼやーじゅ通信</a>
    <div class="bvnav-links">
      <a class="bvnav-cta" href="https://lin.ee/YtcfjnX" target="_blank" rel="noopener" data-pos="ナビ">LINE<span class="bv-lg">で受け取る</span></a>
    </div>
  </div>
${navSub('')}
</nav>
<header class="hero">
  <div class="wrap">
    <p class="kicker">${esc(head.kicker)}</p>
    <h1>${esc(head.h1)}</h1>
    <p class="issue">${esc(head.issue)}</p>
  </div>
</header>
<main class="wrap">
${body}
${inviteCard({ head: '毎週水曜の朝、LINEに届きます', body: '週末のおでかけを、年齢別に。申込の締切も。無料です。', pos: 'ページの下', issue: null })}
  <p class="stamp">日程・料金は変わることがあります。おでかけの前に、各公式サイトでご確認ください。<br>
    市や施設、主催者の公式の告知で一件ずつ確かめています。</p>
  <a class="back" href="/">← ぼんぼやーじゅ通信のトップへ</a>
</main>
<footer>
  <div class="fmark">ぼんぼやーじゅ通信</div>
  <a href="/tokushoho.html">免責事項・個人情報の取り扱い</a><br>
  © 2026 ぼんぼやーじゅ通信
</footer>
</body>
</html>
`;

// --- 号ごとに組む ---
const files = existsSync(SRC_DIR) ? readdirSync(SRC_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort() : [];
let built = 0;
const problems = [];

for (const f of files) {
  const date = f.slice(0, 10);
  const outBase = `${OUT_DIR}/${date}`;
  const spec0 = JSON.parse(readFileSync(`${SRC_DIR}/${f}`, 'utf8'));
  // 🔴 2026-09-27 オーナー決定: **ページはLINEの1時間前に出す**（受け取ってすぐリンクを押す人が多い）。
  //    準備Routine（水07:50）が "ready": true を付けて push した時点で公開する。
  //    ホームページ・カレンダー・サイトマップからは辿れないので、LINEの読者より先に今週号が読まれることはない。
  //    ready が無く、送ってもいない号は出さない。
  if (!sent.has(date) && spec0.ready !== true) {
    // 送っていない号は出さない。前に組んだものが残っていたら消す（取り消した号など）
    if (existsSync(outBase)) rmSync(outBase, { recursive: true, force: true });
    console.log(`  ${date}: まだ準備中（ready でも送信済みでもない）なので作らない`);
    continue;
  }
  const spec = JSON.parse(readFileSync(`${SRC_DIR}/${f}`, 'utf8'));
  const resolve = (list) =>
    (list || []).map((it) => {
      const ev = byId.get(it.id);
      // ★送ったあとの号は、あとから台帳で見送り・終了にした催しがあっても止めない（その1件を外して組む）。
      //   2026-10-07、9/30号のE111（申込締切が過ぎて見送りに）で公開が止まり、当日の号のページが出なくなりかけた。
      //   止めるのは、これから送る号（ready）だけ。
      if (!ev && sent.has(date)) console.log(`  ⚠ ${date}: ${it.id} は公開データに無いので、この号のページから外した（送ったあとの号なので止めない）`);
      else if (!ev) problems.push(`${date}: ${it.id} が公開データに無い（ステータスが見送り・保留か、日付が取れていない）`);
      else if (!(ev.ages && ev.ages.baby && ev.ages.pre && ev.ages.elem))
        problems.push(`${date}: ${it.id} に年齢の目安（👶🧒🎒）が3つそろっていない。どのタブに出すか決められない`);
      if (it.note && LEAK.test(it.note)) problems.push(`${date}: ${it.id} のひとことに内部の話が入っている: ${it.note}`);
      for (const [k, v] of Object.entries(it.notes || {})) {
        if (!['baby', 'pre', 'elem'].includes(k)) problems.push(`${date}: ${it.id} の notes に知らない年齢 "${k}"（baby・pre・elem のどれか）`);
        else if (LEAK.test(String(v))) problems.push(`${date}: ${it.id} の${k}向けのひとことに内部の話が入っている: ${v}`);
      }
      for (const pmsg of instaProblems(it)) problems.push(`${date}: ${pmsg}`);
      return ev ? { it, ev } : null;
    }).filter(Boolean);
  const items = resolve(spec.items);
  const ahead = resolve(spec.ahead);
  // 🆕 2026-11-11: 台帳に「協賛」と書いてある催しは、web の item に pr を書き忘れても、必ず「PR」を付ける（PRなしで出さない）
  for (const { it, ev } of [...items, ...ahead]) if (ev.pr && it.pr === undefined) it.pr = ev.pr;
  // 🆕 2026-11-11: カードの写真（協賛の催しで、お店から使ってよいと言われた写真だけ。2枚まで・docs/homepage/assets/ の下に置いたもの）
  for (const { it } of [...items, ...ahead]) {
    if (it.photos === undefined) continue;
    if (!Array.isArray(it.photos) || it.photos.length > 2) { problems.push(`${date}: ${it.id} の photos は2枚までの配列`); continue; }
    for (const ph of it.photos) {
      if (!ph || typeof ph.src !== 'string' || !/^\/assets\/[\w./-]+\.(?:jpe?g|png|webp)$/.test(ph.src) || !existsSync('docs/homepage' + ph.src)) problems.push(`${date}: ${it.id} の写真 ${ph && ph.src} が docs/homepage/assets/ に無い`);
      if (!ph || typeof ph.alt !== 'string' || !ph.alt.trim()) problems.push(`${date}: ${it.id} の写真に alt（写っているものの説明）が無い`);
    }
  }
  // 🆕 2026-11-11 子連れで入りやすいカフェ。お店の発信に子連れ向けの席や設備の記載があるお店（pages: true）だけ。
  //    2026-11-12 オーナー「11/25号でまとめて出す。以降は一推しの近く・雨の週に。出し惜しみ不要」→ 8軒まで。3軒目からは「ほかの〇軒」をたたむ
  const cafes = [];
  if (spec.cafes !== undefined) {
    if (!Array.isArray(spec.cafes) || spec.cafes.length > 8) problems.push(`${date}: cafes は8軒までの配列（data/cafes.json の id）`);
    else for (const id of spec.cafes) {
      const c = cafeData.find((x) => x.id === id);
      if (!c) problems.push(`${date}: カフェ "${id}" が data/cafes.json に無い`);
      else if (c.pages !== true) problems.push(`${date}: カフェ「${c.name}」は、公式に子連れ向けの記載を確かめていないので年齢別ページには出せない（マップだけ）`);
      else if (!(c.kids || []).length || !c.official || !c.checked) problems.push(`${date}: カフェ「${c.name}」に kids・official・checked のどれかが無い`);
      else cafes.push(c);
    }
  }
  const cafeCard = (c) => {
    const [y, m, d] = c.checked.split('-').map(Number);
    return `
  <article class="card cafe">
    <h3>${esc(c.name)}</h3>
    <ul class="facts">
      <li>${ICON.where}<span>${esc(c.where)}</span></li>
      ${c.hours ? `<li>${ICON.when}<span>${esc(c.hours)}</span></li>` : ''}
    </ul>
    <ul class="kidlist">${c.kids.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>
    ${(c.visited || []).length ? `<p class="note">最近、家族で行って確かめたこと: ${esc(c.visited.join('・'))}</p>` : ''}
    ${c.more ? `<p class="note">${esc(c.more)}</p>` : ''}
    ${(c.unsure || []).length ? `<p class="fine">お店の案内に書いていないこと（要確認）: ${esc(c.unsure.join('・'))}</p>` : ''}
    <div class="foot">
      <div class="ages"></div>
      <div class="acts">
        <a class="btn ghost" href="${esc(c.official)}" target="_blank" rel="noopener" data-goatcounter-click="${esc('カフェ公式｜' + c.name)}">公式</a>
        <a class="btn solid" href="${esc(mapUrl(c.mapq || c.name))}" target="_blank" rel="noopener" data-goatcounter-click="${esc('カフェ地図｜' + c.name)}">地図</a>
      </div>
    </div>
  </article>`;
  };
  // 2026-12-01 オーナー「ここの注意書きなくて良い」: カフェのカードの下の注意書き（お店の案内に…・確認日・営業日の確認）は出さない
  const cafeSec = cafes.length
    ? `<div class="sec"><p class="kicker">CAFE</p><h2>子連れで入りやすいカフェ</h2></div>${cafes.slice(0, 2).map(cafeCard).join('')}${
      cafes.length > 2
        ? `<details class="more-cafes"><summary data-goatcounter-click="カフェ｜ほかを見る">ほかの${cafes.length - 2}軒も見る</summary>${cafes.slice(2).map(cafeCard).join('')}</details>`
        : ''}
  <a class="entei" href="/cafe.html" data-goatcounter-click="週｜カフェ一覧">☕ <b>${cafeData.filter((c) => c.pages === true).length}軒すべてを、カフェマップで</b><span>花小金井のまわりの地図と、お店ごとの子連れのこと（キッズスペース・子ども用の椅子・おむつ替えなど）</span></a>`
    : '';
  // 2026-11-23 カフェの欄がある号は、欄の終わりに常設ページ（/cafe.html）へのリンクを置き、ページの下の同じリンクは出さない
  // 協賛（紹介型）: 1つのタブに1件まで（2026-11-17 までは1号に1件）。一推しには置かない（docs/sponsor-plan.md §14「冒頭に置かない」）
  const prs = [...items, ...ahead].filter(({ it }) => it.pr !== undefined);
  for (const { it } of prs) {
    if (typeof it.pr !== 'string' || !it.pr.trim()) problems.push(`${date}: ${it.id} の pr（協賛のお店の名前）が空`);
    if (it.id === spec.pick) problems.push(`${date}: ${it.id} は協賛（pr）なので、一推しにしない`);
  }
  // 2026-11-17 オーナー: 紹介型は「1つのタブに1件まで」。タブが重ならなければ、1号に2件も可
  //   （11/18号: ミュウテック＝🧒🎒、こむぎえん＝👶）。同じタブに2件あればビルドを止める
  for (const [key, label] of [['baby', '👶'], ['pre', '🧒'], ['elem', '🎒']]) {
    const inTab = prs.filter(({ ev }) => ['◎', '○'].includes(((ev && ev.ages) || {})[key]));
    if (inTab.length > 1) problems.push(`${date}: ${label}のタブに協賛（pr）が${inTab.length}件ある（${inTab.map(({ it }) => it.id).join('・')}）。紹介型は1つのタブに1件まで`);
  }
  // 🔴 協賛は LINE の本文に載せない（LINE公式アカウント利用規約 第18条(6)。2026-10-28 オーナー決定・docs/sponsor-plan.md §14）。
  //    PRなしで載せればステマ、PRつきなら規約違反。見るのはこれから送る号だけ（送ったあとの号は直せない）
  const lineMd = `reports/free/${date}.md`;
  if (!sent.has(date) && existsSync(lineMd)) {
    const body = readFileSync(lineMd, 'utf8');
    if (/【PR】|ご協賛で/.test(body)) problems.push(`${date}: LINE の本文に協賛の表示（【PR】・ご協賛で）がある。LINE には協賛を載せない`);
    for (const { it, ev } of prs)
      for (const w of [it.pr, ev.name])
        if (typeof w === 'string' && w.trim() && body.includes(w.trim()))
          problems.push(`${date}: 協賛の催し（${it.id}）が LINE の本文に入っている（「${w.trim()}」）。一推しにも先取り情報にも出さない`);
    for (const s of sponsors)
      if (s && typeof s.name === 'string' && s.name.trim() && body.includes(s.name.trim()))
        problems.push(`${date}: 応援型の協賛（${s.name.trim()}）が LINE の本文に入っている。LINE には協賛を載せない`);
  }

  ISSUE = date;
  const [y, m, d] = date.split('-').map(Number);
  const wd = WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const issue = `${m}/${d}(${wd})号`;

  // カレンダー登録の材料（iPhone 用の .ics は /week/<日付>/cal/<番号>.ics。ファイル名に台帳IDを出さない）
  CAL = new Map();
  rmSync(`${outBase}/cal`, { recursive: true, force: true });
  let calN = 0;
  for (const { ev } of [...items, ...ahead]) {
    if (CAL.has(ev.id)) continue;
    const c = calData(ev);
    if (!c) continue;
    calN++;
    mkdirSync(`${outBase}/cal`, { recursive: true });
    writeFileSync(`${outBase}/cal/${calN}.ics`, icsText(c, `${date}-${calN}`));
    // TimeTree などに貼る用（外のサイトから予定を直接入れる入口が無いアプリ向け。2026-10-08）
    const copy = [c.title, String(ev.when || '').replace(/（[^（）]{6,}）/g, ''), c.place, ev.url ? `公式: ${ev.url}` : ''].filter(Boolean).join('\n');
    CAL.set(ev.id, { google: googleCal(c), ics: `/week/${date}/cal/${calN}.ics`, copy });
  }

  const forAge = (list, key) =>
    list.filter(({ ev }) => ['◎', '○'].includes((ev.ages || {})[key]))
      // 一推しをいちばん上に（LINEの一推しには地図を付けていない。ページを開いてすぐ地図・様子を押せるように）。
      // そのあとは日付順（2026-10-24 オーナー: 金・土・日が混ざっていた）。同じ日の中は、その年齢に◎のものを先に、始まる時間の早い順
      .sort((p, q) => (q.it.id === spec.pick) - (p.it.id === spec.pick)
        || cmp(dayKey(p.ev), dayKey(q.ev)) || rank(p.ev.ages[key]) - rank(q.ev.ages[key]) || cmp(startKey(p.ev), startKey(q.ev)));

  // 年齢別。**どのページにも3つの年齢の中身が入っていて、タブで切り替える**（ページは読み直さない）。
  // LINEで押したリンクのページ（= 最初に開いたタブ）だけが数えられるので、
  // 「どの年齢のリンクが押されたか」が、タブの切り替えで水増しされない。
  const panel = (g) => {
    const now = forAge(items, g.key);
    const next = forAge(ahead, g.key);
    return `<section class="panel" id="${g.key}" data-age="${g.key}">
  ${spec.cafesTop ? cafeSec : ''}
  ${goingOn(date) ? GO_LEGEND : ''}
  <div class="sec"><p class="kicker">THIS WEEK</p><h2>今週のおでかけ</h2></div>
  ${now.length ? now.map(({ it, ev }) => card(it, ev, { pick: it.id === spec.pick, age: g.key })).join('') : '<p class="empty">今週は、この年齢向けの催しが少なめです。ほかのタブもご覧ください。</p>'}
  ${spec.cafesTop ? '' : cafeSec}
  ${next.length ? `<div class="sec"><p class="kicker">COMING UP</p><h2>先取り・申込の締切</h2></div>${next.map(({ it, ev }) => card(it, ev, { age: g.key })).join('')}` : ''}
  ${g.key !== 'elem' ? `<a class="entei" href="/entei.html" data-goatcounter-click="週｜園庭開放">🏫 <b>こだいら幼稚園だより</b><span>幼稚園・こども園15園の、園庭開放・未就園児の会・説明会。幼稚園マップから各園のホームページへ</span></a>` : ''}
  ${cafes.length ? '' : `<a class="entei" href="/cafe.html" data-goatcounter-click="週｜カフェ">☕ <b>子連れで入りやすいカフェ</b><span>キッズスペースや子ども用の席があるお店。カフェマップと、お店ごとの子連れのこと</span></a>`}
  <a class="entei" href="/teirei.html" data-goatcounter-click="週｜定例">📚 <b>児童館・図書館・子育てひろばの定例</b><span>図書館のおはなし会や絵本のへや、児童館のこども広場など、毎月くり返す無料の会</span></a>
</section>`;
  };
  const tabbed = (active) => `
  <nav class="tabs" role="tablist" aria-label="年齢">
    ${AGES.map((g) => `<a role="tab" href="/week/${date}/${g.key}/" data-tab="${g.key}" aria-selected="${g.key === active}">${g.icon} ${esc(g.tab)}</a>`).join('')}
  </nav>
  ${AGES.map(panel).join('\n')}
  ${sponsorBlock()}
  <script>
  (function () {
    var tabs = document.querySelectorAll('.tabs a'), panels = document.querySelectorAll('.panel');
    // サイト上部のメニューも画面に貼りつくので、タブはその下に止める（重なるとタブが隠れる）
    var bar = document.querySelector('.tabs'), nav = document.querySelector('.bvnav-in');
    function stick() { if (bar) bar.style.top = (nav ? nav.offsetHeight : 0) + 'px'; }
    stick(); window.addEventListener('resize', stick);
    function show(k) {
      for (var i = 0; i < panels.length; i++) panels[i].hidden = panels[i].getAttribute('data-age') !== k;
      for (var j = 0; j < tabs.length; j++) tabs[j].setAttribute('aria-selected', tabs[j].getAttribute('data-tab') === k);
    }
    for (var i = 0; i < tabs.length; i++) tabs[i].addEventListener('click', function (e) {
      e.preventDefault(); show(this.getAttribute('data-tab')); window.scrollTo(0, 0);
    });
    // カレンダー登録は「どこに入れるか」を選んでもらう（2026-10-08）。
    //   🔴 iPhone の LINE の中のブラウザは .ics を開けない（押しても何も起きない）。
    //      LINE の中なら ?openExternalBrowser=1 を付けて Safari で開かせる → 「カレンダーに追加」が出る。
    //   TimeTree には外のサイトから予定を入れる入口が無い → 予定の文をコピーして貼ってもらう。
    var ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    var mac = !ios && /Macintosh/.test(ua), line = ua.indexOf(' Line/') >= 0;
    var icsLinks = document.querySelectorAll('.cm-ics');
    for (var k = 0; k < icsLinks.length; k++) {
      var a = icsLinks[k];
      if (!ios && !mac) { a.parentNode.removeChild(a); continue; }
      if (mac) a.querySelector('.cm-dev').textContent = 'Mac';
      if (ios && line) a.href = a.getAttribute('href') + '?openExternalBrowser=1';
    }
    function hint(menu, html) { var h = menu.querySelector('.cm-hint'); h.innerHTML = html; h.hidden = false; }
    function copyText(t, ok, ng) {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(ok, function () { fallback(t, ok, ng); }); }
      else fallback(t, ok, ng);
    }
    function fallback(t, ok, ng) {
      var ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length);
      var done = false; try { done = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta); done ? ok() : ng();
    }
    document.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.cal') : null;
      if (b) {
        var m = b.closest('.card').querySelector('.calmenu');
        m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden));
        return;
      }
      var i = e.target.closest ? e.target.closest('.cm-ics') : null;
      if (i && ios && line) { hint(i.closest('.calmenu'), 'Safariに切りかわってから、「カレンダーに追加」の画面が出ます。'); return; }
      var c = e.target.closest ? e.target.closest('.cm-copy') : null;
      if (c) {
        var menu = c.closest('.calmenu'), t = c.getAttribute('data-copy');
        copyText(t, function () {
          c.textContent = 'コピーしました ✓';
          hint(menu, 'TimeTreeなどで予定を新しく作り、タイトルやメモに貼りつけてください。日にちと時間は、アプリで選んでください。');
        }, function () {
          var h = menu.querySelector('.cm-hint'); h.textContent = '自動でコピーできませんでした。下の文を長押ししてコピーしてください。';
          var ta = document.createElement('textarea'); ta.value = t; ta.rows = 4; ta.readOnly = true; h.appendChild(ta); h.hidden = false;
        });
      }
    });
    ${goingOn(date) ? `// 行く予定（2026-12-05）。押した数だけを数える。そのブラウザに「押した」を覚えさせ、もう一度押すと取り消し
    (function () {
      var URL = ${JSON.stringify(GOING.url || '')}, MIN = ${GOING_MIN}, ISS = ${JSON.stringify(date)};
      var btns = document.querySelectorAll('button.go');
      if (!btns.length) return;
      var mine = {};
      try { mine = JSON.parse(localStorage.getItem('bv_going') || '{}') || {}; } catch (e) {}
      function save() { try { localStorage.setItem('bv_going', JSON.stringify(mine)); } catch (e) {} }
      function each(k, f) { for (var i = 0; i < btns.length; i++) if (btns[i].getAttribute('data-k') === k) f(btns[i]); }
      function paint(b) {
        var k = b.getAttribute('data-k'), on = !!mine[k], n = +b.getAttribute('data-c') || 0;
        b.setAttribute('aria-pressed', String(on));
        b.querySelector('.gon').textContent = n >= MIN ? String(n) : '';
        b.setAttribute('title', (on ? '行く予定に入っています（もう一度押すと取り消し）' : '行く予定') + (n >= MIN ? '・' + n + '人が行く予定' : ''));
      }
      var toastT;
      function toast(msg) {
        var t = document.querySelector('.gotoast');
        if (!t) { t = document.createElement('p'); t.className = 'gotoast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
        t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200);
      }
      var keys = [];
      for (var i = 0; i < btns.length; i++) { var k0 = btns[i].getAttribute('data-k'); if (keys.indexOf(k0) < 0) keys.push(k0); paint(btns[i]); }
      fetch(URL + '?keys=' + keys.join(',')).then(function (r) { return r.json(); }).then(function (d) {
        for (var i = 0; i < btns.length; i++) { var k = btns[i].getAttribute('data-k'); if (typeof d[k] === 'number') btns[i].setAttribute('data-c', d[k]); paint(btns[i]); }
      }).catch(function () {});
      document.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('button.go') : null;
        if (!b) return;
        var k = b.getAttribute('data-k'), d = mine[k] ? -1 : 1;
        if (d > 0) mine[k] = ISS; else delete mine[k];
        save();
        each(k, function (x) { x.setAttribute('data-c', Math.max(0, (+x.getAttribute('data-c') || 0) + d)); paint(x); });
        toast(d > 0 ? '行く予定に入れました。3人以上になると、ボタンに人数が出ます' : '行く予定を取り消しました');
        try { fetch(URL, { method: 'POST', mode: 'no-cors', body: JSON.stringify({ k: k, n: b.getAttribute('data-n'), d: d, i: ISS }) }); } catch (err) {}
      });
    })();` : ''}
    show(${JSON.stringify(active)});
  })();
  </script>`;

  for (const g of AGES) {
    mkdirSync(`${outBase}/${g.key}`, { recursive: true });
    writeFileSync(`${outBase}/${g.key}/index.html`, page({
      title: `${g.icon} ${g.label}｜${issue}｜ぼんぼやーじゅ通信`,
      desc: `${issue}のおでかけ情報を、年齢別に公式ページ・地図つきで。`,
      path: `/week/${date}/${g.key}/`,
      head: { kicker: `WEEKEND GUIDE · ${m}.${String(d).padStart(2, '0')} ${WDJ[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}`, h1: '今週のおでかけ', issue: `ぼんぼやーじゅ通信 ${issue}` },
      body: tabbed(g.key),
    }));
  }
  writeFileSync(`${outBase}/index.html`, page({
    title: `${issue}｜ぼんぼやーじゅ通信`,
    desc: `${issue}のおでかけ情報を、年齢別に公式ページ・地図つきで。`,
    path: `/week/${date}/`,
    head: { kicker: `WEEKEND GUIDE · ${m}.${String(d).padStart(2, '0')} ${WDJ[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}`, h1: '今週のおでかけ', issue: `ぼんぼやーじゅ通信 ${issue}` },
    body: tabbed('baby'),
  }));
  built++;
  console.log(`  ${date}: ${issue} 今週末${items.length}件・先取り${ahead.length}件 → /week/${date}/ と baby/pre/elem`);
  // 🆕 2026-11-04 オーナー「年齢別の内容はもっと差があるように」: そのタブにしか出ない催しを数える（目安は各3件以上）
  {
    const all = [...items, ...ahead];
    const on = (x, k) => ['◎', '○'].includes((x.ev.ages || {})[k]);
    const only = (k) => all.filter((x) => on(x, k) && AGES.filter((g) => g.key !== k).every((g) => !on(x, g.key))).length;
    const own = (k) => all.filter((x) => x.it.notes && x.it.notes[k]).length;
    const line = AGES.map((g) => `${g.icon}${only(g.key)}件`).join(' ');
    const few = AGES.filter((g) => only(g.key) < 3).map((g) => g.tab);
    if (!sent.has(date)) console.log(`    そのタブにしか出ない催し: ${line}（年齢別のひとこと ${AGES.map((g) => `${g.icon}${own(g.key)}`).join(' ')}）${few.length ? ` ⚠ 目安の3件に届かない: ${few.join('・')}` : ''}`);
  }
}

if (problems.length) {
  console.error('\n🔴 直してから公開すること:');
  for (const p of problems) console.error('   ' + p);
  process.exit(1);
}
console.log(`\n年齢別ページ ${built}号ぶん`);
