/*
 * GoatCounter の API を読む（scripts/gc-stats.mjs・scripts/reader-sources.mjs が使う）。
 *
 * 鍵: 作業場所の「ネットワークシークレット」に bonvoya.goatcounter.com 用の Authorization: Bearer … がある
 *     （2026-12-12 オーナー登録。権限は「統計を読む」だけ）。通信のときに外側で付くので、ここには無い。
 * 🔴 Content-Type: application/json を付けないと、API が HTML のエラー画面を返す。
 * 🔴 日付だけ（2026-12-12）を渡すと UTC で区切られ、日本時間の朝9時で切れる。
 *    「+09:00」の書き方も日の振り分けがずれる（12/12 が 298＋翌日0）。UTC の時刻（Z）で渡すと合う（306）。
 */
import { execFileSync } from 'node:child_process';

const BASE = 'https://bonvoya.goatcounter.com/api/v0';

export const jst = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(d);
export const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** 日本時間の start 0:00 〜 end 23:59 を、API に渡す形にする */
export const range = (start, end) => ({ start: `${addDays(start, -1)}T15:00:00Z`, end: `${end}T14:59:59Z` });

export function die(msg) {
  console.error(msg);
  process.exit(1);
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// 🔴 続けて呼ぶと「rate limited exceeded; try again in 254ms」が返る（2026-12-12）。少し待って、やり直す
export function api(path, params = {}, tries = 6) {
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
  if (/rate limit/i.test(String(j.error || '')) && tries > 1) {
    sleep(1000);
    return api(path, params, tries - 1);
  }
  if (j.error || j.errors) die(`GoatCounter のエラー: ${JSON.stringify(j.error || j.errors)}`);
  return j;
}

/** 期間のページ・ボタンの行をぜんぶ（100行ずつ、取った行を除いて次を取る） */
export function allHits(start, end) {
  const rows = [];
  for (let i = 0; i < 30; i++) {
    const p = { ...range(start, end), limit: 100 };
    if (rows.length) p.exclude_paths = rows.map((h) => h.path_id).join(',');
    const j = api('/stats/hits', p);
    rows.push(...j.hits);
    if (!j.more) break;
  }
  return rows;
}
