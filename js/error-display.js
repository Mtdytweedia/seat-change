// =============================================================
// error-display.js  ―  エラーを画面の上に赤い帯で表示する
// -------------------------------------------------------------
// プログラムが途中で止まったとき、「どのファイルの何行目で」
// 「何が起きたか」を画面に出します。タブレットでは開発者ツールを
// 開きにくいので、この表示を見れば原因の見当がつきます。
// すべてのページで、ほかのスクリプトより先に読み込みます。
// =============================================================

(function () {
  // 赤い帯を作って画面の上に出す
  function showError(message, detail) {
    let box = document.getElementById('error-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'error-box';
      box.setAttribute('role', 'alert');
      document.body.prepend(box);
    }
    const item = document.createElement('div');
    item.className = 'error-item';
    item.innerHTML = '<strong>エラーが起きました：</strong>';
    const msg = document.createElement('span');
    msg.textContent = message; // textContent にすると、文字がそのまま表示される（安全）
    item.appendChild(msg);
    if (detail) {
      const small = document.createElement('div');
      small.className = 'error-detail';
      small.textContent = detail;
      item.appendChild(small);
    }
    const close = document.createElement('button');
    close.textContent = '閉じる';
    close.onclick = () => item.remove();
    item.appendChild(close);
    box.appendChild(item);
    // 開発者ツールのコンソールにも残す
    console.error('[seat-change]', message, detail || '');
  }

  // ふつうのエラー（例：存在しない関数を呼んだ）
  window.addEventListener('error', (event) => {
    const where = event.filename ? `${event.filename.split('/').pop()} の ${event.lineno} 行目` : '場所不明';
    showError(event.message, `場所：${where}`);
  });

  // 非同期処理（async/await）の中で起きたエラー
  window.addEventListener('unhandledrejection', (event) => {
    const r = event.reason || {};
    showError(r.message || String(r), r.stack ? r.stack.split('\n')[1] : '');
  });

  // ほかのファイルからも使えるようにする
  window.showError = showError;
})();
