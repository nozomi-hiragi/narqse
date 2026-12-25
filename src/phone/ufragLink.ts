/**
 * 外のサーバーも文字の入力も使わず、QRコードを読むだけでつなぐ方式。
 *
 * PCは offer を2つ（指紋を受け取る probe と、演奏の main）QRコードに入れる。スマホは決まった
 * ufrag / pwd で main につなぎにいき、同時に自分の証明書の指紋32バイトを、1バイトずつ別の
 * RTCPeerConnection の ufrag（n・位置・値）にして probe につなぎにいく。
 * PCは probe に pranswer を位置×256通り当て、getStats の remote-candidate に
 * usernameFragment が出たものから指紋を読み、その指紋で main の answer を組み立てる。
 *
 * 前につないだスマホは同じ証明書を使い、指紋の頭を ufrag（k・頭4バイト）にした接続も出す。PCが覚えている
 * 指紋と合えば、32バイトを待たずにつなぐ。
 *
 * ICEの合言葉はQRコードを見た端末しか知らず、指紋が正しいかは main のDTLSが確かめる。
 * 規格の本来の使い方ではない（usernameFragment が統計に出るのはChromium系で確認）。
 */
import { connectionState, describeAccess, localNetworkAccess, report } from "./diagnostics";
import { RetryError, type Channel, type GuestLink, type HostLink } from "./link";
import { fromHex, phoneCertificate, rememberPhone, rememberedPhones, toHex } from "./remember";
import {
  addAddresses, buildSdp, createSeed, decodeOffer, describeCandidates, encodeOffer, readSdp, type Description, type Ice,
} from "./sdp";

const GATHER_TIMEOUT_MS = 3000;
const BYTES = 32;
const READ_TIMEOUT_MS = 50_000;
const DELIVER_TIMEOUT_MS = 45_000;
/**
 * スマホが同時に開いておく probe の数。32本を一度に開くと、WebKit（iPhone）では
 * 古い方の確認が進まないまま時間切れになることがある。
 */
export const MAX_OPEN_PROBES = 8;
/** 届かない probe は、この時間で閉じて開き直す。遅いだけのこともあるので、やり直すたびに長く待つ。 */
const PROBE_RETRY_MS = 4000;

export const UNSUPPORTED_PC = "このブラウザではつなげません。PCは、ChromeかEdgeで開いてください。";
/** PC側になれるブラウザか。usernameFragment を統計に出すのは、Chromium系だけ。 */
export const canHost = (userAgent: string) => /\bChrom(e|ium)\//.test(userAgent);
const UNSUPPORTED_PHONE = "このスマホのブラウザではつなげません。ブラウザを最新にするか、Chromeで開いてください。";
const UNREACHABLE =
  "相手に届きませんでした。スマホとPCが同じWi-Fiにつながっているか確かめてください。それでもだめなら、PCの画面の「つながらないとき」にPCの住所を入れてください。";

const BLOCKED =
  "スマホのブラウザが、同じネットワークの機器への接続を止めています。ブラウザのサイトの設定で「ローカルネットワーク」を許可してから、もう一度QRコードを読んでください。";

const byteHex = (value: number) => value.toString(16).padStart(2, "0");
export const probeUfrag = (position: number, value: number) => `n${byteHex(position)}${byteHex(value)}`;

/** 前にもつないだスマホだと知らせる名前。 */
export const helloUfrag = (fingerprint: string) => `k${fingerprint.slice(0, 8)}`;

export function parseProbeUfrag(ufrag: string): { position: number; value: number } | null {
  const match = /^n([0-9a-f]{2})([0-9a-f]{2})$/.exec(ufrag);
  if (!match) return null;
  const position = Number.parseInt(match[1]!, 16);
  return position < BYTES ? { position, value: Number.parseInt(match[2]!, 16) } : null;
}

const mainIce = (seed: string): Ice => ({ ufrag: `m${seed.slice(0, 8)}`, pwd: seed });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface Prober {
  /** その ufrag の相手を想定してみる。 */
  apply(ufrag: string): Promise<void>;
  /** 今、名前が分かっている相手の ufrag。 */
  read(): Promise<string[]>;
  alive(): boolean;
  onProgress(done: number): void;
  /** 覚えているスマホの指紋（16進）。 */
  known?: readonly string[];
  now?(): number;
  wait?(ms: number): Promise<void>;
}

