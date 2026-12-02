/**
 * ぼんぼやーじゅ通信「掲載のご依頼・お問い合わせ」フォームを作る（Google Apps Script）— 2026-12-02
 *
 * オーナー「ホームページのいちばん下で、掲載してほしい人がすぐ見られるように。メールと、こういうふうに載せてほしいという問い合わせのフォームを」
 *
 * 使い方（1回だけ・約2分）:
 *  1) https://script.google.com/ を開く →「新しいプロジェクト」
 *  2) 既定のコードを全部消して、このファイルの中身を貼り付け
 *  3) 上の関数の選択で「createContactForm」を選び ▶ 実行
 *  4) 初回は権限の確認 →「詳細」→「（安全ではないページ）に移動」→ 許可
 *     （自分のアカウントで作る自作スクリプトなので問題ありません）
 *  5) 自分あてに「フォームができました」のメールが届く → その中の「回答のURL」を Claude に貼る
 *     （ホームページのいちばん下に「フォームで送る」ボタンを付ける）
 *
 * できるもの:
 *  - フォーム「ぼんぼやーじゅ通信 掲載のご依頼・お問い合わせ」と、回答のスプレッドシート
 *  - 回答が届くたびに、自分あてにメールが届くしかけ（トリガー）。もう一度実行するとフォームが2つになるので、実行は1回だけ
 *
 * 🔒 回答には主催の方の連絡先が入る。受信箱と同じ扱い（CLAUDE.md「受信箱は見ない」）。
 *    Claude が読むのは、オーナーが「この回答」と言って貼ったものだけ。
 */
function createContactForm() {
  var form = FormApp.create('ぼんぼやーじゅ通信 掲載のご依頼・お問い合わせ');
  form.setDescription(
    '親子で参加できる催し・講座・教室の体験会などを、毎週のLINE通信とホームページのカレンダーで紹介しています。掲載は無料です。\n' +
    '日程や内容は、告知のページやチラシで確かめてから載せます。チラシのPDFは、お返事のメールに添えてお送りください。\n' +
    'いただいた連絡先は、お返事のためだけに使います。'
  );
  form.setCollectEmail(false);
  form.setAllowResponseEdits(false);
  form.setShowLinkToRespondAgain(false);
  form.setConfirmationMessage('ありがとうございます。内容を確かめて、お返事先にご連絡します（数日かかることがあります）。');

  form.addMultipleChoiceItem().setTitle('ご用件')
    .setChoiceValues(['催しを載せてほしい', 'チラシを置ける（施設・お店）', '載っている内容の訂正', '協賛について', 'その他'])
    .setRequired(true);
  form.addTextItem().setTitle('団体・お店・教室のお名前').setRequired(true);
  form.addTextItem().setTitle('ご担当の方のお名前');
  form.addTextItem().setTitle('お返事先のメールアドレス').setRequired(true)
    .setValidation(FormApp.createTextValidation().requireTextIsEmail().setHelpText('メールアドレスの形で入れてください').build());

  form.addSectionHeaderItem().setTitle('催しのこと').setHelpText('載せてほしい催しがあるときだけ。分かる範囲で大丈夫です');
  form.addTextItem().setTitle('催しの名前');
  form.addTextItem().setTitle('日時').setHelpText('例: 2027年1月16日(土) 10:00〜14:00');
  form.addTextItem().setTitle('場所').setHelpText('施設の名前と住所');
  form.addTextItem().setTitle('対象・料金・申込').setHelpText('例: 未就学の子と保護者／無料／申込不要');
  form.addTextItem().setTitle('告知のページ・SNSのURL').setHelpText('ホームページや Instagram などの投稿。載せる前に、ここで日程を確かめます');

  form.addParagraphTextItem().setTitle('載せてほしいこと・ご質問').setRequired(true)
    .setHelpText('「この写真を使ってほしい」「この一言を添えてほしい」なども、こちらに');

  var ss = SpreadsheetApp.create('ぼんぼやーじゅ通信 掲載のご依頼（回答）');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());

  ScriptApp.newTrigger('notifyContactForm').forForm(form).onFormSubmit().create();

  var url = form.getPublishedUrl();
  var shortUrl = url;
  try { shortUrl = form.shortenFormUrl(url); } catch (err) { /* 短いURLが作れないときは長いまま */ }
  var body =
    '掲載のご依頼フォームができました。\n\n' +
    '回答のURL（これを Claude に貼る）: ' + shortUrl + '\n' +
    '（長いURL: ' + url + '）\n' +
    'フォームの編集: ' + form.getEditUrl() + '\n' +
    '回答のシート: ' + ss.getUrl() + '\n\n' +
    '回答が届くたびに、このアドレスにメールが届きます。';
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '【ぼんぼやーじゅ】掲載のご依頼フォームができました', body);
  Logger.log(body);
}

/** 回答が届いたら、自分あてにメール（createContactForm が入れたトリガーから呼ばれる） */
function notifyContactForm(e) {
  var lines = e.response.getItemResponses().map(function (r) {
    return '■ ' + r.getItem().getTitle() + '\n' + r.getResponse();
  });
  MailApp.sendEmail(
    Session.getEffectiveUser().getEmail(),
    '【ぼんぼやーじゅ】掲載のご依頼が届きました',
    lines.join('\n\n') + '\n\n（フォームの「回答」タブか、回答のシートでも見られます）'
  );
}
