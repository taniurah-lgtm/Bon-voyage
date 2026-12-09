#!/usr/bin/env bash
# 無料通信を「commit → push → LINE配信 → 送信検証」まで1コマンドで通す。
#
# なぜこれが要るか:
#   2026-07-22 / 07-29 / 08-05 / 08-12 の4回、「LINE配信は成功・pushだけ失敗」で
#   リポジトリに記録が残らなかった。手順書には書いてあったが守られなかったので、
#   手順ではなく**道具**にした。
#
# いちばん大事な性質: **push が通らないかぎり LINE を送らない。**
#   先に送ってしまうと、届いたのに記録が無い状態になり、あとから復元できない。
#
# 使い方:
#   scripts/publish_report.sh reports/free/2026-08-26.md            … 配信する
#   scripts/publish_report.sh reports/free/2026-08-26.md --check    … 検査だけ。送らない
#   scripts/publish_report.sh reports/free/2026-08-26.md --force    … 枠を超えても送る
#
# 🔴 --check を足した理由（2026-09-22）:
#   「中身を確かめたい」だけでこれを実行してしまい、commit と push まで走った。
#   配信の直前（5/5）で止まったので事故にはならなかったが、**止まったのは偶然**だった。
#   **確かめる道が無い道具は、確かめるために実行される。**
set -uo pipefail

BRANCH="claude/family-event-planning-rfwmo8"
REPORT="${1:-}"
MODE="${2:-}"
FORCE=""
CHECK_ONLY=""
case "$MODE" in
  --force) FORCE="--force" ;;
  --check|--dry-run) CHECK_ONLY="1" ;;
  "") ;;
  *) echo "ERROR: 知らないオプション: $MODE（--check か --force）" >&2; exit 1 ;;
esac

die(){ echo "ERROR: $*" >&2; exit 1; }
note(){ echo "  $*"; }

[[ -n "$REPORT" ]] || die "使い方: $0 <レポートファイル> [--force]"
[[ -f "$REPORT" ]] || die "ファイルがありません: $REPORT"
[[ -s "$REPORT" ]] || die "ファイルが空です: $REPORT"

echo "▶ 1/5 事前検査"

# 🔴 2026-09-22: 下書きの指示ブロックは <!-- --> で書かれていることがあり、
#    下の grep では拾えていなかった。line_report.sh 側でコメントを落とすようにしたので、
#    ここでは「落とした後の本文」を検査し、数字も落とした後で数える。
BODY=$(mktemp)
python3 - "$REPORT" > "$BODY" <<'PYEOF'
import re, sys
t = open(sys.argv[1], encoding='utf-8').read()
t = re.sub(r'<!--.*?-->', '', t, flags=re.S)
print(re.sub(r'\n{3,}', '\n\n', t).strip('\n'))
PYEOF
# 🔴 wc -m は LANG が未設定だとバイト数を返す（日本語で約2.4倍）。
#    2026-09-22、1,441文字の号が 3,478 と出て「上限超え」に見えた。
#    2026-09-16 の分割文字化けと同じ原因。**文字を数えるのは python3 に任せる。**
count_chars(){ python3 -c 'import sys;print(len(open(sys.argv[1],encoding="utf-8").read()))' "$1"; }
RAWC=$(count_chars "$REPORT")
CHARS=$(count_chars "$BODY")
if (( RAWC - CHARS > 10 )); then
  note "下書きの指示ブロックを $(( RAWC - CHARS )) 文字ぶん落としました（読者には届きません）"
fi

# 落とした後の本文に、指示書き・内部ラベル・台帳IDが残っていないか。
# 「（配信の朝に入れます）」は天気の差し込み待ちの印。残ったまま送らない（2026-09-27）。
LEAK=$(grep -nE '配信の朝に入れます|決めてあげる|配信前にやること|区切り線より下|版下|^# 【下書き】|ここまで指示|TODO|台帳|巡回|scripts/|sent\.log|E[0-9]{2,3}[ 　]*[（(]' "$BODY" || true)
if [[ -n "$LEAK" ]]; then
  echo "$LEAK" >&2
  rm -f "$BODY"
  die "本文に指示書き/内部ラベルが混ざっています。取り除いてから再実行してください。"
fi

