/*
 * どのまな Service Worker — Minimal Foundation + Pilot Small App-Shell Precache
 * + First-Launch Offline Readiness Contract + Offline Navigation Contract
 * (Phase T9-B、T9-C''のevent.waitUntil hardening、T9-C4のPilot Offline
 * Contract、T9-C5のFirst-Launch Offline Readiness Contract、T9-C6の
 * Offline Navigation Contract)
 *
 * 設計根拠: docs/design-system/donomana-pwa-architecture-v1_0.md
 *   - Offline Level B(Visited-app offline)。Full Site Precache禁止(§9/§11)。
 *     ※Pilotのみ例外としてinstall時precacheへ昇格(T9-C4、Pilot Small App
 *       Shell)。35アプリ全体のFull Precacheとは規模・方針が異なる。
 *   - Architecture B(App Shell + Runtime Cache)。非Pilotは引き続きRuntime
 *     Cache中心(訪問時にのみcache)、変更なし。
 *   - HTML: Network First + offline fallback(§8/§13)。
 *   - Controlled Update: skipWaiting()を無条件実行しない(§14/§23-26)。
 *   - localStorage/IndexedDBには一切触れない(§17、Critical Constraint)。
 *
 * Pilot Offline Contract(T9-C4):
 *   Pilotページは、Service Worker installが正常完了した時点でoffline-ready
 *   である。利用者が各Pilotページを事前訪問したことをoffline利用の前提と
 *   しない(T9-C''のiPad実機再検証で判明した、「訪問直後にHome Screen appを
 *   force-quitするとruntime cache書込みが完了しきらないことがある」という
 *   実機知見への対応。event.waitUntilによる保護だけでは、ページ訪問から
 *   force-quitまでの時間差が十分でない場合のraceを解消できないため)。
 *
 * First-Launch Offline Readiness Contract(T9-C5):
 *   「install途中でprocessが強制終了されてもoffline-ready」はWeb Platform上
 *   保証不能(T9-C4 Gate Aの実機失敗で確認済み)。T9-C5はこれを認め、代わりに
 *   「installが正常完了する前にforce-quitされた場合は、その旨を利用者(支援者
 *   /教員)へ明確に伝え、待ってから持ち出してもらう」という製品契約へ転換
 *   した。SW側はCHECK_OFFLINE_READYメッセージでREQUIRED_PRECACHE_URLSの
 *   実際のcache完全性を返すのみで、ready/UI状態管理はpwa-register.js側の
 *   責務(このファイルはfixed timeoutの概念を一切持たない)。
 *
 * Offline Navigation Contract(T9-C6):
 *   「offline-ready」とは、単にPilotアプリ本体のHTMLがcache済みという意味
 *   ではない。**利用者がTopから通常のUI導線(リンクをたどる操作)だけで実際に
 *   その教材へ到達できること**を意味する。T9-C5実機Gate Aで、janken/tokeiは
 *   readiness banner「準備完了」表示後もofflineで開けなかった -- 原因は
 *   Top→教材本体の間に`/app-details/{app}-detail.html`という中間ページが
 *   実在し(index.htmlのapp cardは教材本体ではなくdetail pageへlinkする)、
 *   このdetail pageがPilot allowlist・precache双方の対象外だったため。
 *   learning-records.htmlはTopから直接linkされ中間ページを持たないため、
 *   この不具合の影響を受けなかった(§46.2参照)。
 *   PILOT_DETAIL_PATHSとしてこの中間ページを明示的な集合とし、
 *   PILOT_NAVIGABLE_PATHS(=PILOT_PATHS∪PILOT_DETAIL_PATHS)を、navigation
 *   介入対象・REQUIRED_PRECACHE_URLSの両方が参照する単一のSource of Truth
 *   とする(手書きの重複を避ける)。
 *
 * Pilot allowlist(トップ+下記の教材ページのみ、他ページの挙動は変えない、§9/§10。
 *   オフライン束Bで教材7本が増えた。正しい一覧は下の PILOT_PATHS / PILOT_DETAIL_PATHS):
 *   /            (App Shell、既存トップページ)
 *   /learning-records.html
 *   /janken-app.html
 *   /tokei-app.html
 * Pilot Detail(Top→教材本体への必須中間ページ、T9-C6):
 *   /app-details/janken-app-detail.html
 *   /app-details/tokei-app-detail.html
 *
 * 非Pilotページ(matching-app.html等)は、このService Workerが登録されていても
 * fetchをそのままネットワークへ素通しするだけで、cacheへの書込み・応答の
 * 差し替えを一切行わない(No-op原則、§10)。
 */
