// =============================================================
// sw.js  ―  サービスワーカー（オフラインで動かすための仕組み）
// -------------------------------------------------------------
// しくみ：
//  ・最初に開いたとき、下の FILES をタブレットの中に保存（キャッシュ）します。
//  ・ネットにつながっているときは、新しいファイルを取りに行き、キャッシュも更新します。
//  ・ネットにつながっていないときは、キャッシュから表示します。
//
// ★ 新しい画面やファイルを足したら、FILES に追加して、
//   CACHE_NAME の数字を1つ上げてください（v1 → v2）。
// =============================================================

const CACHE_NAME = 'seat-change-v5';

// オフラインでも使えるようにしておくファイルの一覧
const FILES = [
  './',
  './index.html',
  './roster.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/error-display.js',
  './js/app-common.js',
  './js/storage.js',
  './js/seat-geometry.js',
  './js/roster.js',
  './constraints.html',
  './css/constraints.css',
  './js/constraints.js',
  './js/seat-rules.js',
  './js/seat-solver.js',
  './seating.html',
  './history.html',
  './js/seating.js',
  './js/history.js',
  './js/seat-view.js',
  './js/seat-check.js',
  './js/seat-check-fallback.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

// インストール時：ファイルをまとめてキャッシュに入れる
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()) // すぐに新しい版を使い始める
  );
});

// 有効化時：古い版のキャッシュを消す
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// ファイルを読み込むたび：まずネット、だめならキャッシュ
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // 取れたらキャッシュも新しくしておく
        if (response.ok && new URL(event.request.url).origin === self.location.origin) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() =>
        // オフライン：キャッシュから返す（?付きのURLでも見つかるように）
        caches.match(event.request, { ignoreSearch: true })
          .then((hit) => hit || caches.match('./index.html'))
      )
  );
});
