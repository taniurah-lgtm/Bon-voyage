// 「行く予定」ボタン（2026-12-05〜）の共通部分。年齢別ページ（build-weekly.mjs）とカレンダー（build-calendar.mjs）で同じものを使う。
//   同じ催しは、どちらのページで押しても同じ鍵 → 同じ数（12/6 オーナー「年齢別だけでなく、カレンダーとも連携してほしい」）
//   data/going.json: { "url": "https://script.google.com/macros/s/…/exec", "from": "2026-12-09" }（url が空ならボタンは出ない）
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

export const GOING = existsSync('data/going.json') ? JSON.parse(readFileSync('data/going.json', 'utf8')) : {};
// 鍵は台帳IDから作る（ページに台帳IDを出さないため、ハッシュの先頭12文字）
export const goKey = (id) => createHash('sha256').update('bv-going:' + id).digest('hex').slice(0, 12);
// 人数を出しはじめる数（3人以上）
export const GOING_MIN = 3;
