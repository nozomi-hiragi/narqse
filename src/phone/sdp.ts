/**
 * PCがQRコードで渡す情報を短く詰め、DataChannelだけのSDPを組み立てる。
 * 受け取った中身は、項目ごとに形を確かめてから使う（文字列をそのままSDPに混ぜない）。
 */

/** 形の版。詰め方を変えたら増やす。 */
const FORMAT = 1;
const MAX_CANDIDATES = 8;
/** ブラウザが作った住所のうち、使う数。残りは、手で入れた住所の分。 */
const MAX_FOUND = 4;
const MAX_CODE_LENGTH = 800;

export interface Candidate {
  /** IPv4、IPv6、mDNSの名前（xxxx.local）のどれか。 */
  address: string;
  port: number;
}

export interface Ice {
  ufrag: string;
  pwd: string;
}

export interface Description extends Ice {
  /** DTLSの指紋（SHA-256、32バイト）。 */
  fingerprint: Uint8Array;
  candidates: Candidate[];
}

/** QRコードに入れる中身。 */
export interface Offer {
  /** 毎回作る乱数（16バイトを16進数にしたもの）。スマホ側のICEの合言葉になる。 */
  seed: string;
  /** PCの証明書の指紋。下の2つで同じ。 */
  fingerprint: Uint8Array;
  /** スマホの指紋を受け取る道と、演奏の道。 */
  probe: Ice & { candidates: Candidate[] };
  main: Ice & { candidates: Candidate[] };
}

const ICE_CHARS = /^[A-Za-z0-9+/]+$/;
const UUID_LOCAL = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/;
const LOCAL_NAME = /^[A-Za-z0-9-]{1,59}\.local$/;

export const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
export const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

export const createSeed = () => hex(crypto.getRandomValues(new Uint8Array(16)));

function parseIpv4(text: string): number[] | null {
  const parts = text.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part))) return null;
  const bytes = parts.map(Number);
  return bytes.every((byte) => byte <= 255) ? bytes : null;
}

function parseIpv6(text: string): number[] | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groups = (part: string) => (part === "" ? [] : part.split(":"));
  const head = groups(halves[0]!);
  const tail = halves.length === 2 ? groups(halves[1]!) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (!all.every((group) => /^[0-9a-fA-F]{1,4}$/.test(group))) return null;
  return all.flatMap((group) => {
    const value = Number.parseInt(group, 16);
    return [value >> 8, value & 255];
  });
}

/** 手で入れたPCの住所（IPv4）。空白で区切って2つまで。使えない形があればnull。 */
export function parseAddresses(text: string): string[] | null {
  // 日本語入力のままでも打てるように、全角を半角にする
  const words = text.normalize("NFKC").replaceAll("。", ".").split(/[\s,、]+/).filter(Boolean);
  const usable = words.every((word) => {
    const bytes = parseIpv4(word);
    return bytes !== null && bytes[0] !== 0 && bytes[0] !== 127 && bytes[0]! < 224;
  });
  return usable && words.length <= 2 ? [...new Set(words)] : null;
}

/**
 * ブラウザは自分の住所を .local の名前に隠す。名前は同じWi-Fiの中でしか引けないので、
 * 手で入れた住所を、同じポートで足す（待ち受けは全部の口で行われている）。
 */
export function addAddresses(candidates: readonly Candidate[], addresses: readonly string[]): Candidate[] {
  const ports = [...new Set(candidates.filter((c) => !c.address.includes(":")).map((c) => c.port))];
  const added = addresses.flatMap((address) => ports.map((port) => ({ address, port })));
  const isNew = (c: Candidate) => !added.some((a) => a.address === c.address && a.port === c.port);
  return [...added, ...candidates.filter(isNew)].slice(0, MAX_CANDIDATES);
}

/** 診断に出す、住所の種類ごとの数。住所そのものは出さない。 */
export function describeCandidates(candidates: readonly Candidate[]): string {
  const count = (test: (address: string) => boolean) => candidates.filter((c) => test(c.address)).length;
  const local = count((a) => a.endsWith(".local"));
  const v6 = count((a) => a.includes(":"));
  return `名前 ${local}、IPv4 ${candidates.length - local - v6}、IPv6 ${v6}`;
}

/** 住所の種類と中身。扱わない形はnull。 */
function packAddress(address: string): number[] | null {
  const v4 = parseIpv4(address);
  if (v4) return [0, ...v4];
  // fe80（リンクローカル）はつなぐ口の指定が要るので使わない
  const v6 = /^fe[89ab]/i.test(address) ? null : parseIpv6(address);
  if (v6) return [1, ...v6];
  const uuid = UUID_LOCAL.exec(address.toLowerCase());
  if (uuid) return [2, ...unhex(uuid.slice(1).join(""))];
  if (!LOCAL_NAME.test(address)) return null;
  const name = address.slice(0, -".local".length);
  return [3, name.length, ...new TextEncoder().encode(name)];
}

