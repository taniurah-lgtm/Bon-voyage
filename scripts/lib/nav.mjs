// 全ページ共通のナビの2段目（2026-11-05 オーナー「スマホだと園庭開放や児童館に行くのが大変。カレンダーやマップと同じく上でタップできるように」）
// 1段目: 通信の名前・LINEで受け取る。2段目: カレンダー／マップ／幼稚園だより（もと園庭開放）／児童館・図書館（いつも見える。狭い画面では横に流せる）
// 🔁 2026-12-03 オーナー「幼稚園だより、カフェ、スクールガイドではなく、スクールガイド、カフェ、幼稚園だより のタブの順番に」
const ITEMS = [
  { key: 'cal', href: '/calendar.html', icon: '📅', label: 'カレンダー' },
  { key: 'map', href: '/map.html', icon: '🗺️', label: 'マップ' },
  { key: 'lessons', href: '/school.html', icon: '🎒', label: '習い事 ちかなら' }, // 2026-12-02 公開。🔁 2026-12-08 オーナー: 名前を「近くの習い事図鑑 ちかなら」に（Gemini と相談して決めた）。URL は school.html のまま
  { key: 'cafe', href: '/cafe.html', icon: '☕', label: 'カフェ情報' }, // 2026-11-23 オーナー「カフェも同じテンションでタブに」
  { key: 'entei', href: '/entei.html', icon: '🏫', label: '幼稚園だより' }, // 2026-11-22「こだいら幼稚園だより」に（もと園庭開放）
  { key: 'teirei', href: '/teirei.html', icon: '📚', label: '児童館・図書館' },
];
export function navSub(current = '') {
  const a = ITEMS.map((i) => `<a href="${i.href}"${i.key === current ? ' aria-current="page"' : ''}><span aria-hidden="true">${i.icon}</span>${i.label}</a>`).join('');
  return `  <div class="bvnav-sub"><div class="bvnav-sub-in">${a}</div></div>`;
}
export const NAV_SUB_ITEMS = ITEMS;
