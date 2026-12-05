/* ぼんぼやーじゅ通信 — おでかけカレンダー（描画のみ）
 *
 * 使い方:
 *   BVCalendar.mount(el, data, { monthLevel })
 *     el    … 描画先の要素
 *     data  … { generated, events[], standing[], byDate{}, upcomingCount? }
 *
 * このファイルには予定の中身を持たない。データは
 *   - 公開ページ: data/events-public.json を fetch
 *   - 合言葉つきのページ: 復号した中身の中の <script type="application/json"> から読む
 */
(function (global) {
  'use strict';

  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  var MS_DAY = 86400000;

  // ---- 小道具 ---------------------------------------------------------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // 協賛（紹介型）の催しの名前の前に付ける札
  function prTag(e) { return e && e.pr ? '<span class="bvc-prtag">PR</span>' : ''; }
  function iso(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function parseISO(s) {
    var p = s.split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  function fmtDay(s) {
    var d = parseISO(s);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日(' + WD[d.getDay()] + ')';
  }
  function todayISO() { return iso(new Date()); }

  // その日の実際の開始・終了。台帳の「※23日は16:00まで」を反映する。
  // これを見ないと、読者のカレンダーに1時間ずれた終了時刻が入る。
  function timesFor(ev, date) {
    var ex = (ev.exceptions || {})[date] || {};
    var pg = (ev.programs || {})[date];
    if (pg) {
      // その日だけのプログラム。ほかの日には時刻を出さない
      return { start: pg.start, end: pg.end, program: pg.label, exception: false };
    }
    return { start: ex.start || ev.start, end: ex.end || ev.end, exception: !!(ex.start || ex.end) };
  }
  // 終了時刻が台帳に無いとき、カレンダーには何か入れないといけない。
  // 勝手に2時間で置くのは構わないが、置いたことを黙っていてはいけない。
  var GUESS_HOURS = 2;

  // ---- カレンダー登録リンク --------------------------------------------------
  // Googleカレンダーのテンプレートリンク。ログイン済みならワンタップで保存できる。
  function gcalURL(ev, date, slot) {
    var t = slot ? { start: slot.start, end: slot.end, exception: false } : timesFor(ev, date);
    var dates;
    if (t.start) {
      var s = date.replace(/-/g, '') + 'T' + t.start.replace(':', '') + '00';
      var endT = t.end || addHours(t.start, GUESS_HOURS);
      var endDate = date;
      // 終了が開始より前なら日付をまたいだと見なす
      if (endT < t.start) endDate = iso(new Date(parseISO(date).getTime() + MS_DAY));
      dates = s + '/' + endDate.replace(/-/g, '') + 'T' + endT.replace(':', '') + '00';
    } else {
      // 終日。Googleの終日指定は終了日を翌日にする
      var next = iso(new Date(parseISO(date).getTime() + MS_DAY));
      dates = date.replace(/-/g, '') + '/' + next.replace(/-/g, '');
    }
    var q = new URLSearchParams({
      action: 'TEMPLATE',
      text: ev.name + (slot && slot.label ? '（' + slot.label + '）' : ''),
      dates: dates,
      ctz: 'Asia/Tokyo',
      location: ev.place || ev.mapq || '',
      details: detailsText(ev, date, slot),
    });
    return 'https://calendar.google.com/calendar/render?' + q.toString();
  }
  function addHours(hhmm, h) {
    var p = hhmm.split(':');
    var t = (Number(p[0]) + h) % 24;
    return pad(t) + ':' + p[1];
  }
  function detailsText(ev, date, slot) {
    var out = [];
    var t = date ? timesFor(ev, date) : { exception: false };
    // 未確認・推定はいちばん先に書く。読者のカレンダーに黙って入れない。
    if (ev.tentative) out.push('⚠️ 日程が未確定です。公式で確認してください');
    if (ev.timeUncertain) out.push('⚠️ 時間は例年の目安で、今年の確定時刻ではありません。公式で確認してください');
    if (ev.lastEntry) out.push(ev.lastEntry);
    if (t.program) out.push('この日は「' + t.program + '」の時間です（' + t.start + (t.end ? '〜' + t.end : '') + '）');
    if (!slot && t.start && !t.end) {
      out.push('⚠️ 終了時刻は公表されていません。カレンダーには' + GUESS_HOURS + '時間で仮置きしています');
    }
    if (ev.caution) out.push('⚠️ ' + ev.caution);
    if (slot && slot.label) out.push('枠: ' + slot.label + '（' + slot.start + '〜' + slot.end + '）');
    if (t.exception) out.push('この日は ' + (t.start || ev.start || '') + '〜' + (t.end || '') + ' です');
    // ★開催日が多い催しの子連れメモは催し全体の話。その日の説明として読むと矛盾する
    //   （8/29 の説明欄に「お盆期間の平日に行けるのが強み」と入っていた）。
    //   カード側は「この催しについて」と付けて回避しているので、説明欄も揃える。
    if (ev.rainDates && ev.rainDates.length) {
      out.push('☔ 雨天のときは ' + ev.rainDates.map(fmtDay).join('・') + ' に順延');
    }
    if (ev.contact && (ev.contact.tel || ev.contact.mail)) {
      out.push('申込・問合せ: ' + [ev.contact.who, ev.contact.tel, ev.contact.mail].filter(Boolean).join(' '));
    }
    if (ev.kidsNote) {
      out.push(((ev.totalDates || (ev.dates || []).length) > 3 ? 'この催しについて: ' : '') + ev.kidsNote);
    }
    else if (ev.summary) out.push(ev.summary);
    if (ev.cost) out.push('料金: ' + ev.cost);
    if (ev.target) out.push('対象: ' + ev.target);
    if (ev.deadline) out.push('申込: ' + ev.deadline.raw);
    if (safeURL(ev.url)) out.push('🔗 ' + safeURL(ev.url));
    if (ev.mapq) out.push('📍 ' + mapURL(ev.mapq));
    out.push('— ぼんぼやーじゅ通信');
    return out.join('\n');
  }
  function mapURL(q) {
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
  }
  // href に入れてよいURLだけを通す。javascript: や data: は落とす。
  // 台帳側でも http(s) に限っているが、描画側でも止める（二重にする）。
  function safeURL(u) {
    return typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : '';
  }

  // 1日ぶんの VEVENT。まとめ保存でも同じ形を使い回す。
  function icsEvent(ev, date, slot) {
    var stamp = date.replace(/-/g, '');
    var t = slot ? { start: slot.start, end: slot.end, exception: false } : timesFor(ev, date);
    var when;
    if (t.start) {
      var endT = t.end || addHours(t.start, GUESS_HOURS);
      when = [
        'DTSTART;TZID=Asia/Tokyo:' + stamp + 'T' + t.start.replace(':', '') + '00',
        'DTEND;TZID=Asia/Tokyo:' + stamp + 'T' + endT.replace(':', '') + '00',
      ];
    } else {
      var next = iso(new Date(parseISO(date).getTime() + MS_DAY)).replace(/-/g, '');
      when = ['DTSTART;VALUE=DATE:' + stamp, 'DTEND;VALUE=DATE:' + next];
    }
    // DTSTAMP は RFC 5545 の必須項目。無いと取り込みを拒むカレンダーがある。
    var now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    return [
      'BEGIN:VEVENT',
      'DTSTAMP:' + now,
      // ★日・枠ごとに UID を分ける。同じ UID は「同じ予定の更新」なので、
      //   2件目を取り込むと1件目が消える（兄弟で別の部に申し込む家庭で困る）。
      'UID:' + ev.id + '-' + stamp + (slot ? '-' + slot.start.replace(':', '') : '') + '@bonvoya.nicomaru.tokyo',
      'SUMMARY:' + icsEsc(ev.name + (slot && slot.label ? '（' + slot.label + '）' : '')),
      (ev.place || ev.mapq) ? 'LOCATION:' + icsEsc(ev.place || ev.mapq) : '',
      'DESCRIPTION:' + icsEsc(detailsText(ev, date, slot)),
    ].filter(Boolean).concat(when, ['END:VEVENT']);
  }

  // カレンダーのファイル(.ics)。iPhone/Apple はもちろん、Google に直接入れたくない人の逃げ道。
  // dates に複数渡すと、その日ぶんをまとめて1つのファイルに入れる
  //（5日間の催しを1日ずつ登録させるのは手間なので）。
  function icsBlobURL(ev, dates, slot) {
    var list = Array.isArray(dates) ? dates : [dates];
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//bonvoyage-tsushin//JP', 'CALSCALE:GREGORIAN',
      // TZID を使うなら VTIMEZONE の定義が必要（厳格なパーサが弾く）。日本は夏時間なし。
      'BEGIN:VTIMEZONE', 'TZID:Asia/Tokyo',
      'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900',
      'TZNAME:JST', 'END:STANDARD', 'END:VTIMEZONE',
    ];
    list.forEach(function (d) { lines = lines.concat(icsEvent(ev, d, slot)); });
    lines.push('END:VCALENDAR');
    return URL.createObjectURL(new Blob([foldICS(lines.join('\r\n') + '\r\n')], { type: 'text/calendar;charset=utf-8' }));
  }
  // RFC 5545 は1行75オクテットまで。超える行は CRLF + 空白1つで折り返す。
  // マルチバイト文字の途中で切らないよう、UTF-8のバイト数で数える。
  function foldICS(text) {
    return text.split('\r\n').map(function (line) {
      var bytes = new TextEncoder().encode(line);
      if (bytes.length <= 75) return line;
      var out = [], cur = '', curLen = 0, limit = 75;
      for (var ch of line) {
        var n = new TextEncoder().encode(ch).length;
        if (curLen + n > limit) { out.push(cur); cur = ''; curLen = 0; limit = 74; }
        cur += ch; curLen += n;
      }
      if (cur) out.push(cur);
      return out.join('\r\n ');
    }).join('\r\n');
  }

  function icsEsc(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }

  // ---- 年齢の目安 -----------------------------------------------------------
  function agesHTML(a) {
    if (!a) return '';
    var parts = [];
    if (a.baby) parts.push('👶' + esc(a.baby));
    if (a.pre) parts.push('🧒' + esc(a.pre));
    if (a.elem) parts.push('🎒' + esc(a.elem));
    if (parts.length) return '<span class="bvc-ages">' + parts.join(' ') + '</span>';
    // 古い書式は年齢ごとに分かれておらず、総合評価だけ。
    // ★否定的な評価（✕に近い△）を落とすと、混雑が激しい催しが中立に見える。
    if (a.overall) {
      var hard = /✕|x/.test(a.overall);
      return '<span class="bvc-ages' + (hard ? ' is-hard' : '') + '">子連れ ' + esc(a.overall) +
        (hard ? '（混雑が激しく、小さい子には負担）' : '') + '</span>';
    }
    return '';
  }

  // ---- イベント1件のカード --------------------------------------------------
  // 台帳の日時欄に枠が2つ以上ある（「①…10:00〜12:00 ②…13:00〜16:00」「小学1・2年の部…／3・4年の部…」）
  // ときは、最初の枠だけを見出しに出すと別の枠に申し込む人には誤りになる。全文を併記する。
  function hasMultipleSlots(ev) {
    if (!ev.when) return false;
    var w = String(ev.when).replace(/[〜～]/g, '~');
    var ranges = w.match(/\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2}/g) || [];
    return ranges.length > 1 || /[①②③]|の部/.test(w);
  }

  // 「①体験会 10:00~12:00 ②交流大会 13:00~16:00」「小学1・2年の部 9:30~11:30 / 3・4年の部 13:00~15:00」
  // を、名前つきの枠に割る。
  function padTime(t) {
    var p = String(t).split(':');
    return pad(p[0]) + ':' + p[1];
  }

  // 「9/22(火)23(水)ほおずき市17:00~21:00、9/24(木)25(金)阿波踊り19:00~21:00」のような
  // 書き方から、枠（時間帯）とその枠がどの日のものかを取り出す。
  // ★日付を落としてはいけない。前は時刻だけを持っていたため、会期4日ぜんぶに
  //   両方のボタンが出て、「25(金)阿波踊り」を押すと 9/22 が登録された
  //   （ボタンの文字と、実際にカレンダーに入る日が食い違っていた）。
  function parseSlots(when, dates) {
    if (!when) return [];
    var w = String(when).replace(/[〜～]/g, '~');
    var out = [];
    var re = /([^\/／、,]*?)\s*(\d{1,2}:\d{2})\s*~\s*(\d{1,2}:\d{2})/g;
    var m;
    var lastEnd = 0;
    while ((m = re.exec(w)) !== null) {
      var head = m[1] || '';
      // その枠の直前の文（前の枠の終わりから、この枠の時刻まで）に出てくる日付を集める
      var seg = w.slice(lastEnd, m.index + head.length);
      lastEnd = re.lastIndex;
      // 先頭の日付や丸数字は、何個あっても落とす。1回だけだと
      // 「9/22(火)23(水)ほおずき市」→「23(水)ほおずき市」と、選んだ日と違う日付が
      // ボタンの文字に残る（登録される日は正しくても、読む人が混乱する）。
      var label = head;
      for (var g = 0; g < 6; g++) {
        var before = label;
        label = label
          .replace(/^[\s・･、,①②③④⑤⑥]+/, '')
          .replace(/^\d{1,2}\s*\/\s*\d{1,2}\s*(?:\([^)]*\))?\s*/, '')   // 「9/6(日) 」
          .replace(/^\d{1,2}\s*\([^)]*\)\s*/, '');                     // 「6(日) 」
        if (label === before) break;
      }
      label = label.replace(/[\s・･]+$/, '').trim();
      out.push({
        label: label || m[2] + 'の回',
        start: padTime(m[2]),
        end: padTime(m[3]),
        dates: slotDates(seg, dates),
      });
    }
    return out;
  }

  // 文の中の「9/22」「22(火)」を、その催しが持っている日付に突き合わせる。
  // 突き合わない（日付の手がかりが無い）ときは空にして、全日に出す扱いにする。
  function slotDates(seg, dates) {
    if (!dates || !dates.length) return [];
    var hits = [];
    var re = /(\d{1,2})\s*\/\s*(\d{1,2})|(\d{1,2})\s*\(/g;
    var m, lastMonth = null;
    while ((m = re.exec(seg)) !== null) {
      var mo, da;
      if (m[1]) { mo = Number(m[1]); da = Number(m[2]); lastMonth = mo; }
      else { mo = lastMonth; da = Number(m[3]); }
      dates.forEach(function (d) {
        var pm = Number(d.slice(5, 7)), pd = Number(d.slice(8, 10));
        if (pd === da && (mo == null || pm === mo) && hits.indexOf(d) < 0) hits.push(d);
      });
    }
    return hits;
  }

  // ---- 行く予定（2026-12-06）-------------------------------------------------
  // オーナー「行く予定ボタンは年齢別だけでなく、カレンダーとも連携してほしい」。
  // 年齢別ページと同じ鍵（ev.gk）・同じ数・同じ「押した」の記憶（localStorage の bv_going）。
  // 置き場所は「カレンダーに追加」の並びの先頭（カードを縦に伸ばさない。幅の狭い画面では絵だけ）。終わった日・日程が未確定のものには出さない
  var GO = null;   // { url, min } … mount の opts.going
  function goBtnHTML(ev) {
    if (!GO || !ev.gk || ev.tentative || !(ev.dates || []).length) return '';
    return '<button class="bvc-btn bvc-go" type="button" data-k="' + esc(ev.gk) + '" data-n="' + esc(ev.name) + '"' +
      ' aria-pressed="false" aria-label="行く予定（' + esc(ev.name) + '）" title="行く予定"' +
      ' data-goatcounter-click="' + esc('行く予定(カレンダー)｜' + ev.name) + '">' +
      '<img src="/assets/brand/mascot-tanuki-go.png" width="24" height="24" alt="">' +
      '<span class="bvc-golabel">行く予定</span><span class="bvc-gon" aria-hidden="true"></span></button>';
  }
  function setupGoing(root) {
    var counts = {}, asked = {}, mine = {}, timer = null, toastT = null;
    try { mine = JSON.parse(localStorage.getItem('bv_going') || '{}') || {}; } catch (e) { /* 覚えられなくても動く */ }
    function save() { try { localStorage.setItem('bv_going', JSON.stringify(mine)); } catch (e) { /* 同上 */ } }
    function paint(b) {
      var k = b.getAttribute('data-k'), on = !!mine[k], n = counts[k] || 0;
      b.setAttribute('aria-pressed', String(on));
      var g = b.querySelector('.bvc-gon');
      if (g) g.textContent = n >= GO.min ? String(n) : '';
      b.setAttribute('title', (on ? '行く予定に入っています（もう一度押すと取り消し）' : '行く予定') + (n >= GO.min ? '・' + n + '人が行く予定' : ''));
    }
    function paintAll() {
      var bs = root.querySelectorAll('.bvc-go'), need = [];
      for (var i = 0; i < bs.length; i++) {
        var k = bs[i].getAttribute('data-k');
        paint(bs[i]);
        if (!asked[k] && need.indexOf(k) < 0) need.push(k);
      }
      // 数は、画面に出たぶんだけ聞く（URL が長くなりすぎないよう 40 件ずつ）
      for (var j = 0; j < need.length; j += 40) ask(need.slice(j, j + 40));
    }
    function ask(keys) {
      keys.forEach(function (k) { asked[k] = 1; });
      fetch(GO.url + '?keys=' + keys.join(','))
        .then(function (r) { return r.json(); })
        .then(function (d) {
          keys.forEach(function (k) { if (typeof d[k] === 'number') counts[k] = d[k]; });
          var bs = root.querySelectorAll('.bvc-go');
          for (var i = 0; i < bs.length; i++) paint(bs[i]);
        })
        .catch(function () { /* 数が取れなくても、押すことはできる */ });
    }
    function toast(msg) {
      var t = document.querySelector('.bvc-gotoast');
      if (!t) { t = document.createElement('p'); t.className = 'bvc-gotoast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
      t.textContent = msg; t.hidden = false;
      clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200);
    }
    // 日を選ぶ・絞り込むたびにカードが描き直される。新しく出たボタンに色と数を付ける
    if (window.MutationObserver) {
      new MutationObserver(function (ms) {
        for (var i = 0; i < ms.length; i++) {
          for (var j = 0; j < ms[i].addedNodes.length; j++) {
            var nd = ms[i].addedNodes[j];
            if (nd.nodeType === 1 && (nd.classList.contains('bvc-go') || nd.querySelector('.bvc-go'))) {
              clearTimeout(timer); timer = setTimeout(paintAll, 0); return;
            }
          }
        }
      }).observe(root, { childList: true, subtree: true });
    }
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.bvc-go');
      if (!b) return;
      var k = b.getAttribute('data-k'), d = mine[k] ? -1 : 1;
      if (d > 0) mine[k] = 'cal'; else delete mine[k];
      save();
      counts[k] = Math.max(0, (counts[k] || 0) + d);
      var bs = root.querySelectorAll('.bvc-go');
      for (var i = 0; i < bs.length; i++) if (bs[i].getAttribute('data-k') === k) paint(bs[i]);
      toast(d > 0 ? '行く予定に入れました。3人以上になると、ボタンに人数が出ます' : '行く予定を取り消しました');
      try {
        fetch(GO.url, { method: 'POST', mode: 'no-cors', body: JSON.stringify({ k: k, n: b.getAttribute('data-n'), d: d, i: '' }) });
      } catch (err) { /* 送れなくても画面は変わる */ }
    });
    paintAll();
  }

  function cardHTML(ev, date, opt) {
    var hName = (opt && opt.hName) || 'h5';   // 予定名の見出しの深さ（置かれ方で変わる）
    var past = opt && opt.past;
    var multiSlot = hasMultipleSlots(ev);
    var t = timesFor(ev, date);
    var when = '';
    // 枠が複数あるとき、1つのボタンで先頭の枠だけを入れると別の枠の人には誤りになる。
    // 枠ごとにボタンを分ける（「1・2年の部」「3・4年の部」など）。
    // ★その日に当たる枠だけに絞る。日付の手がかりが無い枠（「①体験会 10:00〜」など）は
    //   どの日にも出す。絞った結果が1つ以下なら、ふつうの1本のボタンに戻す。
    var allSlots = multiSlot ? parseSlots(ev.when, ev.dates) : [];
    var slots = allSlots.filter(function (sl) {
      return !sl.dates.length || sl.dates.indexOf(date) >= 0;
    });
    // ★「枠が複数あります」は、実際に枠が2つ以上取れたときだけ言う。
    //   前は 丸数字や「の部」があるだけで真になり、枠が1つも取れないのに
    //   時刻が見出しから消えていた（E53「①9/29(火) ②10/13(火) 10:00〜正午」）。
    // その日に当たる枠がちょうど1つなら、その枠の時刻をその日の時刻として使う
    // （「9/22 はほおずき市 17:00〜21:00」のように、日ごとに時間が違う催し）。
    var only = slots.length === 1 && allSlots.length > 1 && slots[0].dates.length ? slots[0] : null;
    if (only) { t = { start: only.start, end: only.end, exception: false, program: only.label }; }
    if (slots.length > 1) when = '枠が複数あります';
    else if (only) when = only.label + ' ' + only.start + '〜' + only.end;
    else if (t.program) when = t.program + ' ' + t.start + (t.end ? '〜' + t.end : '〜');
    else when = t.start ? t.start + (t.end ? '〜' + t.end : '〜') : '時間は公式で確認';
    var multi = ev.dates && ev.dates.length > 1 ? '<span class="bvc-multi">' + ev.dates.length + '日間のうち1日</span>' : '';
    var addBtns = slots.length > 1
      ? slots.map(function (sl, i) {
          return '<span class="bvc-slotpair">' +
            '<a class="bvc-btn bvc-btn-add" href="' + esc(gcalURL(ev, date, sl)) +
            '" target="_blank" rel="noopener"' +
            ' aria-label="' + esc(ev.name + ' ' + sl.label) + 'を Google カレンダーに追加">📅 ' + esc(sl.label) + '</a>' +
            // 枠ごとに .ics も出す。締切のある催しほど保存したい
            '<button class="bvc-btn bvc-btn-ics" type="button" data-ics="' + esc(ev.id) +
            '" data-date="' + esc(date) + '" data-slot="' + i + '"' +
            ' aria-label="' + esc(ev.name + ' ' + sl.label) + 'をカレンダーのファイル(.ics)で保存">📄 .ics</button>' +
            '</span>';
        }).join('')
      // ★読み上げ用の名前を必ず付ける。付けないと、その日の予定が5件あるとき
      //   「カレンダーに追加」だけが5個並び、どれがどの予定か分からない。
      : '<a class="bvc-btn bvc-btn-add" href="' + esc(gcalURL(ev, date, only)) + '" target="_blank" rel="noopener"' +
        ' aria-label="' + esc(ev.name) + 'を Google カレンダーに追加">📅 カレンダーに追加</a>' +
        '<button class="bvc-btn bvc-btn-ics" type="button" data-ics="' + esc(ev.id) + '" data-date="' + esc(date) + '"' +
        (only ? ' data-slot="0"' : '') +
        // 実際の動きは「.ics を保存してから開く」。「追加」と書くと、押しても
        // カレンダーに入らないように見える。
        ' aria-label="' + esc(ev.name) + 'をカレンダーのファイル(.ics)で保存">📄 ファイルで保存</button>';
    // 5日間の催しを1日ずつ登録させるのは手間（「利用者に手間がないように」）。
    // 残っている日をまとめて1ファイルにするボタンを、複数日のものだけに出す。
    var nowKey = todayISO();
    var restDays = (ev.dates || []).filter(function (d) { return d >= nowKey; });
    var allBtn = (slots.length <= 1 && restDays.length > 1)
      ? '<button class="bvc-btn bvc-btn-ics bvc-btn-all" type="button" data-ics="' + esc(ev.id) +
        '" data-date="' + esc(date) + '" data-all="1"' +
        ' aria-label="' + esc(ev.name) + 'の残り' + restDays.length + '日ぶんをカレンダーのファイル(.ics)にまとめて保存">' +
        '📄 ' + restDays.length + '日ぶんまとめて</button>'
      : '';
    // 終わった予定にカレンダー登録は出さない。ただし地図と公式は残す。
    // 過ぎた日も残しているので、来年の下見に
    // 使いたい人が公式ページにも地図にも行けないのはおかしい。
    var subLinks =
      (ev.mapq ? '<a class="bvc-btn bvc-btn-sub" href="' + esc(mapURL(ev.mapq)) + '" target="_blank" rel="noopener">📍 地図</a>' : '') +
      (safeURL(ev.url) ? '<a class="bvc-btn bvc-btn-sub" href="' + esc(safeURL(ev.url)) + '" target="_blank" rel="noopener">🔗 公式</a>' : '');
    // 行く予定は並びの先頭（「行く」と決めて → カレンダーに入れる、の順）。幅が足りるので、カードの行は増えない。
    // 枠が複数あるとき（午前の部／午後の部…）は枠のボタンが幅いっぱいなので、地図・公式のうしろに置く（そこなら行が増えない）
    var links = past ? subLinks
      : slots.length > 1 ? addBtns + allBtn + subLinks + goBtnHTML(ev)
      : goBtnHTML(ev) + addBtns + allBtn + subLinks;
    var dl = ev.deadline
      ? '<p class="bvc-deadline">⏳ 申込 ' + esc(fmtDay(ev.deadline.date)) + ' まで</p>'
      : '';
    // 申込先。日から探した人にも、締切ブロックと同じものが届くようにする。
    var applyTo = '';
    if (ev.contact && (ev.contact.tel || ev.contact.mail)) {
      applyTo = '<p class="bvc-apply">' +
        (ev.contact.tel
          ? '<a class="bvc-dltel" href="tel:' + esc(ev.contact.tel.replace(/[^0-9+]/g, '')) + '">☎ ' +
            esc((ev.contact.who ? ev.contact.who + ' ' : '') + ev.contact.tel) + '</a>'
          : '') +
        (ev.contact.mail
          ? '<a class="bvc-dltel" href="mailto:' + esc(ev.contact.mail) + '?subject=' +
            encodeURIComponent(ev.name + ' 参加申込') + '">✉ ' + esc(ev.contact.mail) + '</a>'
          : '') +
        '</p>';
    }
    return (
      '<article class="bvc-card' + (ev.tentative ? ' is-tentative' : '') + (past ? ' is-past' : '') + '">' +
      // 協賛（紹介型）の催しは、カードの頭に「PR」と、どこの協賛かを書く（2026-11-11。周りと同じ大きさ・濃さで）
      (ev.pr ? '<p class="bvc-pr"><span>PR</span>' + esc(ev.pr) + 'のご協賛で掲載</p>' : '') +
      (past ? '<p class="bvc-past-label">この日は終わりました</p>' : '') +
      '<p class="bvc-when">' + esc(when) + ' ' + multi +
      (t.exception ? '<span class="bvc-exc">この日だけ時間がちがいます</span>' : '') +
      (slots.length <= 1 && t.start && !t.end && !ev.timeUncertain ? '<span class="bvc-exc">終了時刻は未公表</span>' : '') +
      (ev.timeUncertain && !t.program ? '<span class="bvc-tent">時間は要確認（例年の目安）</span>' : '') +
      (ev.tentative ? '<span class="bvc-tent">日程は要確認</span>' : '') + '</p>' +
      '<' + hName + ' class="bvc-name">' + esc(ev.name) + '</' + hName + '>' +
      (slots.length > 1 ? '<p class="bvc-slots">🕒 ' + esc(ev.when) + '</p>' : '') +
      (ev.place ? '<p class="bvc-place">' + esc(ev.place) + '</p>' : '') +
      (ev.summary ? '<p class="bvc-desc">' + esc(ev.summary) + '</p>' : '') +
      // 子連れの注意は行く前に読めないと意味がない（登録の説明欄だけでは遅い）
      // 開催日が多いものの子連れメモは催し全体の話なので、その日の説明と読み違えないようにする
      //（8/29に「お盆期間の平日に行けるのが強み」と出て矛盾していた）
      (ev.kidsNote && ev.kidsNote !== ev.summary
        ? '<p class="bvc-kids">' +
          ((ev.totalDates || (ev.dates || []).length) > 3 ? '<span class="bvc-kidslabel">この催しについて</span>' : '') +
          esc(ev.kidsNote) + '</p>' : '') +
      '<p class="bvc-meta">' + agesHTML(ev.ages) + (ev.cost ? '<span class="bvc-cost">' + esc(ev.cost) + '</span>' : '') + '</p>' +
      (ev.lastEntry ? '<p class="bvc-caution">🚪 ' + esc(ev.lastEntry) + '</p>' : '') +
      (ev.target ? '<p class="bvc-target">👥 ' + esc(ev.target) + '</p>' : '') +
      (ev.hours ? '<p class="bvc-hours">🕘 ' + esc(ev.hours) + '</p>' : '') +
      (ev.caution ? '<p class="bvc-caution">⚠️ ' + esc(ev.caution) + '</p>' : '') +
      // 雨天順延日は開催日ではないのでマス目には置かないが、黙って捨てもしない
      (ev.rainDates && ev.rainDates.length
        ? '<p class="bvc-rain">☔ 雨天のときは ' +
          ev.rainDates.map(function (d) { return esc(fmtDay(d)); }).join('・') + ' に順延</p>'
        : '') +
      dl + (past ? '' : applyTo) +
      '<div class="bvc-btns">' + links + '</div>' +
      '</article>'
    );
  }

  // ---- 本体 -----------------------------------------------------------------
  // ─────────────────────────────────────────────────────────────
  // 年齢の絞り込みと、期間開催の切り分け（2026-09-20 追加）
  //
  // 🔴 きっかけ: 3日以上やっている催しが、その期間の毎日のマス目に出るため、
  //   「その日だけの予定」が押し下げられて見えなくなっていた。
  //   会期13日の催しが1件あると、13日ぶんのリストの先頭を占める。
  // 🔴 もうひとつ: 年齢の目安は出しているのに、絞り込めなかった。
  //   0〜2歳と小学生では行ける先が違うので、家に合うものだけを見たい。
  var AGE_KEYS = { baby: 'baby', pre: 'pre', elem: 'elem' };
  var AGE_LABEL = { baby: '👶 あかちゃん', pre: '🧒 未就学', elem: '🎒 小学生' };
  var AGE_ORDER = ['baby', 'pre', 'elem'];
  // 種類の絞り込み（2026-10-05 追加）。1つだけ選ぶ。種類は公開データの cat（作るときに名前と場所から振る）
  // ボタンは短く（カレンダーの表を画面の下へ押し出さない）。中身: お祭り・マルシェ／公民館・図書館・児童館／科学館・動物園・公園／講座・体験
  var CAT_LABEL = { fest: 'お祭り・マルシェ', public: '公民館・児童館', spot: '科学館・公園', 'class': '講座・体験' };
  var CAT_ORDER = ['fest', 'public', 'spot', 'class'];

  // その年齢の評価を取り出す。古い書式（総合評価だけ）は3つとも同じ扱いにする。
  function ageMark(ev, key) {
    var a = ev.ages || {};
    if (a[key]) return a[key];
    if (a.overall) {
      var m = String(a.overall).trim().match(/[◎○△✕x]/);
      return m ? m[0] : null;
    }
    return null;
  }
  // 「この子が行ける」＝ ◎ か ○。△（ひと工夫）と ✕ は落とす。
  function ageOK(ev, key) {
    var v = ageMark(ev, key);
    return v === '◎' || v === '○';
  }
  // 目安がそもそも無いもの。黙って消さずに、別の枠で見せる。
  function ageUnknown(ev, key) { return ageMark(ev, key) == null; }

  // 3日以上やっているもの。「その日の予定」ではなく「期間中ずっと」として扱う。
  var LONG_RUN_DAYS = 3;
  function isLongRun(ev) { return (ev.dates || []).length >= LONG_RUN_DAYS; }

  function mount(root, data, opts) {
    opts = opts || {};
    GO = opts.going && opts.going.url ? { url: opts.going.url, min: opts.going.min || 3 } : null;
    // 見出しは飛ばさない。月＝hTag、日や節＝その1つ下、予定名＝さらに1つ下。
    // 公開ページは上に h2 が無いので月を h2 にする（h1→h3 は飛びになる）。
    var lv = opts.monthLevel === 2 ? 2 : 3;
    var hTag = 'h' + lv;          // 2026年 8月
    var hSub = 'h' + (lv + 1);    // 8月29日(土)の予定 ／ ⏳ 申込の締切…
    var hName = 'h' + (lv + 2);   // 予定の名前
    var events = data.events || [];
    var byId = {};
    events.forEach(function (e) { byId[e.id] = e; });

    // 日付 → イベント（確定のみ。暫定はマス目に置かない）
    var byDate = {};
    events.forEach(function (e) {
      if (e.tentative) return;
      (e.dates || []).forEach(function (d) { (byDate[d] = byDate[d] || []).push(e); });
    });
    // 同じ日の中は「子連れで行きやすい順」に並べる。台帳の順（IDや日付）だと
    // その日いちばんの一推しが最後に出てしまう。
    function kidScore(e) {
      var a = e.ages || {};
      var pt = { '◎': 3, '○': 2, '△': 1, '✕': 0, x: 0 };
      if (a.baby || a.pre || a.elem) {
        return (pt[a.baby] || 0) + (pt[a.pre] || 0) + (pt[a.elem] || 0);
      }
      // 古い書式（総合評価だけ）。3カテゴリぶんに換算して同じ尺度に乗せる。
      // ここを見ないと ages=null の同点になり、混雑の激しい催しが上に来る。
      if (a.overall) {
        if (/✕|x/.test(a.overall)) return 0;
        if (/^◎/.test(a.overall)) return 9;
        if (/△\s*[〜~]\s*○|○\s*[〜~]\s*△/.test(a.overall)) return 4;
        if (/^○/.test(a.overall)) return 6;
        if (/^△/.test(a.overall)) return 3;
      }
      return 1;   // 目安が無いものは、目安があるものより後ろに
    }
    Object.keys(byDate).forEach(function (d) {
      byDate[d].sort(function (a, b) {
        var diff = kidScore(b) - kidScore(a);
        if (diff) return diff;
        // 同点なら無料を先に、次に開始が早いものを先に
        var freeA = /無料/.test(a.cost || '') ? 1 : 0;
        var freeB = /無料/.test(b.cost || '') ? 1 : 0;
        if (freeA !== freeB) return freeB - freeA;
        return String(a.start || '99:99').localeCompare(String(b.start || '99:99'));
      });
    });

    // ── 年齢の絞り込み（複数えらべる。空＝ぜんぶ）
    //   🔴 えらんだ年齢の子が「みんな行ける」ものだけを出す（AND）。
    //      きょうだいがいる家では、上の子と下の子の両方が行ける先を探すことになる。
    var ageSel = [];
    try {
      var saved = (localStorage.getItem('bvc.age') || '').split(',');
      ageSel = saved.filter(function (k) { return AGE_KEYS[k]; });
    } catch (err) { /* プライベートウィンドウ等。既定の「ぜんぶ」で動く */ }

    var catSel = '';
    try {
      var savedCat = localStorage.getItem('bvc.cat') || '';
      if (CAT_LABEL[savedCat]) catSel = savedCat;
    } catch (err) { /* 既定の「ぜんぶ」で動く */ }

    function passAge(ev) {
      if (catSel && (ev.cat || 'other') !== catSel) return false;
      if (!ageSel.length) return true;
      // AND。1つでも ◎/○ でなければ落とす
      return ageSel.every(function (k) { return ageOK(ev, k); });
    }
    // 絞り込み中に「目安が無いので判定できない」もの。黙って消さず、件数で知らせる。
    function isUnrated(ev) {
      return ageSel.length > 0 && ageSel.some(function (k) { return ageUnknown(ev, k); });
    }

    // 絞り込みを通した日付→イベント。マス目の点も、この結果で打つ。
    // （点は出るのに開くと空、という状態を作らないため）
    var viewByDate = byDate;
    function applyFilter() {
      if (!ageSel.length && !catSel) { viewByDate = byDate; return; }
      viewByDate = {};
      Object.keys(byDate).forEach(function (d) {
        var keep = byDate[d].filter(passAge);
        if (keep.length) viewByDate[d] = keep;
      });
    }
    applyFilter();

    var today = todayISO();
    // 台帳の全期間を持っており、「台帳の予定をぜんぶ」と書いている。
    // ★ここを today で切っていた頃は、月送りボタンが当月で止まり、
    //   過去の月がUIから開けなかった（「ぜんぶ」が嘘になっていた）。
    var allDates = Object.keys(byDate).sort();
    var firstMonth = (allDates[0] || today).slice(0, 7);
    var months = uniq(allDates.map(function (d) { return d.slice(0, 7); })).sort();
    if (!months.length) months = [today.slice(0, 7)];
    var view = months.indexOf(today.slice(0, 7)) >= 0 ? today.slice(0, 7) : months[0];
    // 「今週末どこ行こう」が主な用なので、平日に開いたら次の土日を選んでおく。
    // 土日に開いたときはその日のまま。
    function nextWeekendWithEvents() {
      var d0 = parseISO(today);
      for (var i = 0; i <= 13; i++) {
        var d = new Date(d0.getTime() + i * MS_DAY);
        var wd = d.getDay();
        if (wd !== 0 && wd !== 6) continue;
        var key = iso(d);
        if (viewByDate[key] && viewByDate[key].length) return key;
      }
      return null;
    }
    var selected = (viewByDate[today] && viewByDate[today].length && /[06]/.test(String(parseISO(today).getDay())))
      ? today
      // allDates には過去の日も入る。最初に選ぶのは今日以降にする。
      : (nextWeekendWithEvents() || allDates.filter(function (d) { return d >= today; })[0] || allDates[0] || null);
    // 2026-11-29 トップの「今週末」から、その日を開いて来られるように（#2026-11-29）
    var hashDay = (location.hash || '').match(/^#(\d{4}-\d{2}-\d{2})$/);
    if (hashDay && viewByDate[hashDay[1]] && viewByDate[hashDay[1]].length) selected = hashDay[1];
    if (selected && selected.slice(0, 7) !== view && months.indexOf(selected.slice(0, 7)) >= 0) {
      view = selected.slice(0, 7);
    }

    root.innerHTML =
      '<div class="bvc">' +
      // 締切の枠はグリッドの下に置く。上に置くと「今週末どこ行こう」に
      // たどり着くまで1.8画面ぶんスクロールが必要だった。
      '<div class="bvc-head">' +
      '<button class="bvc-nav" type="button" data-go="-1" aria-label="前の月">‹</button>' +
      // 見出しの深さは置かれ方で変わる。「📅 おでかけカレンダー」(h2) の
      // 下にあるので h3、公開ページは上に h2 が無いので h2（h1→h3 は飛びになる）。
      '<' + hTag + ' class="bvc-month" aria-live="polite"></' + hTag + '>' +
      '<button class="bvc-nav" type="button" data-go="1" aria-label="次の月">›</button>' +
      '</div>' +
      '<div class="bvc-quick"><button class="bvc-jump" type="button" data-jump="weekend">今週末を見る</button>' +
      '<button class="bvc-jump" type="button" data-jump="today">今日</button></div>' +
      // 年齢の絞り込み。台帳の目安（👶🧒🎒）をそのまま使う。
      '<div class="bvc-agefilter" role="group" aria-label="年齢でしぼる">' +
      '<span class="bvc-agelabel">だれと行く？</span>' +
      '<button class="bvc-agebtn" type="button" data-age="" aria-pressed="true">ぜんぶ</button>' +
      '<button class="bvc-agebtn" type="button" data-age="baby" aria-pressed="false">👶 あかちゃん</button>' +
      '<button class="bvc-agebtn" type="button" data-age="pre" aria-pressed="false">🧒 未就学</button>' +
      '<button class="bvc-agebtn" type="button" data-age="elem" aria-pressed="false">🎒 小学生</button>' +
      '</div>' +
      '<div class="bvc-agefilter bvc-catfilter" role="group" aria-label="種類でしぼる">' +
      '<span class="bvc-agelabel">なにを探す？</span>' +
      '<button class="bvc-catbtn" type="button" data-cat="" aria-pressed="true">ぜんぶ</button>' +
      CAT_ORDER.map(function (k) { return '<button class="bvc-catbtn" type="button" data-cat="' + k + '" aria-pressed="false">' + CAT_LABEL[k] + '</button>'; }).join('') +
      '<p class="bvc-agenote" hidden></p>' +
      '</div>' +
      // 今日・3日以内の締切だけは上に出す。下の枠は4画面ぶん下にあって、
      // 当日締切に気づけなかった。
      '<div class="bvc-deadlines bvc-dl-urgent" hidden></div>' +
      '<table class="bvc-grid"><thead><tr>' +
      WD.map(function (w, i) { return '<th class="' + (i === 0 ? 'sun' : i === 6 ? 'sat' : '') + '">' + w + '</th>'; }).join('') +
      '</tr></thead><tbody></tbody></table>' +
      '<p class="bvc-key">👶 あかちゃん(0-2) ／ 🧒 未就学(3-6) ／ 🎒 小学生　' +
      '<b>◎</b> ぴったり ／ <b>○</b> だいじょうぶ ／ <b>△</b> ひと工夫</p>' +
      '<div class="bvc-legend"><span class="bvc-dot"></span>予定あり　' +
      // 過ぎた日にも中空の点を出す。凡例に無いと、何の印か分からない。
      '<span class="bvc-dot is-past"></span>終わった予定　' +
      '<span class="bvc-today-mark">今日</span>' +
      '</div>' +
      '<div class="bvc-day"></div>' +
      '<div class="bvc-deadlines" hidden></div>' +
      '<div class="bvc-tail"></div>' +
      '</div>';

    var $month = root.querySelector('.bvc-month');
    var $body = root.querySelector('.bvc-grid tbody');
    var $day = root.querySelector('.bvc-day');
    var $dlTop = root.querySelector('.bvc-dl-urgent');
    var $dl = root.querySelector('.bvc-deadlines:not(.bvc-dl-urgent)');
    var $tail = root.querySelector('.bvc-tail');

    function syncAgeUI() {
      root.querySelectorAll('.bvc-agebtn').forEach(function (b) {
        var k = b.dataset.age || '';
        var on = k ? ageSel.indexOf(k) >= 0 : ageSel.length === 0;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.classList.toggle('is-on', on);
      });
      root.querySelectorAll('.bvc-catbtn').forEach(function (b) {
        var k = b.dataset.cat || '';
        var on = k === catSel;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.classList.toggle('is-on', on);
      });
      var note = root.querySelector('.bvc-agenote');
      if (!note) return;
      if (!ageSel.length && !catSel) { note.hidden = true; note.textContent = ''; return; }
      // 絞ると何件が外れたかを出す。黙って消えると「予定が減った」と誤解される。
      var all = events.filter(function (e) { return !e.tentative && (e.dates || []).length; });
      var kept = all.filter(passAge).length;
      var unrated = all.filter(isUnrated).length;
      var names = ageSel.map(function (k) { return AGE_LABEL[k]; }).join('・');
      note.hidden = false;
      if (!ageSel.length) {
        // 種類だけで絞っているとき
        note.textContent = kept
          ? CAT_LABEL[catSel] + ' だけ（' + kept + '件）。'
          : CAT_LABEL[catSel] + ' は、いまのところありません。「ぜんぶ」に戻してみてください。';
        return;
      }
      if (catSel) names = CAT_LABEL[catSel] + '（' + names + '）';
      // 🔴 短く。この案内はカレンダーの表の上に入るので、長いと表が画面の外へ出る。
      note.textContent = ageSel.length > 1
        ? names + ' が そろって行ける予定だけ（' + kept + '件）。' +
          (unrated ? '目安のない ' + unrated + '件は出ていません。' : '')
        : names + ' が行ける予定だけ（' + kept + '件）。' +
          (unrated ? '目安のない ' + unrated + '件は出ていません。' : '');
      if (!kept) {
        note.textContent = names + ' が そろって行ける予定は、いまのところありません。' +
          '年齢をひとつ減らすか、「ぜんぶ」に戻してみてください。';
      }
    }

    syncAgeUI();
    renderDeadlines();
    render();
    if (GO) setupGoing(root);
    if (hashDay && selected === hashDay[1]) setTimeout(function () { $day.scrollIntoView({ block: 'start' }); }, 0);

    root.addEventListener('click', function (e) {
      var nav = e.target.closest('.bvc-nav');
      if (nav) {
        var i = months.indexOf(view) + Number(nav.dataset.go);
        if (i >= 0 && i < months.length) {
          view = months[i];
          // 下の予定リストが前の月のまま残らないように、その月の最初の予定へ移す
          if (!selected || selected.slice(0, 7) !== view) {
            var first = allDates.filter(function (d) { return d.slice(0, 7) === view; })[0];
            selected = first || null;
          }
          render();
        }
        return;
      }
      var ageBtn = e.target.closest('.bvc-agebtn');
      if (ageBtn) {
        var key = ageBtn.dataset.age || '';
        if (!key) {
          ageSel = [];                       // 「ぜんぶ」＝解除
        } else if (AGE_KEYS[key]) {
          var at = ageSel.indexOf(key);
          if (at >= 0) ageSel.splice(at, 1); // もう一度押したら外す
          else ageSel.push(key);
          // 表示の順は 👶→🧒→🎒 に揃える（押した順だと案内文が毎回入れ替わる）
          ageSel.sort(function (a, b) { return AGE_ORDER.indexOf(a) - AGE_ORDER.indexOf(b); });
        }
        try {
          if (ageSel.length) localStorage.setItem('bvc.age', ageSel.join(','));
          else localStorage.removeItem('bvc.age');
        } catch (err) { /* 保存できなくても動く */ }
        applyFilter();
        // 絞った結果その日が空になったら、いちばん近い「予定のある日」へ移す。
        // 選んだ日が空のまま残ると、絞り込みが壊れているように見える。
        if (!selected || !(viewByDate[selected] || []).length) {
          var cand = Object.keys(viewByDate).sort().filter(function (d) { return d >= today; });
          selected = cand[0] || Object.keys(viewByDate).sort().pop() || null;
          if (selected && months.indexOf(selected.slice(0, 7)) >= 0) view = selected.slice(0, 7);
        }
        syncAgeUI();
        render();
        return;
      }
      var catBtn = e.target.closest('.bvc-catbtn');
      if (catBtn) {
        var ck = catBtn.dataset.cat || '';
        catSel = (ck && ck !== catSel && CAT_LABEL[ck]) ? ck : '';   // もう一度押したら外す
        try {
          if (catSel) localStorage.setItem('bvc.cat', catSel);
          else localStorage.removeItem('bvc.cat');
        } catch (err) { /* 保存できなくても動く */ }
        applyFilter();
        if (!selected || !(viewByDate[selected] || []).length) {
          var cand2 = Object.keys(viewByDate).sort().filter(function (d) { return d >= today; });
          selected = cand2[0] || Object.keys(viewByDate).sort().pop() || null;
          if (selected && months.indexOf(selected.slice(0, 7)) >= 0) view = selected.slice(0, 7);
        }
        syncAgeUI();
        render();
        return;
      }
      var jump = e.target.closest('.bvc-jump');
      if (jump) {
        var to = jump.dataset.jump === 'today' ? today : nextWeekendWithEvents();
        if (to) {
          selected = to;
          if (months.indexOf(to.slice(0, 7)) >= 0) view = to.slice(0, 7);
          render();
          $day.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      var alert = e.target.closest('.bvc-dlalert');
      if (alert) {
        $dl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      var cell = e.target.closest('.bvc-cell:not(.out)');
      if (cell) {
        selected = cell.dataset.date;
        render();
        $day.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      var ics = e.target.closest('.bvc-btn-ics');
      if (ics) {
        var ev = byId[ics.dataset.ics];
        if (!ev) return;
        var sl = null;
        if (ics.dataset.slot != null) {
          // ★カード側と同じ絞り込みをする。絞る前の番号で引くと、別の枠が保存される。
          var ss = parseSlots(ev.when, ev.dates).filter(function (x) {
            return !x.dates.length || x.dates.indexOf(ics.dataset.date) >= 0;
          });
          sl = ss[Number(ics.dataset.slot)] || null;
        }
        // data-all があれば、その催しの残っている日ぶんをまとめて1ファイルにする
        var target = ics.dataset.all
          ? (ev.dates || []).filter(function (d) { return d >= today; })
          : ics.dataset.date;
        var url = icsBlobURL(ev, target, sl);
        var a = document.createElement('a');
        a.href = url;
        // ★ファイル名は ASCII にする。日本語を入れると、ブラウザが download 属性を
        //   捨てて拡張子なしの「download」で保存することがあり、そうなると
        //   カレンダーに取り込めない（Chromium で実測：漢字・カタカナ・é すべて失敗）。
        a.download = 'bonvoyage-' + String(ev.id || 'ev').replace(/[^A-Za-z0-9]/g, '') +
          '-' + String(ics.dataset.date).replace(/-/g, '') +
          (sl ? '-' + sl.start.replace(':', '') : '') +
          (ics.dataset.all ? '-all' : '') + '.ics';
        document.body.appendChild(a);
        a.click();
        // 保存が始まる前に blob を捨てると空ファイルになるブラウザがあるので、少し待って片づける
        setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 4000);
      }
    });


    function render() {
      var y = Number(view.slice(0, 4));
      var m = Number(view.slice(5, 7));
      $month.textContent = y + '年 ' + m + '月';
      root.querySelectorAll('.bvc-nav').forEach(function (b) {
        var i = months.indexOf(view) + Number(b.dataset.go);
        b.disabled = !(i >= 0 && i < months.length);
      });

      function dayLabel(key, list) {
        return list.length ? ' 予定' + list.length + '件' : ' 予定なし';
      }

      var first = new Date(y, m - 1, 1);
      var start = new Date(first);
      start.setDate(1 - first.getDay());          // その週の日曜まで戻す
      var rows = [];
      for (var w = 0; w < 6; w++) {
        var tds = [];
        var any = false;
        for (var d = 0; d < 7; d++) {
          var cur = new Date(start.getTime() + (w * 7 + d) * MS_DAY);
          var key = iso(cur);
          var inMonth = cur.getMonth() === m - 1;
          if (inMonth) any = true;
          var list = viewByDate[key] || [];
          var cls = ['bvc-cell'];
          if (!inMonth) cls.push('out');
          else cls.push('tap');            // 月内はどの日も押せる（押して無反応をなくす）
          if (list.length && inMonth && key >= today) cls.push('has');
          if (key === today) cls.push('today');
          if (key === selected) cls.push('sel');
          if (key < today) cls.push('past');
          if (d === 0) cls.push('sun');
          if (d === 6) cls.push('sat');
          // 隣月は点を出さない（押せないのに「予定あり」に見える）。
          // 過ぎた日は中空の点で出す。出さないと、読み上げだけが「予定6件」と言い、
          // 目で見ている人には空の日と同じに見える。
          var showDots = inMonth;
          var pastDot = key < today ? ' is-past' : '';
          var dots = showDots
            ? list.slice(0, 3).map(function () { return '<i class="bvc-dot' + pastDot + '"></i>'; }).join('')
            : '';
          tds.push(
            '<td class="' + cls.join(' ') + '" data-date="' + key + '"' +
            (inMonth
              ? ' tabindex="' + (key === selected ? '0' : '-1') + '" role="button" aria-label="' +
                fmtDay(key) + dayLabel(key, list) + '"'
              : '') + '>' +
            '<span class="bvc-num">' + cur.getDate() + '</span>' +
            (showDots && list.length ? '<span class="bvc-dots">' + dots + (list.length > 3 ? '<i class="bvc-more' + pastDot + '">+</i>' : '') + '</span>' : '') +
            '</td>'
          );
        }
        if (any) rows.push('<tr>' + tds.join('') + '</tr>');
      }
      var hadFocus = document.activeElement && document.activeElement.classList &&
        document.activeElement.classList.contains('bvc-cell');
      $body.innerHTML = rows.join('');
      // 再描画でフォーカスが body に飛ぶと、矢印キーで続けて日を動かせない
      if (hadFocus && selected) {
        var cell = $body.querySelector('.bvc-cell[data-date="' + selected + '"]');
        if (cell) cell.focus();
      }
      renderDay();
    }

    function renderDay() {
      var list = selected ? viewByDate[selected] || [] : [];
      // 日を選んでいるのに予定が無いとき（押して無反応に見えないよう、はっきり言う）
      if (selected && !list.length) {
        $day.innerHTML =
          '<' + hSub + ' class="bvc-dayhead">' + esc(fmtDay(selected)) + '</' + hSub + '>' +
          '<p class="bvc-empty">この日に入っている予定はありません。</p>';
        renderTail();
        return;
      }
      if (!list.length) {
        // 何も選ばれていないときは「この先の予定」を出す（空白より役に立つ）
        var up = Object.keys(viewByDate).sort().slice(0, 4);
        $day.innerHTML =
          '<' + hSub + ' class="bvc-dayhead">この先の予定' + '</' + hSub + '>' +
          (up.length
            ? up.map(function (d) {
                return '<p class="bvc-daylabel">' + esc(fmtDay(d)) + '</p>' +
                  viewByDate[d].map(function (e) { return cardHTML(e, d, { hName: hName }); }).join('');
              }).join('')
            : '<p class="bvc-empty">いまのところ、確定した予定はありません。</p>');
      } else {
        // 🔴 「その日だけの予定」と「3日以上やっているもの」を分ける。
        //    混ぜると、会期の長いものが毎日いちばん上に出て、その日の予定が沈む。
        var oneOff = list.filter(function (e) { return !isLongRun(e); });
        var longRun = list.filter(isLongRun);
        var head = '<' + hSub + ' class="bvc-dayhead">' + esc(fmtDay(selected)) +
          (selected < today ? 'に終わった予定' : 'の予定') +
          '<span class="bvc-count">' + oneOff.length + '件</span>' + '</' + hSub + '>';
        var body = oneOff.length
          ? oneOff.map(function (e) { return cardHTML(e, selected, { past: selected < today, hName: hName }); }).join('')
          : '<p class="bvc-empty">この日だけの予定はありません。' +
            (longRun.length ? '下の「期間中ずっと」はこの日も開いています。' : '') + '</p>';
        var tailLong = '';
        if (longRun.length) {
          tailLong =
            '<p class="bvc-longhead">📅 期間中ずっとやっています（この日も開いています）' +
            '<span class="bvc-count">' + longRun.length + '件</span></p>' +
            '<div class="bvc-longwrap">' +
            longRun.map(function (e) {
              return cardHTML(e, selected, { past: selected < today, hName: hName });
            }).join('') + '</div>';
        }
        $day.innerHTML = head + body + tailLong;
      }
      renderTail();
    }

    function renderDeadlines() {
      // 締切が今日以降・3週間以内のものだけ。無ければ何も出さない。
      // 先の予定まで持っているので、締切も先のぶんまで全部出す。
      var soon = events
        .filter(function (e) { return e.deadline && e.deadline.date >= today; })
        .filter(passAge)
        .sort(function (a, b) { return a.deadline.date.localeCompare(b.deadline.date); });
      if (!soon.length) { $dlTop.hidden = true; $dl.hidden = true; return; }
      function rowsFor(list, compact) {
        return list.map(function (e) { return rowHtml(e, compact); }).join('');
      }
      function rowHtml(e, compact) {
          var days = Math.round((parseISO(e.deadline.date) - parseISO(today)) / MS_DAY);
          var how = [];
          if (e.when) how.push('開催 ' + e.when);
          // 上の「今日・まもなく」枠では、締切の日付は左のバッジに出ているので繰り返さない
          // （繰り返すと枠が3画面ぶんに膨らみ、肝心のカレンダーが画面外に出る）。
          if (e.deadline.raw && !compact) how.push('申込 ' + e.deadline.raw);
          // 電話番号は、押してかけられる形にする。素のテキストだと、締切当日に
          // 長押しでコピーしてから電話帳に貼るしかない（申込むための唯一の手段なのに）。
          var tel = '';
          if (e.contact && e.contact.tel) {
            tel = '<a class="bvc-dltel" href="tel:' + esc(e.contact.tel.replace(/[^0-9+]/g, '')) + '">' +
              '☎ ' + esc((e.contact.who ? e.contact.who + ' ' : '') + e.contact.tel) + '</a>';
          }
          // ★メールで申し込む回は、宛先が無いと締切を知らせる意味がない
          //   （「電子メールで申し込め」と書いてあるのに宛先がどこにも無かった）
          if (e.contact && e.contact.mail) {
            tel += '<a class="bvc-dltel" href="mailto:' + esc(e.contact.mail) +
              '?subject=' + encodeURIComponent(e.name + ' 参加申込') + '">✉ ' + esc(e.contact.mail) + '</a>';
          }
          return '<div class="bvc-dlrow' + (compact ? ' is-compact' : '') + '"><span class="bvc-dldate">' + esc(fmtDay(e.deadline.date)) +
            (days === 0 ? '<b>今日</b>' : '<b>あと' + days + '日</b>') + '</span>' +
            '<span class="bvc-dlname">' + prTag(e) + esc(e.name) +
            (how.length ? '<span class="bvc-dlhow">' + esc(how.join('／')) + '</span>' : '') +
            (tel ? '<span class="bvc-dlact">' + tel + '</span>' : '') +
            (safeURL(e.url)
              ? ' <a class="bvc-dllink" href="' + esc(safeURL(e.url)) + '" target="_blank" rel="noopener">くわしく</a>'
              : '') +
            '</span></div>';
      }
      // 締切の枠は4画面ぶん下にあり、当日締切に気づけなかった。上には「1行の知らせ」だけを
      // 置いて、押すと詳しい枠へ飛ばす。枠そのものを上に持ってくると、こんどはカレンダーの
      // 表が画面外に出た（248px 使っていた）ので、知らせと中身を分ける。
      var urgent = soon.filter(function (e) {
        return (parseISO(e.deadline.date) - parseISO(today)) / MS_DAY <= 3;
      });
      if (urgent.length) {
        var names = urgent.map(function (e) { return e.name; }).join('・');
        var todayOnly = urgent.filter(function (e) { return e.deadline.date === today; }).length;
        $dlTop.hidden = false;
        $dlTop.innerHTML =
          '<button class="bvc-dlalert" type="button" data-jump="deadlines">' +
          '<span class="bvc-dlalert-t">⏳ ' + (todayOnly ? '今日が申込の締切' : '数日で申込の締切') +
          '：' + esc(names) + '</span>' +
          '<span class="bvc-dlalert-go">申込先を見る →</span></button>';
      } else {
        $dlTop.hidden = true;
        $dlTop.innerHTML = '';
      }
      $dl.hidden = false;
      // 先の締切まで全部出す。「近いもの」だと書いてあることと食い違う。
      $dl.innerHTML = '<' + hSub + ' class="bvc-dlhead">⏳ 申込の締切（先のぶんまで）</' +
        hSub + '>' + rowsFor(soon);
    }

    function renderTail() {
      var html = '';
      // 3日以上やっているもの。日を選ばなくても一覧で見つかるように、ここにも出す。
      // （日ごとのパネルでは「期間中ずっと」として下にまとめている）
      var longs = events.filter(function (e) {
        return !e.tentative && isLongRun(e) &&
          (e.dates || []).some(function (d) { return d >= today; });
      }).filter(passAge);
      if (longs.length) {
        html += '<' + hSub + ' class="bvc-tailhead">📅 期間中ずっとやっているもの</' + hSub + '>' +
          '<p class="bvc-tailnote">3日以上つづく催しです。日ごとの一覧では下にまとめています。</p>' +
          longs.map(function (e) {
            var ds = (e.dates || []).filter(function (d) { return d >= today; }).sort();
            var span = ds.length
              ? esc(fmtDay(ds[0])) + (ds.length > 1 ? ' 〜 ' + esc(fmtDay(ds[ds.length - 1])) : '') +
                '（' + ds.length + '日）'
              : '';
            return '<article class="bvc-card"><p class="bvc-when">' + span + '</p>' +
              '<' + hName + ' class="bvc-name">' + prTag(e) + esc(e.name) + '</' + hName + '>' +
              (e.place ? '<p class="bvc-place">' + esc(e.place) + '</p>' : '') +
              (e.summary ? '<p class="bvc-desc">' + esc(e.summary) + '</p>' : '') +
              (e.hours ? '<p class="bvc-hours">🕘 ' + esc(e.hours) + '</p>' : '') +
              (e.caution ? '<p class="bvc-caution">⚠️ ' + esc(e.caution) + '</p>' : '') +
              '<p class="bvc-meta">' + agesHTML(e.ages) +
              (e.cost ? '<span class="bvc-cost">' + esc(e.cost) + '</span>' : '') + '</p>' +
              '<div class="bvc-btns">' +
              (e.mapq ? '<a class="bvc-btn bvc-btn-sub" href="' + esc(mapURL(e.mapq)) + '" target="_blank" rel="noopener">📍 地図</a>' : '') +
              (safeURL(e.url) ? '<a class="bvc-btn bvc-btn-sub" href="' + esc(safeURL(e.url)) + '" target="_blank" rel="noopener">🔗 公式</a>' : '') +
              '</div></article>';
          }).join('');
      }
      // 会期もの（「〜10/14まで」のように、日付ではなく期間で開いているもの）
      var spans = events.filter(function (e) { return e.span && (!e.span.to || e.span.to >= today); }).filter(passAge);
      if (spans.length) {
        html += '<' + hSub + ' class="bvc-tailhead">📖 会期中ずっと見られるもの' + '</' + hSub + '>' +
          spans.map(function (e) {
            var label = e.span.to ? esc(fmtDay(e.span.to)) + 'まで' : '会期中';
            return '<article class="bvc-card"><p class="bvc-when">' + label + '</p>' +
              '<' + hName + ' class="bvc-name">' + prTag(e) + esc(e.name) + '</' + hName + '>' +
              (e.place ? '<p class="bvc-place">' + esc(e.place) + '</p>' : '') +
              (e.summary ? '<p class="bvc-desc">' + esc(e.summary) + '</p>' : '') +
              (e.kidsNote && e.kidsNote !== e.summary ? '<p class="bvc-kids">' + esc(e.kidsNote) + '</p>' : '') +
              (e.hours ? '<p class="bvc-hours">🕘 ' + esc(e.hours) + '</p>' : '') +
              (e.caution ? '<p class="bvc-caution">⚠️ ' + esc(e.caution) + '</p>' : '') +
              '<p class="bvc-meta">' + agesHTML(e.ages) + (e.cost ? '<span class="bvc-cost">' + esc(e.cost) + '</span>' : '') + '</p>' +
              '<div class="bvc-btns">' +
              (e.mapq ? '<a class="bvc-btn bvc-btn-sub" href="' + esc(mapURL(e.mapq)) + '" target="_blank" rel="noopener">📍 地図</a>' : '') +
              (safeURL(e.url) ? '<a class="bvc-btn bvc-btn-sub" href="' + esc(safeURL(e.url)) + '" target="_blank" rel="noopener">🔗 公式</a>' : '') +
              '</div></article>';
          }).join('');
      }
      // 日程が確定していないもの（載せないより、存在を知らせるほうを優先する方針）
      var tent = events.filter(function (e) {
        return e.tentative && (e.dates || []).some(function (d) { return d >= today; });
      }).filter(passAge);
      if (tent.length) {
        html += '<' + hSub + ' class="bvc-tailhead">🔎 日程がまだ確定していないもの' + '</' + hSub + '>' +
          '<p class="bvc-tailnote">例年の時期から拾ったものです。日付はカレンダーのマス目には入れていません。公式で確認してからお出かけください。</p>' +
          tent.map(function (e) {
            return '<div class="bvc-tentrow"><span class="bvc-tentwhen">' + esc(e.when || '') + '</span>' +
              '<span class="bvc-tentname">' + prTag(e) + esc(e.name) + '</span>' +
              // ★素の <a> だと 17x56px で、同じページのほかの公式リンク（44px以上）より
              //   ずっと押しにくかった。同じボタンの形に揃える。
              (e.mapq ? ' <a class="bvc-btn bvc-btn-sub" href="' + esc(mapURL(e.mapq)) +
                '" target="_blank" rel="noopener">📍 地図</a>' : '') +
              (safeURL(e.url)
                ? ' <a class="bvc-btn bvc-btn-sub" href="' + esc(safeURL(e.url)) +
                  '" target="_blank" rel="noopener">🔗 公式</a>'
                : '') + '</div>';
          }).join('');
      }
      // いつでも行ける定番（プール・水遊び・常設）
      if ((data.standing || []).length) {
        html += '<' + hSub + ' class="bvc-tailhead">🌊 いつでも行ける定番' + '</' + hSub + '>' +
          data.standing.map(function (s) {
            return '<article class="bvc-card"><p class="bvc-when">' + esc(s.span) + '</p>' +
              '<' + hName + ' class="bvc-name">' + esc(s.name) + '</' + hName + '>' +
              (s.place ? '<p class="bvc-place">' + esc(s.place) + '</p>' : '') +
              (s.summary ? '<p class="bvc-desc">' + esc(s.summary) + '</p>' : '') +
              (s.kidsNote && s.kidsNote !== s.summary ? '<p class="bvc-kids">' + esc(s.kidsNote) + '</p>' : '') +
              '<p class="bvc-meta">' + agesHTML(s.ages) + (s.cost ? '<span class="bvc-cost">' + esc(s.cost) + '</span>' : '') + '</p>' +
              '<div class="bvc-btns">' +
              (s.mapq ? '<a class="bvc-btn bvc-btn-sub" href="' + esc(mapURL(s.mapq)) + '" target="_blank" rel="noopener">📍 地図</a>' : '') +
              (safeURL(s.url) ? '<a class="bvc-btn bvc-btn-sub" href="' + esc(safeURL(s.url)) + '" target="_blank" rel="noopener">🔗 公式</a>' : '') +
              '</div></article>';
          }).join('');
      }
      $tail.innerHTML = html;
    }

    function uniq(a) { return a.filter(function (v, i) { return a.indexOf(v) === i; }); }

    // キーボードでも日を選べるように。Enter/Space で決定、矢印キーで隣のマスへ。
    // 予定のある日だけが tabindex を持つので、矢印が無いと Tab を何十回も押すことになる。
    root.addEventListener('keydown', function (e) {
      var cell = e.target.closest && e.target.closest('.bvc-cell');
      if (!cell) return;
      if (e.key === 'Enter' || e.key === ' ') {
        if (cell.classList.contains('tap')) { e.preventDefault(); cell.click(); }
        return;
      }
      var step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[e.key];
      if (!step) return;
      e.preventDefault();
      var cells = [].slice.call(root.querySelectorAll('.bvc-cell'));
      var i = cells.indexOf(cell);
      // 予定のある（=フォーカスできる）マスまで進む
      for (var j = i + step; j >= 0 && j < cells.length; j += step > 0 ? 1 : -1) {
        if (cells[j].classList.contains('tap')) { cells[j].focus(); return; }
      }
    });
  }

  global.BVCalendar = { mount: mount };
})(window);
