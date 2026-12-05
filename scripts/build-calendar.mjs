#!/usr/bin/env node
/*
 * 公開用のおでかけカレンダーを作る。
 *   node scripts/build-calendar.mjs
 *
 * 入力: data/events.json（全件・非公開）
 * 出力: docs/homepage/calendar.html
 *       docs/homepage/data/events-public.json … 台帳の予定を**全部**入れる
 *
 * ★2026-09-04: 月額制度の廃止にともない、「今日から2週間ぶんだけ公開」という
 *   窓をやめた（`docs/strategy-2026-09.md`）。先の予定・過ぎた予定・締切を
 *   先のぶんまで、会員ページに置いていたものを全部こちらへ移した。
 *   出さないのは台帳の内部メモ（source / confidence / status）だけ。
 */
import { navSub } from './lib/nav.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { publicUrl } from './lib/city-site.mjs';
import { GOING, goKey, GOING_MIN } from './lib/going.mjs';

const IN = 'data/events.json';
const OUT = 'docs/homepage/calendar.html';
const OUT_JSON = 'docs/homepage/data/events-public.json';

const src = JSON.parse(readFileSync(IN, 'utf8'));
// ★「今日」は日本時間で決める。toISOString() は UTC なので、JST の 0〜9時に走ると
//   前日になり、窓が1日前から始まってしまう（Actions のランナーは UTC）。
const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
// 公開に出すもの: 台帳にあるもの全部。暫定（日程が未確定）も出す。
// マス目には置かず「🔎 日程がまだ確定していないもの」に並ぶだけなので、確定情報と混ざらない。
// 台帳の内部メモは公開データに入れない。表示していなくても、公開している
// JSON なのでそのまま読める（会員ページ側は意図的に落としているのに、
// 公開側のほうが緩いという逆転になっていた）。
const INTERNAL = ['source', 'confidence', 'status'];

// 🔴 2026-09-18: 主催者「個人」の連絡先が、この公開JSONにそのまま載っていた。
//   携帯2件・フリーメール2件（1件は氏名つき）が GitHub Pages で誰でも読める状態で、
//   HTTP 200 で取得できることを確認した。表示側（HTML）に出していなくても、
//   公開JSONはスクレイピングできる。
//   CLAUDE.md「個人の連絡先を機械可読で撒かない」:
//     公開ファイルに出すのは**公式の代表番号だけ**。メールは出さない。
//   チラシから拾った個人の連絡先を再配布するのは、掲載を許された範囲を超える。
//   ★ここが公開の境目。台帳側は今までどおり自由に書いてよい。
const OFFICIAL_TEL = /^0(?!70|80|90)\d{1,3}-\d{2,4}-\d{3,4}$/;   // 固定電話だけ通す
const sanitizeContact = (c) => {
  if (!c || typeof c !== 'object') return undefined;
  const tel = OFFICIAL_TEL.test((c.tel || '').trim()) ? c.tel.trim() : '';
  if (!tel) return undefined;                 // 代表番号が無いなら contact ごと出さない
  // who は「文化スポーツ課」のような部署名のときだけ残す。個人名は出さない
  const who = (c.who || '').trim();
  return { tel, who: /(課|係|センター|協会|公民館|図書館|館|市|署|会)$/.test(who) ? who : '' };
};

// 種類（2026-10-05 オーナー指示: カレンダーを「お祭り・マルシェ／公民館・図書館・児童館／科学館・動物園・公園／講座・体験」で絞れるように）
// 名前と場所の言葉から自動で振る。先に当たったものが勝つ（マルシェ＠公園はお祭り、講座＠公民館は公民館）。
const CATS = [
  ['fest', (n, p) => /祭|まつり|マルシェ|夜市|盆踊り|フェス|マーケット|ビアガーデン|縁日|ピクニック|キッズタウン|みんデパ|夏祭|フリマ|朝市|ハロウィン|FESTA|フェスタ|カップ/.test(n)],
  ['public', (n, p) => /公民館|図書館|児童館|地域センター|市民センター|元気村|さわやか館|こども広場|ルネこだいら|市民文化会館|福祉会館|健康センター|小川パレット|あすぴあ|子ども家庭支援|おひさまひろば|交流館|市役所|学習センター|なかまちテラス|下水道館/.test(n + ' ' + p)],
  ['class', (n, p) => /講座|教室|ワークショップ|体験|講演|おはなし会|読み聞かせ|体操|工作|クッキング|セミナー|ヨーイドン|運動会/.test(n)],
  ['spot', (n, p) => /科学館|動物園|自然文化園|ゆうえんち|遊園地|博物館|美術館|たてもの園|水族館|公園|プール|ふるさと村|アイスアリーナ|資料館|プラネタリウム|牧場|農園|緑地|広場/.test(n + ' ' + p)],
];
const catOf = (e) => {
  const n = e.name || '', p = e.place || '';
  const hit = CATS.find(([, f]) => f(n, p));
  return hit ? hit[0] : 'other';
};