'use strict';

/* precache-build: 自動挿入 (generate.js) */
var PRECACHE_BUILD_ID = 'dd60c505ec3f';
var GENERATED_PRECACHE_SCRIPTS = [
  '/assets/js/bosai-record-detail.js',
  '/assets/js/cashless-record-detail.js',
  '/assets/js/cup-game-record-detail.js',
  '/assets/js/directions-record-detail.js',
  '/assets/js/dotchiga-ii-record-detail.js',
  '/assets/js/janken-record-detail.js',
  '/assets/js/junban-record-detail.js',
  '/assets/js/kana-record-detail.js',
  '/assets/js/kana-record-trace-renderer.js',
  '/assets/js/katachi-awase-record-detail.js',
  '/assets/js/kurabeyou-record-detail.js',
  '/assets/js/matching-record-detail.js',
  '/assets/js/miru-hirogaru-record-detail.js',
  '/assets/js/mitsukete-record-detail.js',
  '/assets/js/mogura-tataki-record-detail.js',
  '/assets/js/nazori-record-detail.js',
  '/assets/js/okane-record-detail.js',
  '/assets/js/process-record-viewer.js',
  '/assets/js/pwa-register.js',
  '/assets/js/record-dashboard-foundation.js',
  '/assets/js/record-dashboard-ui.js',
  '/assets/js/record-trace-renderer.js',
  '/assets/js/register-record-detail.js',
  '/assets/js/ringo-potton-record-detail.js',
  '/assets/js/sakana-tsuri-record-detail.js',
  '/assets/js/sawatte-hirogaru-record-detail.js',
  '/assets/js/shiritori2-record-detail.js',
  '/assets/js/sst-record-detail.js',
  '/assets/js/sugoroku-record-detail.js',
  '/assets/js/suji-record-detail.js',
  '/assets/js/timetable-record-detail.js',
  '/assets/js/tokei-record-detail.js'
];
/* /precache-build */

// オフライン束A: SHELL_CACHE(事前キャッシュ)の名前は、事前キャッシュ対象ファイルの内容から
// generate.js が決める PRECACHE_BUILD_ID を含む。対象ファイルの内容が変わると名前も変わり、
// 新しいSWがinstallされてactivateされた時点で、古い版(名前が違うdonomana-shell-*)は
// 下のactivateで消える。手でバージョンを変える必要はなく、変え忘れて古い事前キャッシュが
// 残ることもない(内容が同じなら名前も同じなので、毎回作り直されることもない)。
// RUNTIME_CACHE(訪問時に保存する分)は、名前を固定して更新をまたいで残す。中身は
// Network Firstで訪問のたびに上書きされるため、古い画面が残り続けることはない。
var SHELL_CACHE = 'donomana-shell-' + PRECACHE_BUILD_ID;
var RUNTIME_CACHE = 'donomana-runtime-v1';
var CACHE_PREFIX = 'donomana-';

// Network First + runtime cache対象のnavigation先(§9のPilot allowlist)。
// 「Pilotページ」= 教材本体のページ。handleSubResource() の「このsub-resourceはPilotページ
// から読み込まれたか」判定の基準になる(詳細ページは、束Bで別に加えた -- 下記参照)。
// オフライン束B: 教材7本(かたちをあわせよう・くらべよう・さわってひろがる・しりとり・すうじ・カップゲーム・マッチング)を加えた。
var PILOT_PATHS = [
  '/',
  '/learning-records.html',
  '/janken-app.html',
  '/tokei-app.html',
  '/katachi-awase-app.html',
  '/kurabeyou-app.html',
  '/sawatte-hirogaru-app.html',
  '/shiritori2.html',
  '/suji-manabou.html',
  '/cup_game.html',
  '/matching-app.html'
];

