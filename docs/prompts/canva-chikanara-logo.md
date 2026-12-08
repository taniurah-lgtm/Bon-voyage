# Canva AI に「ちかなら」のロゴを頼む文（2026-12-08）

> 🔁 **実際に作ったのは Canva ではなく、スマホのアプリ「AI Logo Maker」**（2026-12-08 オーナーのスクショ）。この指示文をそのアプリで使った。ファイル名の canva は当時のまま

オーナー「ちかなら は Gemini じゃなくて Canva AI に頼む。既存の文字スタイルにない、ロゴのような ちかなら が良い」。
（`docs/prompts/gemini-chikanara-logo.md` は使わない）

- 頼むのは「ちかなら」の4文字のロゴだけ。上の小さな「近場の習い事図鑑」は、こちらでサイトの書体で組む
- **できたら**: 透過PNG（できればSVG）を、色つき・白抜きの2つで書き出してもらう → Claude が見出しに入れて、スマホ（390px）と PC の見本を見せる
- 画像生成AIは日本語の字が崩れやすい。崩れたら、英語の文で頼み直すか、Canva の文字（フォント）で組んでから形を手で直す

----- 日本語の指示文 -----

ひらがな4文字「ちかなら」のロゴを作ってください。

・用途：子育て家庭向けの、地域の習い事を探すウェブページのいちばん上の見出し。名前は「近場の習い事図鑑」で、「ちかなら」はその愛称です
・書体：既存のフォントそのままではなく、ロゴのために描いたオリジナルの文字。太めで、角の丸い、やさしい形。でも子どもっぽすぎず、親や教室の先生が見ても信頼できる、すっきりした印象
・文字は「ち」「か」「な」「ら」の4文字だけ。横一列。文字をはっきり読めること（祖父母でもすぐ読める）
・小さな記号を1つだけ、文字の一部に組み込む：「近場」を表す地図のピン（例：「か」の右の短い線をピンの形に）。ほかの飾り・キャラクター・動物・イラストは入れない
・色：メインは深い水色 #246E8C。ピンだけコーラル #EE7C64。背景は透明（見本は生成りの白 #FBF7EF の上で）
・1色だけ（#246E8C のみ）にしても、白抜きにしても成り立つこと
・スマホで高さ 32px くらいに小さく表示しても、つぶれずに読めること
・案を3つ：①丸くやさしい形 ②少し手書きのペンの線のような形 ③すっきりした幾何学的な形（どれもピンは入れる）

----- English prompt（日本語の字が崩れるときに） -----

Create a custom Japanese logotype for the hiragana word "ちかなら" (4 characters: ち, か, な, ら), set horizontally in one line.
It is the nickname of a local children's lessons directory website for families (full name 「近場の習い事図鑑」).
Hand-crafted lettering, not an existing font: bold, rounded, friendly, clean and trustworthy — not childish.
The characters must be clearly legible, even at 32px tall.
Integrate exactly one small symbol into a stroke: a map pin (for "nearby"), e.g. the short right stroke of "か" shaped like a pin. No mascot, no animals, no illustrations, no other decorations.
Colors: deep teal blue #246E8C for the letters, coral #EE7C64 for the pin only. Transparent background (preview on off-white #FBF7EF).
Must also work in a single color and in white (reversed).
Give 3 variations: (1) soft rounded, (2) slightly hand-drawn pen stroke, (3) clean geometric. Keep the pin in all three.

----- ここまで -----

## 答え（できたものを貼ったら、ここに記録する）

- 2026-12-08 オーナーが Canva AI の案を1つ選んで貼った（`docs/brand/chikanara-canva-2026-12-08.jpg`）。ち=オレンジ #ED913E／か=黄 #F7C242／な・ら=ミント #73D3AE の丸い線。ピンは入っていない → これをベースに、背景を抜いてページの見出しに入れた（`docs/homepage/assets/brand/chikanara.png`）
- ✅ 2026-12-08 オーナー「これでok」→ **ピンなしのこの形で決まり**