/** ブラウザが作ったSDPから、要る項目を取り出す。 */
export function readSdp(sdp: string): Description {
  const lines = sdp.split(/\r?\n/);
  const value = (name: string) => lines.find((line) => line.startsWith(`a=${name}:`))?.slice(name.length + 3).trim();
  const ufrag = value("ice-ufrag");
  const pwd = value("ice-pwd");
  const [algorithm, digest] = value("fingerprint")?.split(" ") ?? [];
  const fingerprint = unhex((digest ?? "").replaceAll(":", "").toLowerCase());
  if (!ufrag || !pwd || algorithm?.toLowerCase() !== "sha-256" || fingerprint.length !== 32 || value("mid") !== "0") {
    throw new Error("このブラウザの接続情報は読み取れない形です");
  }
  const found: (Candidate & { type: number })[] = [];
  for (const line of lines) {
    // a=candidate:<識別> 1 udp <優先度> <住所> <ポート> typ host
    const parts = line.startsWith("a=candidate:") ? line.split(" ") : [];
    const [, component, transport, , address, port, typ, type] = parts;
    if (component !== "1" || transport?.toLowerCase() !== "udp" || typ !== "typ" || type !== "host") continue;
    const packed = address && packAddress(address);
    if (!packed || found.some((c) => c.address === address && c.port === Number(port))) continue;
    found.push({ address, port: Number(port), type: packed[0]! });
  }
  // IPv4、mDNS、IPv6の順に残す
  const rank = [0, 3, 1, 2];
  found.sort((a, b) => rank[a.type]! - rank[b.type]!);
  const candidates = found.slice(0, MAX_FOUND).map(({ address, port }) => ({ address, port }));
  return { ufrag, pwd, fingerprint, candidates };
}

/** candidates が空なら、相手から届く確認で住所を知る（終わりの印は付けない）。 */
export function buildSdp(info: Description, setup: "actpass" | "active"): string {
  const fingerprint = Array.from(info.fingerprint, (byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join(":");
  return [
    "v=0",
    "o=- 1 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 0.0.0.0",
    "a=mid:0",
    `a=ice-ufrag:${info.ufrag}`,
    `a=ice-pwd:${info.pwd}`,
    `a=fingerprint:sha-256 ${fingerprint}`,
    `a=setup:${setup}`,
    "a=sctp-port:5000",
    "a=max-message-size:262144",
    ...info.candidates.map(
      ({ address, port }, i) => `a=candidate:${i + 1} 1 udp ${2130706431 - i * 256} ${address} ${port} typ host`,
    ),
    "",
  ].join("\r\n");
}

/** URLに使える文字だけの、短い形にする。住所は1回だけ書いて、番号で指す。 */
export function encodeOffer({ seed, fingerprint, probe, main }: Offer): string {
  const addresses = [...new Set([probe, main].flatMap((part) => part.candidates.map((c) => c.address)))];
  const bytes = [FORMAT, ...unhex(seed), ...fingerprint, addresses.length];
  for (const address of addresses) bytes.push(...packAddress(address)!);
  for (const part of [probe, main]) {
    for (const text of [part.ufrag, part.pwd]) bytes.push(text.length, ...new TextEncoder().encode(text));
    bytes.push(part.candidates.length);
    for (const { address, port } of part.candidates) bytes.push(addresses.indexOf(address), port >> 8, port & 255);
  }
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

const BROKEN = "このQRコードは読み取れません。PCで新しいQRコードを出してください";

export function decodeOffer(code: string): Offer {
  if (code.length > MAX_CODE_LENGTH || !/^[A-Za-z0-9_-]+$/.test(code)) throw new Error(BROKEN);
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(code.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  } catch {
    throw new Error(BROKEN);
  }
  let at = 0;
  const take = (length: number) => {
    if (at + length > bytes.length) throw new Error(BROKEN);
    return bytes.subarray(at, (at += length));
  };
  const byte = () => take(1)[0]!;
  const upTo = (max: number) => {
    const value = byte();
    if (value > max) throw new Error(BROKEN);
    return value;
  };
  const text = (min: number, max: number, pattern: RegExp) => {
    const length = byte();
    const value = String.fromCharCode(...take(length));
    if (length < min || length > max || !pattern.test(value)) throw new Error(BROKEN);
    return value;
  };
  const address = () => {
    const type = upTo(3);
    if (type === 0) return take(4).join(".");
    if (type === 1) return hex(take(16)).match(/..../g)!.join(":");
    if (type === 2) return `${hex(take(16)).replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-")}.local`;
    return `${text(1, 59, /^[A-Za-z0-9-]+$/)}.local`;
  };

  if (byte() !== FORMAT) throw new Error("PCとスマホの版が違います。両方の画面を読み込み直してください");
  const seed = hex(take(16));
  const fingerprint = take(32).slice();
  const addresses = Array.from({ length: upTo(MAX_CANDIDATES * 2) }, address);
  const part = () => {
    const ufrag = text(4, 64, ICE_CHARS);
    const pwd = text(22, 128, ICE_CHARS);
    const candidates = Array.from({ length: upTo(MAX_CANDIDATES) }, (): Candidate => {
      const found = addresses[byte()];
      const [high, low] = take(2);
      const port = (high! << 8) | low!;
      if (found === undefined || port === 0) throw new Error(BROKEN);
      return { address: found, port };
    });
    return { ufrag, pwd, candidates };
  };
  const offer = { seed, fingerprint, probe: part(), main: part() };
  if (at !== bytes.length) throw new Error(BROKEN);
  return offer;
}