/** 届いている相手の名前を総当たりで当て、指紋の32バイトを読む。 */
export async function readFingerprint({ apply, read, alive, onProgress, known = [], now = Date.now, wait = sleep }: Prober): Promise<Uint8Array> {
  const found = new Map<number, number>();
  const deadline = now() + READ_TIMEOUT_MS;
  let emptySweeps = 0;
  while (found.size < BYTES) {
    for (let position = 0; position < BYTES; position++) {
      if (found.has(position)) continue;
      for (let value = 0; value < 256; value++) {
        await apply(probeUfrag(position, value));
        // 画面が固まらないように、区切って進める
        if (value % 64 === 63) await wait(0);
      }
      for (const fingerprint of known) await apply(helloUfrag(fingerprint));
      if (!alive()) throw new Error("中止しました");
      const names = await read();
      const old = known.find((fingerprint) => names.includes(helloUfrag(fingerprint)));
      if (old !== undefined) return fromHex(old);
      for (const ufrag of names) {
        const byte = parseProbeUfrag(ufrag);
        if (!byte) continue;
        if (found.has(byte.position) && found.get(byte.position) !== byte.value) {
          throw new RetryError("2台が同時に読んだようです。新しいQRコードにしました。1台で読んでください。");
        }
        found.set(byte.position, byte.value);
      }
      onProgress(found.size / BYTES);
    }
    if (found.size === 0 && ++emptySweeps >= 4) throw new Error(UNSUPPORTED_PC);
    if (found.size < BYTES) {
      if (now() > deadline) throw new Error(UNREACHABLE);
      await wait(200);
    }
  }
  return Uint8Array.from({ length: BYTES }, (_, i) => found.get(i)!);
}

