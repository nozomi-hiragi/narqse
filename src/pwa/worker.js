// 公開版の Service Worker。scripts/pwa.ts が、先頭に BUILD（版の印）と FILES（[場所, ハッシュ]の一覧）を足して sw.js にする。
//
// - 一覧にあるファイルは、版ごとにまとめて取り込み、そこから返す。1つでも中身が違えば取り込まず、今の版を使い続ける。
// - 一覧にないもの（phone.html、AI向けの文書など）には手を出さず、いつもネットワークから取らせる。
// - 新しい版は、画面から頼まれるか、開いているタブがなくなるまで待つ。
const SCOPE = new URL(self.registration.scope);
const PREFIX = "narqse-";
const CACHE = PREFIX + BUILD;
/** 更新していない別のタブが、あとから読む部品のために、前の版をいくつか残す。 */
const OLD_VERSIONS = 2;

const urlOf = (path) => new URL(path, SCOPE).href;
const paths = new Set(FILES.map(([path]) => path));

async function store() {
  const files = await Promise.all(
    FILES.map(async ([path, integrity]) => {
      // 途中のキャッシュに残った古いものを避けるため、版の印を付けて取る。公開の途中で新旧が混ざると、ハッシュが合わずに失敗する
      const response = await fetch(`${urlOf(path)}?build=${BUILD}`, { cache: "no-store", integrity });
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      // 印の付いた住所を残さないように、中身だけを移す
      const headers = { "Content-Type": response.headers.get("Content-Type") ?? "" };
      return [path, new Response(await response.blob(), { headers })];
    }),
  );
  const cache = await caches.open(CACHE);
  await Promise.all(files.map(([path, response]) => cache.put(urlOf(path), response)));
}

async function cleanUp() {
  const others = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
  await Promise.all(others.slice(0, -OLD_VERSIONS).map((name) => caches.delete(name)));
}

async function answer(path, request) {
  const url = urlOf(path);
  const cached = (await (await caches.open(CACHE)).match(url)) ?? (await caches.match(url));
  return cached ?? fetch(request);
}

self.addEventListener("install", (event) => event.waitUntil(store()));

self.addEventListener("activate", (event) => event.waitUntil(cleanUp().then(() => self.clients.claim())));

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  const path = url.pathname.slice(SCOPE.pathname.length) || "index.html";
  // assets/ は名前に中身のハッシュが入るので、前の版のものを返しても混ざらない
  if (paths.has(path) || path.startsWith("assets/")) event.respondWith(answer(path, request));
});