// T9-C6: Top(index.html)のapp cardはPilotアプリ本体ではなくdetail pageへ
// linkする(generate.jsが生成するapp-details/*.html)。learning-records.html
// はTopから直接linkされるため対象外(直接linkの教材が増えた場合のみ追記)。
var PILOT_DETAIL_PATHS = [
  '/app-details/janken-app-detail.html',
  '/app-details/tokei-app-detail.html',
  '/app-details/katachi-awase-app-detail.html',
  '/app-details/kurabeyou-app-detail.html',
  '/app-details/sawatte-hirogaru-app-detail.html',
  '/app-details/shiritori2-detail.html',
  '/app-details/suji-manabou-detail.html',
  '/app-details/cup_game-detail.html',
  '/app-details/matching-app-detail.html'
];

// Offline Navigation Contract(T9-C6)のSource of Truth: 「Topから通常のUI
// 導線だけで実際に到達できる、offline対応が必要な全navigation先」。
// navigation介入対象(下記isNavigablePilotPath)とREQUIRED_PRECACHE_URLSの
// 両方がこの配列を直接参照し、手書きの重複を持たない。
var PILOT_NAVIGABLE_PATHS = PILOT_PATHS.concat(PILOT_DETAIL_PATHS);

function isPilotPath(pathname) {
  return PILOT_PATHS.indexOf(pathname) !== -1;
}

function isNavigablePilotPath(pathname) {
  return PILOT_NAVIGABLE_PATHS.indexOf(pathname) !== -1;
}

// Pilot Offline Contract(T9-C4)+Offline Navigation Contract(T9-C6)の対象
// asset。install完了時点でこの全件がcacheされていなければ、install自体を
// 失敗させる(下記install handler参照)。PILOT_NAVIGABLE_PATHS(教材本体+
// 必須detail中間ページ)+その専用JSのみ。対象外の教材・詳細ページの画像は
// 一切含めない(Full Site Precacheではない、非Pilot isolationを維持)。
// 専用JSは、手書きせず、これらのページが読み込むスクリプトから generate.js が生成する
// (GENERATED_PRECACHE_SCRIPTS)。learning-records.htmlの記録用JS(*-record-detail.js等)も含む
// (オフライン束A)。これらは必須に入れる: 「準備完了」と表示されたのに記録の詳細が出ない、
// という状態を作らないため。生成時に全ファイルの存在を確かめるので、存在しないURLで
// installが失敗することはない。
var REQUIRED_PRECACHE_URLS = PILOT_NAVIGABLE_PATHS.concat(GENERATED_PRECACHE_SCRIPTS);

// offline.html/site.webmanifestはPilot Offline Contractの必須条件ではない
// 付随asset(offline.htmlはPilotページ自体がSHELL_CACHEにprecacheされている
// 限り実際には参照されない最終fallback、site.webmanifestはinstall/表示用)。
// 従来どおり1件の失敗でinstall全体を失敗させないbest-effort(§45を維持)。
var OPTIONAL_PRECACHE_URLS = ['/offline.html', '/site.webmanifest'];

// ────────────────────────────────────────────────────────────
//  install: Pilot Offline Contract対象(REQUIRED)はatomicに全件成功させる
//  (1件でも失敗したらinstall全体を失敗させ、ブラウザに新SWを破棄させる。
//  失敗したinstallは次回のnavigator.serviceWorker.register()呼び出しで
//  自動的に再試行されるため、追加のretryロジックは不要)。これにより
//  「installは成功したのにPilotがoffline-readyでない」状態を防ぐ。
//  OPTIONAL(offline.html/site.webmanifest)は従来どおり個別catchで
//  best-effort(§45を維持、1件の失敗でinstall全体を失敗させない)。
// ────────────────────────────────────────────────────────────
// 事前キャッシュの取得は、ブラウザのHTTPキャッシュを経由しない(cache:'reload')。
// 経由すると、公開直後でも最大10分ほど古い内容が新しい名前のキャッシュへ入りうるため。
function freshRequest(url) {
  return new Request(url, { cache: 'reload' });
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      var required = Promise.all(
        REQUIRED_PRECACHE_URLS.map(function (url) {
          return cache.add(freshRequest(url)); // 意図的にcatchしない(Pilot Offline Contract)
        })
      );
      var optional = Promise.all(
        OPTIONAL_PRECACHE_URLS.map(function (url) {
          return cache.add(freshRequest(url)).catch(function () {
            // 1資産の取得失敗でinstall全体を失敗させない(§45)
          });
        })
      );
      return Promise.all([required, optional]);
    })
  );
  // 注意: ここで self.skipWaiting() を呼ばない(Controlled Update、§23/§24)。
  // 新しいSWはwaiting状態のまま留まり、利用者が更新操作をするまで
  // 既存ページを制御し続ける現在のSWを置き換えない。
});