const stripInternal = (e) => {
  const out = { ...e, cat: catOf(e) };
  // 「行く予定」の鍵（年齢別ページと同じ。台帳IDから作る）。数を数える先があるときだけ
  if (GOING.url && e.id) out.gk = goKey(e.id);
  for (const k of INTERNAL) delete out[k];
  out.url = publicUrl(out.url); // 市のサイトの障害の間は、開かないURLを出さない（lib/city-site.mjs）
  const c = sanitizeContact(out.contact);
  if (c) out.contact = c; else delete out.contact;
  return out;
};

const pub = src.events
  .filter((e) => (e.dates || []).length)
  .map((e) => stripInternal(e));

// 会期もの（「〜10/14まで」のように期間で開いているもの）。
// ★日付を持つものは pub にもう入っている。両方に入れると公開データに同じIDが
//   2件並び、カレンダーのマス目に同じカードが2枚出る（E74で発生していた）。
const spanPubIds = new Set(pub.map((e) => e.id));
const spans = src.events
  .filter((e) => e.span && (!e.span.to || e.span.to >= today))
  .filter((e) => !spanPubIds.has(e.id))
  .map((e) => stripInternal(e));

// 日付を持たず、締切だけがあるもの（申込を受け付けている段階のもの）。
const pubIds = new Set(pub.concat(spans).map((e) => e.id));
const deadlineOnly = src.events
  .filter((e) => e.deadline && e.deadline.date >= today)
  .filter((e) => !pubIds.has(e.id))
  .map((e) => ({ ...stripInternal(e), dates: [] }));

mkdirSync('docs/homepage/data', { recursive: true });
writeFileSync(
  OUT_JSON,
  JSON.stringify(
    {
      generated: src.generated,
      events: pub.concat(spans, deadlineOnly),
      standing: (src.standing || []).map(stripInternal),
    },
    null,
    1
  )
);

// 🔴 2026-09-21: 台帳の「内部の判断」が、そのまま公開カードに出ていた。
//   たけのこ公園ビアガーデンの料金欄に
//   「公式に記載なし。公園なので入園は無料だが、『無料』と断定しない。出店は実費」
//   と出ていた。ほかにも「曜日検証済み」「ステータス: 候補」、
//   CLAUDE.md への参照まで、合わせて28件が公開JSONに載っていた。
//   CLAUDE.md「公開物に書かないこと」= 内部の判定理由は出さない。
//   ★ここでは黙って消さない。消すと台帳を直す機会が失われ、また同じことが起きる。
//     ビルドのたびに名指しで出して、台帳の書き方を直させる。
const INTERNAL_WORDS = [
  '断定しない', '書かない', '出さない', '台帳', '巡回', '判定', '紙面',
  'ステータス', '検証', 'CLAUDE', '内部メモ', '再確認', '裏取り',
];
const READER_FIELDS = ['cost', 'summary', 'kidsNote', 'caution', 'hours', 'target', 'discount', 'place', 'when', 'name'];
const internalLeaks = [];
for (const e of pub.concat(spans, deadlineOnly)) {
  for (const f of READER_FIELDS) {
    const v = e[f];
    if (typeof v !== 'string') continue;
    // 🆕 2026-11-28 台帳ID（「＝E130」など）が場所の欄に混じっていたのをすり抜けた。IDの形も見る
    const hit = INTERNAL_WORDS.find((w) => v.includes(w)) || (v.match(/(?<![A-Za-z0-9])E\d{2,3}(?![0-9])/) || [])[0];
    if (hit) internalLeaks.push({ id: e.id, field: f, word: hit, text: v.slice(0, 70) });
  }
}

const esc = (s = '') =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// JS無効のときに出る一覧も、日付の書き方を画面と同じ「8月24日(月)」に揃える。
// ISO（2026-08-24）のままだと、同じページの中で表記が2種類あることになる。
// ★UTCのメソッドで曜日を出す（ランナーがUTCなので、ローカル版だと1日ずれる）。
const jpDay = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  const [, yy, mm, dd] = m.map(Number);
  const wd = '日月火水木金土'[new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay()];
  return `${mm}月${dd}日(${wd})`;
};

