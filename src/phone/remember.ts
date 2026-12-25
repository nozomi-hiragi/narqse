/** 一度つないだ相手を覚えて、次からすぐつなぐ。覚えられなくても、毎回最初からつなげる。 */
const DATABASE = "narqse-phone";
const STORE = "certificate";
const LIFETIME_MS = 180 * 24 * 60 * 60_000;
const MARGIN_MS = 24 * 60 * 60_000;

const PHONES_KEY = "narqse:phones";
const MAX_PHONES = 4;

const result = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  return (await result(request)).transaction(STORE, mode).objectStore(STORE);
}

/** スマホの証明書。前に使ったものがあれば、それを使う（known が true）。 */
export async function phoneCertificate(
  create: (lifetime: number) => Promise<RTCCertificate>,
): Promise<{ certificate: RTCCertificate; known: boolean }> {
  try {
    const saved: RTCCertificate | undefined = await result((await store("readonly")).get(0));
    if (saved && saved.expires > Date.now() + MARGIN_MS) return { certificate: saved, known: true };
  } catch {
    // 覚えられないブラウザ
  }
  const certificate = await create(LIFETIME_MS);
  try {
    await result((await store("readwrite")).put(certificate, 0));
  } catch {
    // 同上
  }
  return { certificate, known: false };
}

export const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
export const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

/** PCが覚えているスマホの指紋（16進）。新しい順。 */
export function rememberedPhones(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PHONES_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string" && /^[0-9a-f]{64}$/.test(item)).slice(0, MAX_PHONES) : [];
  } catch {
    return [];
  }
}

export function rememberPhone(fingerprint: string): void {
  try {
    const others = rememberedPhones().filter((item) => item !== fingerprint);
    localStorage.setItem(PHONES_KEY, JSON.stringify([fingerprint, ...others].slice(0, MAX_PHONES)));
  } catch {
    // 覚えられなくても、今回は使える
  }
}

export function forgetPhones(): void {
  try {
    localStorage.removeItem(PHONES_KEY);
  } catch {
    // 覚えていないのと同じ
  }
}