// ────────────────────────────────────────────────────────────
//  activate: このSWが作成したdonomana-*cacheのうち、現行版と異なる
//  ものだけを削除する。他originや無関係cacheには触れない(§28/§30)。
//  clients.claim()もここでは呼ばない(既存の開いているページの制御は
//  次回navigationまで変えない、予期しない挙動変化を避ける)。
// ────────────────────────────────────────────────────────────
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(
        names
          .filter(function (name) {
            return name.indexOf(CACHE_PREFIX) === 0 && name !== SHELL_CACHE && name !== RUNTIME_CACHE;
          })
          .map(function (name) {
            return caches.delete(name);
          })
      );
    })
  );
});

// ────────────────────────────────────────────────────────────
//  fetch: GET・same-origin以外は一切介入しない(§41/§42)。
//  navigation(HTML)とsub-resourceで扱いを分ける。
// ────────────────────────────────────────────────────────────
self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return; // POST等はcacheしない(§41)

  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return; // cross-originはnative挙動へ任せる(§42)

  if (req.mode === 'navigate') {
    if (isNavigablePilotPath(url.pathname)) {
      networkFirstNavigate(event, req);
    }
    // Pilot navigable対象外のnavigationには一切介入しない(§9/§10 No-op原則)。
    return;
  }

  // sub-resource(JS/CSS/画像/フォント等): 要求元のページがPilotページの
  // 場合のみruntime cacheへ載せる。Pilot外のページから読み込まれた
  // アセットはcacheに触れずそのままfetchする(§9のPilot allowlist厳守)。
  event.respondWith(handleSubResource(event, req));
});

// HTML navigation: Network First。成功したらruntime cacheを更新。
// offline/network失敗時はruntime cache→Shell cache→offline.htmlの順で
// fallbackする(§13)。404/500等の非okレスポンスは正常教材としてcacheしない
// (§14)。
//
// T9-C''(cache lifetime micro-fix): navigation fetchは1回だけ実行し、その
// 結果を2つの独立したExtendableEvent拡張へ橋渡しする。
//   - event.respondWith(...): ページへのresponse配信(既存Network First
//     +offline fallbackの挙動を完全維持。cache書込みの完了を待たない)。
//   - event.waitUntil(...): runtime cacheへの書込み。ここへ登録することで、
//     Service Worker仕様上「このFetchEventにはまだ保留中の作業がある」と
//     正式に扱われ、response配信後もbrowserがcache書込み完了前にworkerを
//     終了させない(以前の版は無保護のfire-and-forgetだったため、write未完了
//     のままworkerが終了され得た)。
// response bodyは一度しか読めないため、fetch結果が届いた直後に一度だけ
// res.clone()し、以降は元responseをrespondWith側、cloneをcache書込み側へ
// それぞれ渡す(二重fetch・二重読み込みを避ける)。
function networkFirstNavigate(event, req) {
  var networkFetch = fetch(req).then(function (res) {
    var cacheable = !!(res && res.ok);
    return { res: res, resForCache: cacheable ? res.clone() : null, cacheable: cacheable };
  });

  event.respondWith(
    networkFetch
      .then(function (result) {
        return result.res;
      })
      .catch(function () {
        return offlineFallbackForNavigate(req);
      })
  );

  event.waitUntil(
    networkFetch
      .then(function (result) {
        if (!result.cacheable) return; // non-okは従来どおりcacheしない(§14)
        return caches.open(RUNTIME_CACHE).then(function (cache) {
          return cache.put(req, result.resForCache);
        });
      })
      .catch(function () {
        // ネットワーク失敗時はcacheする対象がないため何もしない(既存fallback
        // はrespondWith側で別途処理済み)。cache書込み自体の失敗(quota超過等)
        // もここで吸収し、navigation responseには一切影響させない(§6)。
      })
  );
}