const page = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<title>おでかけカレンダー｜ぼんぼやーじゅ通信</title>
<meta name="description" content="小平と、となりの市の子連れで行けるイベントを、日付が見えるカレンダーで。先の予定も申込の締切もまとめて。気になる日をタップして、そのままご自分のカレンダーに保存できます。">
<link rel="canonical" href="https://bonvoya.nicomaru.tokyo/calendar.html">
<meta property="og:type" content="website">
<meta property="og:url" content="https://bonvoya.nicomaru.tokyo/calendar.html">
<meta property="og:title" content="おでかけカレンダー｜ぼんぼやーじゅ通信">
<meta property="og:description" content="花小金井まわりの子連れイベントを、日付から探せるカレンダーに。">
<meta property="og:locale" content="ja_JP">
<link rel="stylesheet" href="/assets/bv-tokens.css">
<link rel="stylesheet" href="/assets/bv-calendar.css">
<link rel="stylesheet" href="/assets/bv-nav.css">
<script src="/assets/analytics.js" defer></script>
<style>
  main { padding: .9rem 0 1rem; }
  .lead { color: var(--ink-soft); font-size: .85rem; margin-bottom: .6rem; line-height: 1.7; }
  /* 主機能（日をタップする）が初回スクロールなしで見えるように、この頁だけ見出しを詰める。
     以前は見出し＋リード＋ピルで約790px使い、カレンダーの表が画面の外にあった。 */
  .ghead-in { padding-top: 1.1rem; padding-bottom: .95rem; }
  .ghead h1 { font-size: clamp(1.4rem, 4.4vw, 1.9rem); margin-bottom: .25rem; }
  .ghead .eyebrow { font-size: .95rem; margin-bottom: .1rem; }
  .ghead .sub { font-size: .9rem; line-height: 1.7; }
  /* ページ内のほかの行き先は、カレンダーの下に置く（上に置くと表が押し下がる） */
  .nav-pills { display: flex; flex-wrap: wrap; gap: .5rem; margin: 1.6rem 0 0; }
  .nav-pills a {
    font-family: var(--maru); font-weight: 700; font-size: .84rem; text-decoration: none;
    color: var(--sky-deep); background: var(--surface); border: 1px solid var(--line-strong);
    border-radius: 999px; padding: .4rem .9rem;
  }
  .noscript {
    background: var(--marigold-wash); border: 1px solid var(--marigold);
    border-radius: 14px; padding: 1rem 1.15rem; font-size: .9rem; margin-bottom: 1.2rem;
  }
  .fallback { margin-top: 1rem; }
  .fallback h3 { font-family: var(--maru); font-weight: 800; font-size: .95rem; margin: 1.1rem 0 .4rem; }
  .fallback li { font-size: .9rem; }
  .bvc-invite {
    margin: 1.8rem 0 .4rem; padding: 1.2rem 1.1rem; border-radius: 16px;
    background: var(--surface-2, #F3F7F9); border: 1px solid rgba(44,124,158,.22);
    text-align: center;
  }
  .bvc-invite-h { font-family: var(--maru); font-weight: 800; font-size: 1.05rem; margin: 0 0 .5rem; }
  .bvc-invite-b { font-size: .88rem; line-height: 1.7; color: var(--ink-soft, #63727B); margin: 0 0 .9rem; }
  .bvc-invite-btn {
    display: inline-block; background: #00853A; color: #fff; text-decoration: none;
    font-weight: 800; font-size: 1rem; border-radius: 999px; padding: .85rem 1.8rem;
    box-shadow: 0 6px 18px rgba(0,133,58,.28); min-height: 44px;
  }
  @media (max-width: 480px) { .bvc-invite-btn { display: block; } }
  .stamp { font-size: .8rem; color: var(--ink-faint); margin-top: 2rem; }
</style>
</head>
<body>
<nav class="bvnav" aria-label="サイト内">
  <div class="bvnav-in">
    <a class="bvnav-brand" href="/">ぼんぼやーじゅ通信</a>
    <div class="bvnav-links">
      <a href="/" class="bv-hide-sm">通信について</a>
      <a class="bvnav-cta" href="https://lin.ee/YtcfjnX" target="_blank" rel="noopener">LINE<span class="bv-lg">で受け取る</span></a>
    </div>
  </div>
${navSub('cal')}
</nav>
<header class="ghead">
  <div class="ghead-in">
    <div class="eyebrow">Bon Voyage,</div>
    <h1>おでかけカレンダー</h1>
  </div>
</header>

<main class="wrap">

  <noscript>
    <div class="noscript">このカレンダーは表示にJavaScriptを使っています。切っている場合は、下の一覧をご覧ください。</div>
  </noscript>

  <!-- 「読み込んでいます」は JS 側で入れる。noscript のときに残ると案内が二重になる -->
  <div id="cal"></div>

  <!-- ★カレンダーを見終わった直後。サイトの中でいちばん温度の高い場所。
       ここに案内が無かったので、カレンダーまで来た人が戻る道を持っていなかった
       （2026-09-21、トップ92に対してカレンダー18、カレンダーからの導線はナビの1つだけ） -->
  <aside class="bvc-invite">
    <p class="bvc-invite-h">このカレンダー、毎週おとどけしています。</p>
    <p class="bvc-invite-b">今週いくならどれか、天気に合わせて選んだものを、毎週水曜の朝に。<br>友だち追加だけで届きます。個人情報の入力は不要です。</p>
    <a class="bvc-invite-btn" href="https://lin.ee/YtcfjnX" target="_blank" rel="noopener">LINEで受け取る（無料）</a>
  </aside>

  <!-- JavaScript が動かない環境と、検索エンジン向けの一覧。中身は上のカレンダーと同じ。 -->
  <div class="fallback">
    <h2 class="bvc-tailhead">これからの予定（一覧）</h2>
${(() => {
  // JS無しの一覧は「これから8週間ぶん」に絞る（全期間を出すと数百行になり読めない）。
  // カレンダー本体（JSが動く側）は台帳の全期間を持っている。
  const FALLBACK_TO = new Date(Date.parse(today + 'T00:00:00Z') + 56 * 86400000)
    .toISOString().slice(0, 10);
  const byDate = {};
  for (const e of pub) {
    if (e.tentative) continue;
    for (const d of e.dates) if (d >= today && d <= FALLBACK_TO) (byDate[d] ||= []).push(e);
  }
  // 本体（カレンダー）と同じ「子連れで行きやすい順」に揃える。
  // 順序が違うと、JSの有無で並びが変わって混乱する。
  const pt = { '◎': 3, '○': 2, '△': 1, '✕': 0, x: 0 };
  const score = (e) => {
    const a = e.ages || {};
    if (a.baby || a.pre || a.elem) return (pt[a.baby] || 0) + (pt[a.pre] || 0) + (pt[a.elem] || 0);
    if (a.overall) {
      if (/✕|x/.test(a.overall)) return 0;
      if (/^◎/.test(a.overall)) return 9;
      if (/△\s*[〜~]\s*○|○\s*[〜~]\s*△/.test(a.overall)) return 4;
      if (/^○/.test(a.overall)) return 6;
      if (/^△/.test(a.overall)) return 3;
    }
    return 1;
  };
  for (const d of Object.keys(byDate)) byDate[d].sort((a, b) => score(b) - score(a));
  const days = Object.keys(byDate).sort();
  // JS が動かないときに出る一覧。カレンダー側にあるものは全部入れる
  //（締切・会期・日程未確定を落としていて、本体と食い違っていた）
  const extra = [];
  const dl = pub.concat(deadlineOnly).filter((e) => e.deadline && e.deadline.date >= today);
  if (dl.length) {
    extra.push('    <h3>申込の締切</h3>\n    <ul>' +
      dl.sort((a, b) => a.deadline.date.localeCompare(b.deadline.date)).map((e) =>
        `<li>${esc(jpDay(e.deadline.date))} まで — ${esc(e.name)}${e.when ? `（開催 ${esc(e.when)}）` : ''}</li>`).join('') +
      '</ul>');
  }
  if (spans.length) {
    extra.push('    <h3>会期中ずっと見られるもの</h3>\n    <ul>' +
      spans.map((e) => `<li>${esc(e.name)}${e.span && e.span.to ? `（${esc(jpDay(e.span.to))} まで）` : ''}</li>`).join('') +
      '</ul>');
  }
  const tent = pub.filter((e) => e.tentative);
  if (tent.length) {
    extra.push('    <h3>日程がまだ確定していないもの</h3>\n    <p class="lead">例年の時期から拾ったものです。公式で確認してからお出かけください。</p>\n    <ul>' +
      tent.map((e) => `<li>${esc(e.name)}（${esc(e.when || '')}）</li>`).join('') +
      '</ul>');
  }
  if (!days.length) return '    <p class="lead">いまのところ、確定した予定はありません。</p>\n' + extra.join('\n');
  return days
    .map((d) => {
      const label = jpDay(d);
      const items = byDate[d]
        .map(
          (e) =>
            `      <li>${esc(e.name)}${
              (e.programs && e.programs[d])
                ? `（${esc(e.programs[d].label)} ${esc(e.programs[d].start)}〜${esc(e.programs[d].end || '')}）`
                : e.start ? `（${esc(e.start)}〜${e.timeUncertain ? '・時間は要確認' : ''}）` : ''
            }${
              e.place ? ` — ${esc(e.place.split(/[、(]/)[0])}` : ''
            }${e.url ? ` <a href="${esc(e.url)}" target="_blank" rel="noopener">公式</a>` : ''}</li>`
        )
        .join('\n');
      return `    <h3>${label}</h3>\n    <ul>\n${items}\n    </ul>`;
    })
    .join('\n') + (extra.length ? '\n' + extra.join('\n') : '');
})()}
  </div>

  <p class="stamp">情報の更新日: ${esc(src.generated)}　※日程・料金は変わることがあります。おでかけ前に各公式でご確認ください。</p>
  <div class="nav-pills">
    <a href="/">通信について</a>
    <a href="/map.html">おでかけマップ</a>
    <a href="/entei.html">こだいら幼稚園だより（幼稚園・こども園）</a>
    <a href="/teirei.html">児童館・図書館の定例</a>
    <a href="/issues.html">バックナンバー</a>
    <a href="/#contact">お問い合わせ</a>
  </div>

  <a class="back" href="/">← ぼんぼやーじゅ通信のトップへ</a>
</main>

<footer>
  <div class="fmark">ぼんぼやーじゅ通信</div>
  <a href="/tokushoho.html">免責事項・個人情報の取り扱い</a><br>
  © 2026 ぼんぼやーじゅ通信
</footer>

<script src="/assets/bv-calendar.js"></script>
<script>
document.getElementById('cal').innerHTML = '<p class="lead" id="loading">読み込んでいます…</p>';
fetch('/data/events-public.json', { cache: 'no-cache' })
  .then(function (r) { return r.json(); })
  .then(function (data) {
    // ★先に描く。描けてから一覧を畳む。
    //   逆にすると、mount が落ちたときに「読み込めませんでした」とだけ出て
    //   下の一覧まで消え、ページが完全な行き止まりになる（2026-09-05 に発生）。
    BVCalendar.mount(document.getElementById('cal'), data, {
      // この頁は見出しが h1 だけ（一覧の h2 はJSが動くと隠れる）。月の見出しを h3 に
      // すると h1→h3 の飛びになるので h2 で出す。
      monthLevel: 2,
      // 🆕 2026-12-06「行く予定」ボタン（年齢別ページと同じ数。オーナー「カレンダーとも連携してほしい」）。url が空なら出ない
      going: ${JSON.stringify(GOING.url ? { url: GOING.url, min: GOING_MIN } : null)},
    });
    if (data && data.events && data.events.length) {
      document.querySelector('.fallback').hidden = true;
    }
  })
  .catch(function (e) {
    // 読み込みに失敗しても一覧は残っている（上で畳んでいないため）
    if (window.console) console.error('カレンダーを描けませんでした:', e);
    var l = document.getElementById('loading');
    if (l) l.textContent = 'カレンダーを読み込めませんでした。下の一覧をご覧ください。';
    var f = document.querySelector('.fallback');
    if (f) f.hidden = false;
  });
</script>
</body>
</html>
`;

writeFileSync(OUT, page);
console.log(`wrote ${OUT}`);
console.log(`  公開: ${pub.length}件（うち暫定 ${pub.filter((e) => e.tentative).length}件）/ 会期もの ${spans.length}件 / 締切だけ ${deadlineOnly.length}件`);
console.log(`wrote ${OUT_JSON}（★公開される。台帳の内部メモが入っていないことを必ず確認する）`);

if (internalLeaks.length) {
  console.log('');
  console.log(`🔴 内部の判断が公開データに ${internalLeaks.length}件 出ています。台帳の書き方を直してください。`);
  for (const l of internalLeaks) {
    console.log(`   ${l.id} の「${l.field}」に「${l.word}」— ${l.text}`);
  }
  console.log('   直し方: 読者に見せる行には結果だけを書き、理由は「- 内部メモ: 〜」の行に移す。');
  console.log('   （読者向けの行から拾われるのは 費用/料金/内容/子連れ/日時/場所/対象/割引/時間）');
} else {
  console.log('  ✅ 内部の判断が公開データに出ていないことを確認しました。');
}

// ───────────────────────────────────────────────────────────────
// トップページのヒーローにある2つ目のボタンを、今週末の件数つきに差し替える。
//
// なぜ件数を出すか（2026-09-21）:
//   「おでかけカレンダー」という言葉だけでは、中に何があるか伝わらない。
//   実測でトップ92訪問に対してカレンダー18。中身ではなく、たどり着けていなかった。
//   件数が出ていれば「中に何かある」と分かる。
//
// 🔴 手で書かない。号ごとに数が変わるので、必ずここから入れる。
//    0件のときは数字を出さない（「0件」と書いたボタンは、押さない理由になる）。
// ───────────────────────────────────────────────────────────────
{
  const HOME = 'docs/homepage/index.html';
  const d = new Date(Date.now() + 9 * 3600 * 1000); // JST
  const iso = (x) => x.toISOString().slice(0, 10);
  const dow = d.getUTCDay(); // 0=日 6=土

  // 「今週末」= 次に来る土日。土曜なら今日と明日、日曜なら今日だけ。
  const weekend = [];
  if (dow === 6) {
    weekend.push(iso(d), iso(new Date(d.getTime() + 864e5)));
  } else if (dow === 0) {
    weekend.push(iso(d));
  } else {
    const sat = new Date(d.getTime() + (6 - dow) * 864e5);
    weekend.push(iso(sat), iso(new Date(sat.getTime() + 864e5)));
  }

  // 同じイベントが土日にまたがっても1件として数える
  const ids = new Set();
  for (const e of pub) for (const x of e.dates || []) if (weekend.includes(x)) ids.add(e.id);
  const n = ids.size;

  // 2026-11-29 作り直し: ヒーローは LINE のボタンが主役。こちらは下の「今週末」へ降りる静かなリンク
  const label = n > 0 ? `今週末の予定 ${n}件 ↓` : 'カレンダーを見る →';
  // 🔒 目印のコメントは公開ページのソースに出る。スクリプト名・ファイル名を書かない（CLAUDE.md「公開物に書かないこと」）
  const block =
    // 2026-11-29 オーナー「すぐ下に予定があるので、今週末の予定のボタン不要」→ 目印だけ残して、ボタンは出さない
    '      <!-- HERO-CAL:START 自動で書き換わる。手で直さない -->\n' +
    '      <!-- HERO-CAL:END -->';

  // PCのトップの「今週末のおでかけ」（2026-10-26 オーナー: PCは3列に。スマホには出さない）。
  //   上のボタンの件数と同じ「今週末」から、日付・時間の順に7件まで。0件なら欄ごと出さない
  const AGE_JA = { baby: '赤ちゃん', pre: '未就学', elem: '小学生' };
  const ageNames = (ks) => (ks.length === 3 ? '赤ちゃん〜小学生' : ks.map((k) => AGE_JA[k]).join('・'));
  const fit = (a = {}) => {
    const best = Object.keys(AGE_JA).filter((k) => a[k] === '◎');
    const ok = Object.keys(AGE_JA).filter((k) => a[k] === '○');
    return best.length ? `◎ ${ageNames(best)}` : ok.length ? `○ ${ageNames(ok)}` : '';
  };
  const WDJ = '日月火水木金土';
  const md = (x) => { const [, m, dd] = x.split('-').map(Number); return { md: `${m}/${dd}`, wd: WDJ[new Date(x + 'T00:00:00Z').getUTCDay()] }; };
  const sortKey = ({ e, day }) => day + (e.start || '99:99').padStart(5, '0');
  const bestCount = (e) => Object.keys(AGE_JA).filter((k) => (e.ages || {})[k] === '◎').length;
  // 土日どちらの催しも出るように、日ごとに枠を分ける（土曜だけで7件が埋まっていた）。
  // 日の中では、◎の年齢が多い（＝どの家庭にも向く）ものから
  const perDay = Math.ceil(7 / weekend.length);
  const wkList = weekend
    .flatMap((day) => pub
      .filter((e) => !e.pr) // 協賛（紹介型）の催しは、トップの週末欄には出さない（出すのは年齢別ページとカレンダー）
      .filter((e) => (e.dates || []).filter((x) => weekend.includes(x)).sort()[0] === day)
      .map((e) => ({ e, day }))
      .sort((a, b) => bestCount(b.e) - bestCount(a.e) || sortKey(a).localeCompare(sortKey(b)))
      .slice(0, perDay))
    .slice(0, 7)
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const placeShort0 = (p = '') => p.split(/[（(／/—–]/)[0].trim().slice(0, 22);
  // 会場の名前に市の名前が無ければ、会場の書きぶりから市を拾って（西東京）のように添える（行き先は「市名は括弧で添える」）。
  // 拾えないときは何も足さない（推測で書かない）
  const CITIES = ['小平', '東村山', '西東京', '東久留米', '小金井', '国分寺', '立川', '武蔵野', '三鷹', '府中', '清瀬', '国立', '調布', '東大和', '武蔵村山', '昭島', '日野', '多摩', '稲城', '狛江', '町田', '八王子', '青梅', '福生', '羽村', 'あきる野', '瑞穂', '所沢', '新座', '狭山', '入間', '朝霞', '和光', '練馬', '杉並', '中野', '新宿', '渋谷', '世田谷', '千代田', '文京', '台東', '江東', '墨田', '品川', '目黒', '大田', '豊島', '板橋', '荒川', '足立', '葛飾', '江戸川'];
  const cityOf = (e) => {
    const src = `${e.place || ''} ${e.name || ''}`;
    let best = null;
    for (const c of CITIES) { const i = src.search(new RegExp(`${c}(市|区)(?!民|立|役所)`)); if (i >= 0 && (!best || i < best.i)) best = { c, i }; }
    if (!best) for (const c of CITIES) { const i = src.search(new RegExp(`${c}(市|区)`)); if (i >= 0 && (!best || i < best.i)) best = { c, i }; }
    return best ? best.c : '';
  };
  const placeShort = (p = '', e = {}) => { const s = placeShort0(p); const c = cityOf(e); return c && s && !s.includes(c) ? `${s}（${c}）` : s; };
  const free = (c = '') => (/^入場無料/.test(c) ? '入場無料' : /^無料/.test(c) ? '無料' : '');
  // 年齢は ◎ の子を絵で（文字を減らす）。◎ が無ければ ○
  const ICON = { baby: '👶', pre: '🧒', elem: '🎒' };
  // 3つの年齢の目安を、号と同じ書き方で（👶△ 🧒◎ 🎒◎）。✕と目安なしは出さない
  const fitIcons = (a = {}) => Object.keys(ICON).filter((k) => ['◎', '○', '△'].includes(a[k])).map((k) => `${ICON[k]}${a[k]}`).join(' ');
  const wkItems = wkList.map(({ e, day }) => {
    const sub = [placeShort(e.place, e), free(e.cost)].filter(Boolean).join('・');
    const f = fitIcons(e.ages);
    // 名前の終わりの（会場名）は、下の行に会場があるので外す（文字を減らす）
    const nm = e.name.replace(/\s*[（(][^（）()]*[）)]\s*$/, '') || e.name;
    // 押すと、カレンダーのその日が開く（#日付）
    const okAges = Object.keys(ICON).filter((k) => ['◎', '○'].includes((e.ages || {})[k])).join(' ');
    return { day, html: `        <li data-ages="${okAges}"><a href="/calendar.html#${day}"><span class="wk-tm">${e.start ? esc(e.start) : '<small>終日</small>'}</span><span class="wk-t"><b>${esc(nm)}</b><small>${esc(sub)}</small>${f ? `<span class="wk-fit" aria-label="${esc(Object.keys(ICON).filter((k) => ['◎', '○', '△'].includes((e.ages || {})[k])).map((k) => `${AGE_JA[k]} ${({ '◎': 'ぴったり', '○': 'だいじょうぶ', '△': 'ひと工夫' })[e.ages[k]]}`).join('・'))}">${esc(f)}</span>` : ''}</span></a></li>` };
  });
  // 日ごとに見出しを1つ（同じ日付の札を並べない）
  const wkGroups = weekend.filter((d) => wkItems.some((x) => x.day === d)).map((d) => {
    const sun = new Date(d + 'T00:00:00Z').getUTCDay() === 0;
    return `      <div class="wk-g" data-day="${d}"><h3 class="wk-day${sun ? ' sun' : ''}">${md(d).md}<small>（${md(d).wd}）</small></h3>\n      <ul class="wk-list">\n${wkItems.filter((x) => x.day === d).map((x) => x.html).join('\n')}\n      </ul></div>`;
  });
  const wkDays = weekend.map((x) => `${md(x).md}(${md(x).wd})`).join('・');
  const wkBlock =
    '    <!-- WEEKEND:START 自動で書き換わる。手で直さない -->\n' +
    (wkItems.length
      ? '    <section class="wk" id="weekend" aria-labelledby="wk-h"><div class="in">\n' +
        `      <h2 class="h2" id="wk-h">今週末のおでかけ</h2>\n` +
        `      <div class="wk-f" role="group" aria-label="しぼる"><button type="button" data-f="" aria-pressed="true">すべて</button>${weekend.length > 1 ? weekend.map((d) => `<button type="button" data-f="d:${d}" aria-pressed="false">${md(d).wd}</button>`).join('') : ''}<button type="button" data-f="a:baby" aria-pressed="false">👶 赤ちゃん</button><button type="button" data-f="a:pre" aria-pressed="false">🧒 未就学</button><button type="button" data-f="a:elem" aria-pressed="false">🎒 小学生</button></div>\n` +
        '      <p class="wk-key"><span>◎ ぴったり</span> <span>○ だいじょうぶ</span> <span>△ ひと工夫</span></p>\n' +
        `${wkGroups.join('\n')}\n` +
        '      <p class="wk-none" hidden>この条件の予定は、カレンダーで先の週もどうぞ</p>\n' +

        `      <a class="more" href="/calendar.html">${ids.size > wkItems.length ? `ほかに${ids.size - wkItems.length}件。カレンダーで見る` : 'カレンダーで先の予定まで見る'}</a>\n` +
        '    </div></section>\n'
      : '') +
    '    <!-- WEEKEND:END -->';

  function numsHtml() {
    const today = iso(d);
    const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
    const upcoming = pub.filter((e) => (e.dates || []).some((x) => x >= today)).length;
    const deadlines = pub.filter((e) => e.deadline && e.deadline.date && e.deadline.date >= today).length;
    const cafes = ((readJson('data/cafes.json') || {}).cafes || []).filter((c) => c.pages).length;
    const places = ((readJson('data/teirei.json') || {}).sections || []).reduce((n, x) => n + ((x.places || x.items || []).length), 0);
    const spots = (readJson('data/map-spots.json') || []).length;
    let readers = null;
    // 2026-11-29 オーナー: 読者の数は LINE の分析のスクショの数（data/readers.json）。無ければ協賛のご案内の数
    const rj = readJson('data/readers.json');
    if (rj && rj.count) { const [, m, dd] = String(rj.at || '').split('-').map(Number); readers = { n: String(rj.count), at: m ? `${m}月${dd}日` : '' }; }
    if (!readers) try {
      const k = readFileSync('docs/homepage/kyosan/index.html', 'utf8');
      const v = k.match(/<div class="val">(\d+)<small>人<\/small><\/div>/);
      const at = k.match(/数字は(\d+月\d+日)時点/);
      if (v) readers = { n: v[1], at: at ? at[1] : '' };
    } catch { /* 協賛のページが無ければ、読者の数は出さない */ }
    const li = (n, unit, label, note = '') => `      <li><b>${n}<small>${unit}</small></b><span>${label}${note ? `<em>${note}</em>` : ''}</span></li>\n`;
    return '    <!-- NUMS:START 自動で書き換わる。手で直さない -->\n    <ul class="nums">\n' +
      (readers ? li(readers.n, '人', 'LINEで毎週届いている人', readers.at ? `（${readers.at}時点）` : '') : '') +
      (upcoming ? li(upcoming, '件', '<a href="/calendar.html">これからの親子の催し</a>') : '') +
      (deadlines ? li(deadlines, '件', '申込の締切がこれから来るもの') : '') +
      (spots ? li(spots, 'か所', '<a href="/map.html">マップのおでかけ先</a>') : '') +
      (places ? li(places, 'か所', '<a href="/teirei.html">児童館・図書館・こども広場</a>') : '') +
      (cafes ? li(cafes, '軒', '<a href="/cafe.html">子連れで入りやすいカフェ</a>') : '') +
      '    </ul>\n    <!-- NUMS:END -->';
  }

  try {
    const home0 = readFileSync(HOME, 'utf8');
    const reWk = /[ \t]*<!-- WEEKEND:START[\s\S]*?<!-- WEEKEND:END -->/;
    if (!reWk.test(home0)) console.log('  ⚠️ トップページに WEEKEND の目印がありません。「今週末のおでかけ」は差し替えていません。');
    let home = reWk.test(home0) ? home0.replace(reWk, wkBlock) : home0;
    // 2026-11-29 PCトップの「数字で見る」（オーナー「事業者がおっとなるように」）。台帳・カフェ・定例・マップの数から組む。手で書かない。
    //   読者の数だけは、協賛のご案内（/kyosan/）に書いてある数と日付をそのまま使う（ふたつのページで数がずれないように）
    const reNums = /[ \t]*<!-- NUMS:START[\s\S]*?<!-- NUMS:END -->/;
    if (reNums.test(home)) home = home.replace(reNums, numsHtml());
    if (home !== home0) console.log(`  PCトップの「今週末のおでかけ」: ${wkItems.length}件（${wkDays}）`);
    const re = /[ \t]*<!-- HERO-CAL:START[\s\S]*?<!-- HERO-CAL:END -->/;
    if (!re.test(home)) {
      if (home !== home0) writeFileSync(HOME, home);
      console.log('  ⚠️ トップページに HERO-CAL の目印がありません。ボタンは差し替えていません。');
    } else {
      const next = home.replace(re, block);
      if (next !== home0) {
        writeFileSync(HOME, next);
        console.log(`wrote ${HOME}（ヒーローのボタン: 「${label}」／${weekend.join('・')}）`);
      } else {
        console.log(`  ヒーローのボタンは変更なし（「${label}」）`);
      }
    }
  } catch (e) {
    console.log(`  ⚠️ トップページを更新できませんでした: ${e.message}`);
  }
}