# 🔴 行数は「空行を除いた行数」で数える。9/2便＝1,468文字・全51行・空行を除いて42行。
#    docs/line-setup.md の上限はこの数え方。全行で数えると毎回オーバーに見える。
LINES=$(grep -cve '^[[:space:]]*$' < "$BODY")
# 🆕 2026-11-01 オーナー決定: **毎週の号（reports/free/YYYY-MM-DD.md）の LINE 本文は短く（目安650文字）**
#    （「ブラウザ（年齢別ページ）を目立たせたい」）。同日、天気はいつもどおり・一推しは補足ありに直して、目安を650に。
#    単発の1通（お礼・アンケートなど）は従来の上限
if [[ "$(basename "$REPORT")" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\.md$ ]]; then
  note "文字数: ${CHARS} / 行数: ${LINES}（空行を除く。毎週の号の目安 650文字）"
  if (( CHARS > 650 )); then
    note "⚠️ 650文字を超えています（CLAUDE.md の分量のきまり）。先取りと年齢別の前置きから削る（天気と一推しは削らない）"
  fi
else
  note "文字数: ${CHARS} / 行数: ${LINES}（空行を除く。上限 1,468文字 / 42行）"
  if (( CHARS > 1468 )) || (( LINES > 42 )); then
    note "⚠️ 上限を超えています（CLAUDE.md の分量のきまり）"
  fi
fi
echo "── 読者に届く本文（ここから）──"
cat "$BODY"
echo "── ここまで ──"
rm -f "$BODY"

# ★2026-10-21: 本文の前にはさむ画像（<!-- line-image: … -->）があれば、開けるかを見る
IMG=$(grep -oE '<!--[[:space:]]*line-image:[[:space:]]*https://[^ ]+\.(jpe?g|png)' "$REPORT" | sed -E 's/.*line-image:[[:space:]]*//' | head -1)
if [[ -n "$IMG" ]]; then
  for u in "$IMG" "${IMG%.*}-preview.${IMG##*.}"; do
    c=$(curl -s -o /dev/null -w '%{http_code} %{content_type} %{size_download}B' -m 20 "$u")
    note "画像: $u → $c"
  done
  note "（本文の前に画像を1枚はさみます。開けないときは本文だけ送ります）"
  # ★2026-12-06: 「行く予定」ボタンの案内画像は、ボタンが出る号でだけ（data/going.json の url が空だとボタンは出ない）
  if [[ "$IMG" == *-going.* ]] && ! python3 -c "import json,sys; sys.exit(0 if json.load(open('data/going.json')).get('url') else 1)" 2>/dev/null; then
    echo "🔴 案内画像は「行く予定」ボタンの話なのに、data/going.json の url が空です（ボタンが出ません）。" >&2
    echo "   url を入れてページを作り直すか、号のファイルから line-image の2行を外してください。" >&2
    echo "   （号そのものは止めない。画像のせいで号が届かない、は起こさない）" >&2
  fi
else
  note "画像: なし"
  # ★2026-12-09: 12/9号は案内画像（assets/line/2026-12-09-going.jpg）を作ってあったのに、号のファイルに line-image の行が無く、本文だけ届いた
  #   （配信のあとに画像だけ別に送った）。その号の日付の画像があるのに行が無ければ、知らせる（号は止めない）
  D=$(basename "$REPORT" .md)
  for f in docs/homepage/assets/line/"$D"-*.jpg docs/homepage/assets/line/"$D"-*.png; do
    [[ -e "$f" && "$f" != *-preview.* ]] || continue
    echo "🔴 この号の日付の案内画像があります（$f）が、号のファイルに line-image の行がありません。画像は届きません。" >&2
    echo "   送るなら号のファイルに <!-- line-image: https://bonvoya.nicomaru.tokyo/assets/line/$(basename "$f") --> を足してください。" >&2
  done
fi

if [[ -n "$CHECK_ONLY" ]]; then
  echo "▶ --check のため、ここで終了します。commit も push も配信もしていません。"
  exit 0
fi

echo "▶ 2/5 LINE無料枠の確認"
if [[ -z "${LINE_CHANNEL_ACCESS_TOKEN:-}" ]]; then
  die "LINE_CHANNEL_ACCESS_TOKEN が未設定です。"