function offlineFallbackForNavigate(req) {
  return caches
    .match(req, { cacheName: RUNTIME_CACHE })
    .then(function (cached) {
      if (cached) return cached;
      return caches.match(req, { cacheName: SHELL_CACHE });
    })
    .then(function (cached) {
      if (cached) return cached;
      return caches.match('/offline.html', { cacheName: SHELL_CACHE });
    })
    .then(function (offlinePage) {
      return offlinePage || new Response('Offline', { status: 503, statusText: 'Offline' });
    });
}

// sub-resource: 要求元client(ページ)のURLがPilot allowlistに含まれる
// 場合のみNetwork First的にruntime cacheへ保存する。それ以外は素通し
// (fetchの結果をそのまま返すのみ、cacheへは一切書き込まない)。
function handleSubResource(event, req) {
  return resolveClientUrl(event)
    .then(function (clientUrl) {
      var fromPilotPage = false;
      if (clientUrl) {
        try {
          var clientPath = new URL(clientUrl).pathname;
          // オフライン束B: 詳細ページ(icon・紹介画像を読む)も「対象ページ」として扱い、そこから読まれた
          // 同一サイトの部品は、オンラインで開いたときに訪問時キャッシュへ保存する(事前キャッシュの必須には入れない)。
          fromPilotPage = isPilotPath(clientPath) || isNavigablePilotPath(clientPath);
        } catch (e) {
          fromPilotPage = false;
        }
      }
      if (!fromPilotPage) {
        return fetch(req); // 非Pilotページ由来: 素通し、cache操作なし(§10)
      }
      return fetch(req)
        .then(function (res) {
          if (res && res.ok) {
            var resClone = res.clone();
            caches.open(RUNTIME_CACHE).then(function (cache) {
              cache.put(req, resClone);
            });
          }
          return res;
        })
        .catch(function () {
          return caches.match(req, { cacheName: RUNTIME_CACHE }).then(function (cached) {
            if (cached) return cached;
            // T9-C4: pwa-register.js/record-dashboard-*.jsはPilot Offline
            // Contract対象としてSHELL_CACHEへprecacheされている。一度も
            // オンラインで読み込まれずRUNTIME_CACHEに無い場合でも(未訪問
            // offline初回起動)、ここでSHELL_CACHEを確認してから諦める。
            return caches.match(req, { cacheName: SHELL_CACHE }).then(function (shellCached) {
              if (shellCached) return shellCached;
              return fetch(req); // どちらにも無ければ通常どおり失敗させる(偽装レスポンスを作らない)
            });
          });
        });
    });
}

function resolveClientUrl(event) {
  if (!event.clientId) return Promise.resolve(null);
  return self.clients
    .get(event.clientId)
    .then(function (client) {
      return client ? client.url : null;
    })
    .catch(function () {
      return null;
    });
}

// ────────────────────────────────────────────────────────────
//  message: 利用者が明示的に更新を選んだ場合のみskipWaiting()を実行する
//  (Controlled Update、§23-26)。自動では絶対に呼ばない。
//
//  T9-C5(First-Launch Offline Readiness Contract): CHECK_OFFLINE_READY は
//  ページ側(pwa-register.js)がnavigator.serviceWorker.readyの解決後に
//  念のため送る、REQUIRED_PRECACHE_URLS完全性の内部的な再確認クエリ。
//  atomic install contract(T9-C4)により本来readyの時点で必ず全件揃って
//  いるはずだが、readiness UIというユーザー可視の機能である以上、SW側の
//  実データ(SHELL_CACHE)を直接確認してから「準備完了」を表示する
//  (推測や別経路の状態に依存しない、Source of Truthを一つに保つ)。
// ────────────────────────────────────────────────────────────
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data && event.data.type === 'CHECK_OFFLINE_READY') {
    var respond = function (result) {
      if (event.ports && event.ports[0]) event.ports[0].postMessage(result);
    };
    var check = caches
      .open(SHELL_CACHE)
      .then(function (cache) {
        return Promise.all(
          REQUIRED_PRECACHE_URLS.map(function (url) {
            return cache.match(url).then(function (m) { return !!m; });
          })
        );
      })
      .then(function (results) {
        respond({ offlineReady: results.every(function (r) { return r; }) });
      })
      .catch(function () {
        respond({ offlineReady: false });
      });
    if (event.waitUntil) event.waitUntil(check);
  }
});