/** STUNもTURNも使わない。演奏は順序なし、再送なし。 */
function createRtc(certificate?: RTCCertificate) {
  const pc = new RTCPeerConnection({ iceServers: [], ...(certificate && { certificates: [certificate] }) });
  const data = pc.createDataChannel("narqse-play", { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
  return { pc, data };
}
type Rtc = ReturnType<typeof createRtc>;

const createCertificate = (expires?: number) =>
  RTCPeerConnection.generateCertificate({ name: "ECDSA", namedCurve: "P-256", ...(expires && { expires }) } as EcKeyGenParams);

/** 演奏の道1本を、後から作る接続に結び付ける。 */
function createChannel(closeAll: () => void) {
  let data: RTCDataChannel | undefined;
  let closed = false;
  const listeners = { message: (_: unknown) => {}, open: () => {}, close: () => {} };
  const close = () => {
    if (closed) return;
    closed = true;
    // 診断を取れるように、知らせてから閉じる
    listeners.close();
    closeAll();
  };
  const channel = {
    send(text: string) {
      // 詰まっているときは捨てる。次の状態がすぐ届く
      if (data?.readyState === "open" && data.bufferedAmount < 16_384) data.send(text);
    },
    onMessage: (listener: (data: unknown) => void) => void (listeners.message = listener),
    onOpen: (listener: () => void) => void (listeners.open = listener),
    onClose: (listener: () => void) => void (listeners.close = listener),
    close,
  } satisfies Omit<Channel, "diagnostics">;
  /** retry があれば、開く前に失敗したときは閉じずに呼ぶ。作り直した接続を渡せば、そちらに移る。 */
  function attach(rtc: Rtc, retry?: () => void): void {
    const own = (data = rtc.data);
    let opened = false;
    const lost = () => {
      if (data !== own) return;
      if (retry && !opened && !closed) retry();
      else close();
    };
    own.addEventListener("open", () => {
      opened = true;
      if (!closed && data === own) listeners.open();
    });
    own.addEventListener("message", (event) => !closed && data === own && listeners.message(event.data));
    own.addEventListener("close", lost);
    rtc.pc.addEventListener("connectionstatechange", () => {
      if (rtc.pc.connectionState === "failed" || rtc.pc.connectionState === "closed") lost();
    });
  }
  return { channel, attach, isClosed: () => closed };
}

async function gather({ pc }: Rtc): Promise<Description> {
  await pc.setLocalDescription();
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(done, GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", check);
    check();
  });
  const info = readSdp(pc.localDescription?.sdp ?? "");
  if (info.candidates.length === 0) throw new Error("ネットワークが見つかりません。Wi-Fiにつながっているか確かめてください");
  return info;
}

/** addresses は、手で入れたPCの住所。 */
export function createHostLink(addresses: readonly string[] = []): HostLink {
  const rtcs: Rtc[] = [];
  const { channel, attach, isClosed } = createChannel(() => rtcs.forEach(({ pc }) => pc.close()));
  let probe: Rtc | undefined;
  let main: Rtc | undefined;
  let seed = "";
  let stage = "QRコードを作る";
  let arrived = 0;
  let read = 0;
  let found = "なし";

  return {
    ...channel,
    async prepare() {
      const certificate = await createCertificate();
      if (isClosed()) throw new Error("中止しました");
      rtcs.push((probe = createRtc(certificate)), (main = createRtc(certificate)));
      attach(main);
      main.data.addEventListener("open", () => (stage = "つながった"));
      seed = createSeed();
      const [a, m] = (await Promise.all([gather(probe), gather(main)])).map((info) => ({
        ...info,
        candidates: addAddresses(info.candidates, addresses),
      })) as [Description, Description];
      found = describeCandidates(m.candidates);
      stage = "スマホが読むのを待つ";
      return encodeOffer({ seed, fingerprint: a.fingerprint, probe: a, main: m });
    },
    async connect(onProgress) {
      const rtc = probe!;
      const remotes = async () => {
        const stats: { type: string; usernameFragment?: string }[] = [];
        (await rtc.pc.getStats()).forEach((item) => stats.push(item));
        const found = stats.filter((item) => item.type === "remote-candidate");
        arrived = Math.max(arrived, found.length);
        return found;
      };
      // スマホが読むまで待つ
      while ((await remotes()).length === 0) {
        if (isClosed()) throw new Error("中止しました");
        await sleep(100);
      }
      stage = "スマホの情報を読み取る";
      onProgress(0);
      const zero = new Uint8Array(BYTES);
      const fingerprint = await readFingerprint({
        async apply(ufrag) {
          try {
            const sdp = buildSdp({ ufrag, pwd: seed, fingerprint: zero, candidates: [] }, "active");
            await rtc.pc.setRemoteDescription({ type: "pranswer", sdp });
          } catch {
            throw new Error(isClosed() ? "中止しました" : UNSUPPORTED_PC);
          }
        },
        read: async () => (await remotes()).flatMap((item) => item.usernameFragment ?? []),
        alive: () => !isClosed(),
        known: rememberedPhones(),
        onProgress(done) {
          read = Math.round(done * BYTES);
          onProgress(done);
        },
      });
      rtc.pc.close();
      stage = "演奏の道をつなぐ";
      // 指紋が正しいと確かめられた（つながった）ら覚える
      main!.data.addEventListener("open", () => rememberPhone(toHex(fingerprint)));
      const sdp = buildSdp({ ...mainIce(seed), fingerprint, candidates: [] }, "active");
      await main!.pc.setRemoteDescription({ type: "answer", sdp });
    },
    diagnostics: () =>
      report("PC", [
        `段階: ${stage}`,
        `QRに入れた住所: ${found}`,
        `作った接続: ${rtcs.length}、届いた相手: ${arrived}、読めた: ${read}/${BYTES}`,
        `演奏の道: ${connectionState(main?.pc)}`,
      ]),
  };
}

/** 行末の \r は残して、値だけを入れ替える。 */
export const replaceIce = (sdp: string, { ufrag, pwd }: Ice) =>
  sdp.replace(/a=ice-ufrag:[^\r\n]*/, `a=ice-ufrag:${ufrag}`).replace(/a=ice-pwd:[^\r\n]*/, `a=ice-pwd:${pwd}`);

async function answer(rtc: Rtc, offer: Description, { ufrag, pwd }: Ice): Promise<void> {
  await rtc.pc.setRemoteDescription({ type: "offer", sdp: buildSdp(offer, "actpass") });
  const { sdp = "" } = await rtc.pc.createAnswer();
  await rtc.pc.setLocalDescription({ type: "answer", sdp: replaceIce(sdp, { ufrag, pwd }) });
}

const delivered = ({ pc }: Rtc) => pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed";

export function createGuestLink(): GuestLink {
  const probes = new Map<number, Rtc & { since: number }>();
  let main: Rtc | undefined;
  let stage = "始める前";
  let made = 0;
  let reopened = 0;
  let again = false;
  let sent = 0;
  let found = "なし";
  let failure = "";
  let access: PermissionState | null = null;
  const probeStates = () => {
    const counts = new Map<string, number>();
    probes.forEach(({ pc }) => counts.set(pc.iceConnectionState, (counts.get(pc.iceConnectionState) ?? 0) + 1));
    return [...counts].map(([state, count]) => `${state}×${count}`).join("、") || "なし";
  };
  const closeProbes = () => {
    probes.forEach(({ pc }) => pc.close());
    probes.clear();
  };
  const { channel, attach, isClosed } = createChannel(() => {
    closeProbes();
    main?.pc.close();
  });

  /** 指紋を1バイトずつ届ける。少しずつ開き、届いたものを閉じて次を出す。 */
  async function deliver(offer: Description, pwd: string, bytes: Uint8Array, known: boolean, onProgress: (done: number) => void): Promise<void> {
    const done = new Set<number>();
    const ufrags = Array.from(bytes, (value, position) => probeUfrag(position, value));
    const waiting = [...ufrags.keys()];
    // 前にもつないだスマホなら、それを最初に知らせる
    if (known) waiting.unshift(ufrags.push(helloUfrag(toHex(bytes))) - 1);
    const tries = new Array<number>(ufrags.length).fill(1);
    const deadline = Date.now() + DELIVER_TIMEOUT_MS;
    while (done.size < ufrags.length && !isClosed() && main?.data.readyState !== "open") {
      // ブラウザの上限がもっと小さければ、作れた分だけで進める
      while (waiting.length > 0 && probes.size < MAX_OPEN_PROBES) {
        const position = waiting[0]!;
        let rtc: Rtc | undefined;
        try {
          rtc = createRtc();
          await answer(rtc, offer, { ufrag: ufrags[position]!, pwd });
        } catch (cause) {
          rtc?.pc.close();
          if (made === 0) throw cause;
          break;
        }
        waiting.shift();
        probes.set(position, { ...rtc, since: Date.now() });
        made++;
      }
      await sleep(50);
      for (const [position, rtc] of probes) {
        if (delivered(rtc)) done.add(position);
        else if (Date.now() - rtc.since > PROBE_RETRY_MS * tries[position]!) {
          tries[position]!++;
          waiting.push(position);
          reopened++;
        } else continue;
        rtc.pc.close();
        probes.delete(position);
      }
      sent = done.size;
      onProgress(done.size / ufrags.length);
      if (Date.now() > deadline) {
        access = await localNetworkAccess();
        throw new Error(access === "denied" && done.size === 0 ? BLOCKED : UNREACHABLE);
      }
    }
  }

  return {
    ...channel,
    async connect(code, onProgress) {
      stage = "QRコードを読む";
      const offer = decodeOffer(code);
      found = describeCandidates(offer.main.candidates);
      access = await localNetworkAccess();
      try {
        stage = "証明書を作る";
        const { certificate, known } = await phoneCertificate(createCertificate);
        if (isClosed()) return;
        again = known;
        stage = "演奏の道を作る";
        const { fingerprint } = offer;
        // 指紋を届け終わるまでPCは返事をしないので、先に時間切れになったら作り直す
        const openMain = async () => {
          const rtc = (main = createRtc(certificate));
          attach(rtc, () => {
            rtc.pc.close();
            reopened++;
            openMain().catch(channel.close);
          });
          rtc.data.addEventListener("open", () => {
            stage = "つながった";
            closeProbes();
          });
          await answer(rtc, { ...offer.main, fingerprint }, mainIce(offer.seed));
          return readSdp(rtc.pc.localDescription?.sdp ?? "").fingerprint;
        };
        const own = await openMain();
        stage = "PCへ知らせる";
        await deliver({ ...offer.probe, fingerprint }, offer.seed, own, known, onProgress);
        stage = main?.data.readyState === "open" ? "つながった" : "PCの返事を待つ";
      } catch (cause) {
        if (cause instanceof Error && (cause.message === UNREACHABLE || cause.message === BLOCKED)) throw cause;
        // 断られた理由の種類だけを残す（文には住所や鍵が入ることがある）
        failure = cause instanceof Error ? cause.name : "不明";
        throw new Error(UNSUPPORTED_PHONE);
      }
    },
    diagnostics: () =>
      report("スマホ", [
        `段階: ${stage}`,
        `QRの住所: ${found}`,
        `ローカルネットワークの許可: ${describeAccess(access)}`,
        ...(failure ? [`断られた: ${failure}`] : []),
        `作れた接続: ${made}、届いた: ${sent}/${BYTES + Number(again)}、開き直し: ${reopened}`,
        `知らせる道: ICE ${probeStates()}`,
        `演奏の道: ${connectionState(main?.pc)}`,
      ]),
  };
}