fi
AUTH="Authorization: Bearer ${LINE_CHANNEL_ACCESS_TOKEN}"
QUOTA=$(curl -sS -m 20 -H "$AUTH" https://api.line.me/v2/bot/message/quota 2>/dev/null)
USED=$(curl -sS -m 20 -H "$AUTH" https://api.line.me/v2/bot/message/quota/consumption 2>/dev/null \
       | grep -oE '[0-9]+' | head -1)
YDAY=$(TZ=Asia/Tokyo date -d yesterday +%Y%m%d)
REACH=$(curl -sS -m 20 -H "$AUTH" "https://api.line.me/v2/bot/insight/followers?date=${YDAY}" 2>/dev/null \
        | grep -oE '"targetedReaches"[^0-9]*[0-9]+' | grep -oE '[0-9]+$')
LIMIT=$(echo "$QUOTA" | grep -oE '"value"[^0-9]*[0-9]+' | grep -oE '[0-9]+$')

note "プラン上限: ${LIMIT:-不明} / 今月の消費: ${USED:-不明} / 到達者数: ${REACH:-不明}"
if [[ -n "${LIMIT:-}" && -n "${USED:-}" && -n "${REACH:-}" ]]; then
  AFTER=$(( USED + REACH ))
  note "送信すると ${AFTER} 通になります"
  if (( AFTER > LIMIT )); then
    if [[ "$FORCE" != "--force" ]]; then
      die "無料枠を超えます(${AFTER} > ${LIMIT})。プランを見直すか、承知のうえなら --force を付けてください。"
    fi
    note "⚠️ 枠を超えますが --force のため続行します"
  fi
fi

echo "▶ 3/5 commit"
git add -A
if git diff --cached --quiet; then
  note "変更なし(既にコミット済み)"
else
  git commit -q -m "$(basename "$REPORT" .md) 号を配信" || die "commit に失敗しました"
  note "コミットしました"
fi

echo "▶ 4/5 push(通らなければ配信しない)"
PUSH_OK=0
for i in 1 2 3 4; do
  OUT=$(git push -u origin "$BRANCH" 2>&1)
  if [[ $? -eq 0 ]]; then PUSH_OK=1; note "push 成功(${i}回目)"; break; fi
  echo "$OUT" >&2
  if echo "$OUT" | grep -qiE 'non-fast-forward|fetch first|rejected'; then
    note "非fast-forward。pull --rebase して再試行します(SNS草案が毎朝同じブランチに入るため)"
    git pull --rebase origin "$BRANCH" >/dev/null 2>&1 || die "rebase に失敗しました。手動で解決してください。"
  else
    SLEEP=$(( 2 ** i ))
    note "ネットワーク起因の可能性。${SLEEP}秒待って再試行します"
    sleep "$SLEEP"
  fi
done

if (( PUSH_OK == 0 )); then
  echo
  echo "════════ push に失敗しました。LINEは送っていません ════════" >&2
  echo "このセッションは一時的な環境なので、コミットは失われます。" >&2
  echo "下のレポート全文を保存し、次のセッションで再投入してください。" >&2
  echo "──────── レポート全文 ────────" >&2
  cat "$REPORT" >&2
  echo "──────── ここまで ────────" >&2
  exit 1
fi

echo "▶ 5/5 LINE配信と送信検証"
if ! bash scripts/line_report.sh "$REPORT"; then
  echo "ERROR: LINE送信に失敗しました。pushは済んでいるので、レポートは残っています。" >&2
  exit 3
fi

TODAY=$(TZ=Asia/Tokyo date +%Y%m%d)
sleep 3
SENT=$(curl -sS -m 20 -H "$AUTH" "https://api.line.me/v2/bot/insight/message/delivery?date=${TODAY}" 2>/dev/null)
note "LINE側の送信記録(${TODAY}): ${SENT}"

# ★配信の記録(reports/free/sent.log)を push する。
#   ホームページの「最新号のプレビュー」はこの記録を見て切り替わるので、
#   ここを push しないとサイトが前の号のまま止まる。
#   commit は手順3で済んでいるが、sent.log が増えるのは配信のあと＝この時点。
echo "▶ 6/6 配信の記録を push"
if ! git diff --quiet -- reports/free/sent.log 2>/dev/null; then
  git add reports/free/sent.log
  git commit -q -m "$(basename "$REPORT" .md) 号を配信した記録"
  for i in 1 2 3 4; do
    if git push -u origin "$BRANCH" >/dev/null 2>&1; then note "配信の記録を push しました"; break; fi
    git pull --rebase origin "$BRANCH" >/dev/null 2>&1 || true
    (( i == 4 )) && echo "WARN: 配信の記録を push できませんでした。ホームページのプレビューは前の号のままです。" >&2
  done
else
  note "配信の記録に変更なし"
fi

echo
echo "✅ 完了: push・配信ともに成功しました"
echo "   レポート : $REPORT"
echo "   コミット : $(git rev-parse --short HEAD)"
