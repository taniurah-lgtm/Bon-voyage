/**
 * 年齢別ページの「行く予定」ボタンの数を数える Google Apps Script — 2026-12-05
 *
 * オーナー（12/5）「年齢別の各イベントに『行く予定』ボタンを追加して、そこに投票した方が早くないですか？」
 *   → 12/9号から。名前も書き込みも無い。押した数だけが見える（3人から表示）。
 *
 * ────────────────────────────────────────────────────────────
 * 置き方（初回だけ・5分ほど）
 *
 *  1. https://script.google.com/ →「新しいプロジェクト」
 *  2. 既定のコードを全部消して、このファイルの中身をぜんぶ貼り付けて保存
 *  3. 上の関数の選択で setup を選んで「実行」。初回は認可画面が出るので許可する
 *     （「詳細」→「（安全ではないページ）に移動」→ 許可。自分で作った自分のスクリプトなので大丈夫）
 *     → 実行ログに、数がたまるスプレッドシートのURLが出る
 *  4. 右上「デプロイ」→「新しいデプロイ」→ 歯車から「ウェブアプリ」
 *       次のユーザーとして実行: 自分
 *       アクセスできるユーザー: 全員          ← ここが「全員」でないとボタンが動かない
 *  5. 出てくる「ウェブアプリのURL」（https://script.google.com/macros/s/.../exec）を Claude に貼る
 *     （Claude が data/going.json に入れて、年齢別ページを作り直す。URLはページのJSに載るので秘密ではない）
 *
 * ★コードを直したら、「デプロイの管理」→ 鉛筆 →「新しいバージョン」で出し直す。保存だけでは変わらない。
 *
 * ────────────────────────────────────────────────────────────
 * 中身
 *  - シートの1行が1つの催し。列: 鍵（12文字・台帳IDは出さない）／催しの名前／数／最後に押された日時／号
 *  - GET  ?keys=鍵,鍵,…  → {"鍵": 数, …}（ページを開いたとき）
 *  - POST {"k": 鍵, "n": 催しの名前, "d": 1 か -1, "i": 号の日付}（押した・取り消した）
 *  - 名前・連絡先・端末の情報は受け取らない。数は0より下にならない
 *  - このURLを知っていれば誰でも押せる（1人1回はページ側でそのブラウザに覚えさせているだけ）。目安の数として使う
 */

var SHEET_NAME = '行く予定';
var PROP_SS = 'BV_GOING_SS_ID';
var HEADERS = ['鍵', '催し', '数', '最後に押された', '号'];
var KEY_RE = /^[0-9a-f]{12}$/;

function setup() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(PROP_SS);
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('ぼんぼやーじゅ通信 行く予定の数');
  if (!id) props.setProperty(PROP_SS, ss.getId());
  var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) sh.appendRow(HEADERS);
  sh.setFrozenRows(1);
  var first = ss.getSheets()[0];
  if (first.getName() !== SHEET_NAME && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);
  Logger.log('数がたまるシート: ' + ss.getUrl());
  Logger.log('次は「デプロイ」→「新しいデプロイ」→ ウェブアプリ（実行: 自分／アクセス: 全員）');
}

function sheet_() {
  var id = PropertiesService.getScriptProperties().getProperty(PROP_SS);
  if (!id) throw new Error('先に setup を実行してください');
  return SpreadsheetApp.openById(id).getSheetByName(SHEET_NAME);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var want = String((e && e.parameter && e.parameter.keys) || '').split(',').filter(function (k) { return KEY_RE.test(k); });
  var out = {};
  if (!want.length) return json_(out);
  var rows = sheet_().getDataRange().getValues();
  var set = {};
  want.forEach(function (k) { set[k] = true; });
  for (var i = 1; i < rows.length; i++) {
    var k = String(rows[i][0]);
    if (set[k]) out[k] = Math.max(0, Number(rows[i][2]) || 0);
  }
  return json_(out);
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false }); }
  var k = String(body.k || '');
  var d = Number(body.d);
  if (!KEY_RE.test(k) || (d !== 1 && d !== -1)) return json_({ ok: false });
  var name = String(body.n || '').slice(0, 80);
  var issue = String(body.i || '').slice(0, 10);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = sheet_();
    var rows = sh.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === k) {
        var n = Math.max(0, (Number(rows[i][2]) || 0) + d);
        sh.getRange(i + 1, 3, 1, 2).setValues([[n, new Date()]]);
        if (issue) sh.getRange(i + 1, 5).setValue(issue);
        return json_({ ok: true, n: n });
      }
    }
    var first = Math.max(0, d);
    sh.appendRow([k, name, first, new Date(), issue]);
    return json_({ ok: true, n: first });
  } finally {
    lock.releaseLock();
  }
}
