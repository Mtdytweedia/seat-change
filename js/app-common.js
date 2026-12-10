// =============================================================
// app-common.js  ―  すべてのページで最初に動かす共通の処理
// -------------------------------------------------------------
// ・オフラインで動くための「サービスワーカー」(sw.js) を登録します。
// ・ブラウザに「データを勝手に消さないで」とお願いします。
// =============================================================

import { requestPersistentStorage } from './storage.js';

// サービスワーカーの登録（Chrome が対応していれば）
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      // ./sw.js は index.html と同じ場所にあるファイル
      await navigator.serviceWorker.register('./sw.js');
      console.log('[app-common] オフライン用の準備ができました');
    } catch (e) {
      // ここで失敗してもアプリ自体は使えます（オフラインにならないだけ）
      console.warn('[app-common] サービスワーカーの登録に失敗:', e);
    }
  });
}

requestPersistentStorage().then((ok) => {
  console.log('[app-common] データを消さない設定:', ok ? 'OK' : '未対応または拒否');
});
