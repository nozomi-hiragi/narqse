import { afterEach, describe, expect, it, vi } from "vitest";
import { DRUM_SOUNDS, isBlackKey, KEY_PITCHES } from "../core/song";
import { createGuest, type GuestState } from "./guest";
import { createHost, QR_LIFETIME_MS, type PhoneInput } from "./host";
import { RetryError, type GuestLink, type HostLink } from "./link";
import { isBlackNote, keyRange, whiteCount } from "../touch/layout";
import { createOutput, type Speaker } from "./output";
import { DRUM_COUNT, MAX_AGE_MS, MAX_HELD, MAX_MESSAGE_LENGTH, MAX_RECENT, NOTE_COUNT, parseMessage, type Message } from "./protocol";
import { backdateMs, createReceiver, MAX_BACKDATE_MS, TAP_MS } from "./receiver";
import { toHex } from "./remember";
import { createSender } from "./sender";
import {
  addAddresses, buildSdp, createSeed, decodeOffer, describeCandidates, encodeOffer, parseAddresses, readSdp, type Offer,
} from "./sdp";
import { canHost, createGuestLink, helloUfrag, parseProbeUfrag, probeUfrag, readFingerprint, replaceIce } from "./ufragLink";

const FINGERPRINT = Array.from({ length: 32 }, (_, i) => (i * 7).toString(16).padStart(2, "0").toUpperCase()).join(":");

/** ブラウザごとの書き方をまねた見本。 */
const sample = (candidates: string[], extra: string[] = []) =>
  [
    "v=0",
    "o=- 4611731400430051336 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0",
    ...extra,
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 0.0.0.0",
    ...candidates,
    "a=ice-ufrag:aB3+",
    "a=ice-pwd:abcdefghijklmnopqrstuv/+",
    `a=fingerprint:sha-256 ${FINGERPRINT}`,
    "a=setup:actpass",
    "a=mid:0",
    "a=sctp-port:5000",
    "",
  ].join("\r\n");

const SAMPLES = {
  chrome: sample(
    [
      "a=candidate:1 1 udp 2113937151 9b36f2f4-1d5a-4a3e-9c1b-0f6a2f6f7a10.local 54321 typ host generation 0 network-cost 999",
      "a=candidate:2 1 tcp 1518280447 192.168.1.5 9 typ host tcptype active",
    ],
    ["a=extmap-allow-mixed", "a=msid-semantic: WMS"],
  ),
  safari: sample([
    "a=candidate:1 1 udp 2113937151 192.168.1.5 60000 typ host generation 0",
    "a=candidate:2 1 udp 2113939711 2001:db8::1234 60001 typ host generation 0",
    "a=candidate:3 1 udp 2113932031 fe80::1 60002 typ host generation 0",
  ]),
  firefox: sample(
    [
      "a=candidate:0 1 UDP 2122252543 0f6a2f6f-1d5a-4a3e-9c1b-9b36f2f47a10.local 50000 typ host",
      "a=candidate:1 1 TCP 2105524479 0f6a2f6f-1d5a-4a3e-9c1b-9b36f2f47a10.local 9 typ host tcptype active",
      "a=candidate:2 1 UDP 1686052863 203.0.113.9 50001 typ srflx raddr 0.0.0.0 rport 0",
    ],
    ["a=sendrecv", "a=ice-options:trickle"],
  ),
};

const offerOf = (sdp: string): Offer => {
  const { ufrag, pwd, fingerprint, candidates } = readSdp(sdp);
  const part = { ufrag, pwd, candidates };
  return { seed: createSeed(), fingerprint, probe: part, main: part };
};

describe("QRコードに詰める形", () => {
  it.each(Object.entries(SAMPLES))("%s の形を縮めて戻せる", (_, sdp) => {
    const offer = offerOf(sdp);
    const code = encodeOffer(offer);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(350);
    const restored = decodeOffer(code);
    expect(restored.seed).toBe(offer.seed);
    expect(restored.fingerprint).toEqual(offer.fingerprint);
    expect(restored.probe.candidates).toHaveLength(offer.probe.candidates.length);
    // 組み立て直したSDPを読み直すと、同じ中身になる
    const info = { ...restored.main, fingerprint: restored.fingerprint };
    expect(readSdp(buildSdp(info, "actpass"))).toEqual(info);
  });

  it("UDPのhostだけを残し、fe80は使わない", () => {
    const ports = (sdp: string) => readSdp(sdp).candidates.map((c) => c.port);
    expect(ports(SAMPLES.chrome)).toEqual([54321]);
    expect(ports(SAMPLES.safari)).toEqual([60000, 60001]);
    expect(ports(SAMPLES.firefox)).toEqual([50000]);
  });

  it("壊れた文字列や、行を足そうとする値は断る", () => {
    const offer = offerOf(SAMPLES.safari);
    const code = encodeOffer(offer);
    for (const bad of ["", "あ", code.slice(0, -3), `${code}AA`, "A".repeat(2000)]) expect(() => decodeOffer(bad)).toThrow();
    for (const probe of [{ ...offer.probe, ufrag: "ab\r\na=x" }, { ...offer.probe, pwd: `${offer.probe.pwd}\n` }]) {
      expect(() => decodeOffer(encodeOffer({ ...offer, probe }))).toThrow();
    }
  });

  it("乱数は毎回違う128ビット", () => {
    const seeds = new Set(Array.from({ length: 100 }, createSeed));
    expect(seeds.size).toBe(100);
    expect([...seeds][0]).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("手で入れたPCの住所", () => {
  it("IPv4だけを2つまで受け付け、全角でも読める", () => {
    expect(parseAddresses("１００.64。0.10")).toEqual(["100.64.0.10"]);
    expect(parseAddresses(" 192.168.0.2, 100.64.0.10 ")).toEqual(["192.168.0.2", "100.64.0.10"]);
    expect(parseAddresses("")).toEqual([]);
    for (const bad of ["127.0.0.1", "0.0.0.0", "224.0.0.1", "1.2.3", "1.2.3.256", "pc.local", "10.0.0.1 10.0.0.2 10.0.0.3"]) {
      expect(parseAddresses(bad)).toBeNull();
    }
  });

  it("隠れた名前と同じポートで足し、QRコードを通っても残る", () => {
    const local = "da512861-f3cc-4441-b124-688ace9c80d4.local";
    const candidates = addAddresses([{ address: local, port: 5000 }, { address: "2001:db8::1", port: 6000 }], ["100.64.0.10"]);
    expect(candidates[0]).toEqual({ address: "100.64.0.10", port: 5000 });
    expect(candidates).toHaveLength(3);
    expect(describeCandidates(candidates)).toBe("名前 1、IPv4 1、IPv6 1");
    const part = { ufrag: "abcd", pwd: "a".repeat(24), candidates };
    const code = encodeOffer({ seed: "0".repeat(32), fingerprint: new Uint8Array(32), probe: part, main: part });
    expect(decodeOffer(code).main.candidates[0]).toEqual({ address: "100.64.0.10", port: 5000 });
  });
});

describe("指紋を ufrag で渡す", () => {
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => (i * 37) % 256);
  const ufrags = Array.from(bytes, (value, i) => probeUfrag(i, value));

  function prober(known: readonly string[]) {
    const applied = new Set<string>();
    let time = 0;
    return {
      apply: async (ufrag: string) => void applied.add(ufrag),
      read: async () => known.filter((ufrag) => applied.has(ufrag)),
      alive: () => true,
      onProgress: () => {},
      now: () => time,
      wait: async (ms: number) => void (time += ms * 50),
    };
  }

  it("組み立てて読み取れる。形の違うものは読まない", () => {
    expect(parseProbeUfrag(probeUfrag(31, 255))).toEqual({ position: 31, value: 255 });
    for (const bad of ["n2000", "m0000", "n00", "n00000", "abcd"]) expect(parseProbeUfrag(bad)).toBeNull();
  });

  it("ICEの名前と合言葉を入れ替えても、行の区切りは変わらない", () => {
    expect(replaceIce("a=ice-ufrag:x\r\na=ice-pwd:y\r\n", { ufrag: "n0000", pwd: "p" })).toBe("a=ice-ufrag:n0000\r\na=ice-pwd:p\r\n");
  });

  it("32バイトそろったら返す", async () => {
    expect(await readFingerprint(prober(ufrags))).toEqual(bytes);
  });

  it("覚えているスマホなら、32バイトを待たない。知らないスマホなら、最初から読む", async () => {
    const known = [toHex(Uint8Array.from(bytes).reverse()), toHex(bytes)];
    expect(await readFingerprint({ ...prober([helloUfrag(toHex(bytes))]), known })).toEqual(bytes);
    expect(await readFingerprint({ ...prober([helloUfrag("ab".repeat(32)), ...ufrags]), known })).toEqual(bytes);
  });

  it("欠けていれば時間切れ", async () => {
    await expect(readFingerprint(prober(ufrags.slice(1)))).rejects.toThrow("同じWi-Fi");
  });

  it("1つも読めないブラウザには、PCのブラウザを案内する", async () => {
    await expect(readFingerprint(prober([]))).rejects.toThrow("ChromeかEdge");
  });

  it("同じ位置に違う値があれば、QRコードを作り直す", async () => {
    await expect(readFingerprint(prober([...ufrags, probeUfrag(0, 99)]))).rejects.toThrow(RetryError);
  });
});

describe("伝文", () => {
  const play = { t: "play", seq: 1, held: [[1, 0, 0]], taps: [], drums: [[1, 3, 1000]], mute: false };
  it("正しい形だけを通す", () => {
    expect(parseMessage(JSON.stringify(play))).toEqual(play);
    for (const bad of [
      { ...play, extra: 1 },
      { ...play, seq: -1 },
      { ...play, held: [[1, NOTE_COUNT, 0]] },
      { ...play, held: [[1, 0]] },
      { ...play, held: [[1, 0, MAX_AGE_MS + 1]] },
      { ...play, taps: [[1, 0, 1.5]] },
      { ...play, mute: 1 },
      { ...play, held: Array.from({ length: 11 }, (_, i) => [i, 0, 0]) },
      { ...play, drums: [[1, DRUM_COUNT, 0]] },
      { t: "pong", at: 1, sound: "x".repeat(33), kit: "standard" },
      { t: "pong", at: 1 },
      { t: "rows", drums: [] },
      { t: "rows", drums: [0, 0] },
      { t: "rows", drums: [DRUM_COUNT] },
      { t: "rows", drums: [1.5] },
      { t: "rows", drums: [0], extra: 1 },
      { t: "call", name: "clear_song" },
      null,
    ]) {
      expect(parseMessage(JSON.stringify(bad))).toBeNull();
    }
    expect(parseMessage("{")).toBeNull();
    expect(parseMessage(new ArrayBuffer(8))).toBeNull();
    expect(parseMessage(JSON.stringify(play) + " ".repeat(2000))).toBeNull();
  });

  it("ドラムの行を通す", () => {
    const rows = { t: "rows", drums: [...DRUM_SOUNDS.keys()].reverse() };
    expect(parseMessage(JSON.stringify(rows))).toEqual(rows);
  });

  it("一番長い知らせも、長さの上限に収まる", () => {
    const hits = (count: number, value: number) => Array.from({ length: count }, () => [2 ** 31 - 1, value, MAX_AGE_MS]);
    const longest = JSON.stringify({
      t: "play", seq: 2 ** 31 - 1, mute: false,
      held: hits(MAX_HELD, NOTE_COUNT - 1), taps: hits(MAX_RECENT, NOTE_COUNT - 1), drums: hits(MAX_RECENT, DRUM_COUNT - 1),
    });
    expect(longest.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    expect(parseMessage(longest)).not.toBeNull();
  });

  it("番号は曲の側の数と合っている", () => {
    expect(NOTE_COUNT).toBe(KEY_PITCHES.length);
    expect(DRUM_COUNT).toBe(DRUM_SOUNDS.length);
    expect(KEY_PITCHES.map((_, i) => isBlackNote(i))).toEqual(KEY_PITCHES.map(isBlackKey));
  });

  it("スマホの鍵盤は白鍵7〜11個で、範囲の中に収まる", () => {
    expect([whiteCount(320), whiteCount(400), whiteCount(1000)]).toEqual([7, 7, 11]);
    expect(keyRange(-7, 7).notes[0]).toBe(0);
    expect(keyRange(99, 7).notes.at(-1)).toBe(36);
  });
});

function pair() {
  let time = 0;
  const log: string[] = [];
  const sent: Extract<Message, { t: "play" }>[] = [];
  const now = () => time;
  const sender = createSender((message) => sent.push(message as (typeof sent)[number]), now);
  const receiver = createReceiver({
    press: (id, note) => log.push(`+${id}:${note}`),
    release: (id) => log.push(`-${id}`),
    drum: (drum) => log.push(`d${drum}`),
    now,
  });
  return { log, sent, sender, receiver, wait: (ms: number) => (time += ms) };
}

describe("記録の位置の補正と、鳴らす場所", () => {
  it("経過と往復の半分を足し、上限で止める", () => {
    expect(backdateMs(20, 60)).toBe(50);
    expect(backdateMs(20, null)).toBe(20);
    expect(backdateMs(1000, 0)).toBe(MAX_BACKDATE_MS);
    expect(backdateMs(0, 5000)).toBe(MAX_BACKDATE_MS);
  });

  it("触れてからの経過と、鳴らさない指定が受け手に届く。鳴らし直しは戻さない", () => {
    let time = 0;
    const log: unknown[] = [];
    const sent: Extract<Message, { t: "play" }>[] = [];
    const sender = createSender((message) => sent.push(message as (typeof sent)[number]), () => time);
    const receiver = createReceiver({
      press: (_, __, how) => log.push(how), release: () => {}, drum: (_, how) => log.push(how), rtt: () => 40, now: () => time,
    });
    sender.setMute(true);
    sender.press("a", 5);
    time = 50;
    sender.tick();
    receiver.handle(sent[1]!);
    sender.drum(0);
    receiver.handle(sent[2]!);
    time = 400;
    receiver.tick();
    sender.tick();
    receiver.handle(sent[3]!);
    expect(log).toEqual([{ silent: true, ago: 70 }, { silent: true, ago: 20 }, { silent: true, ago: 0 }]);
  });

  function fakeOutput() {
    const log: string[] = [];
    const speaker: Speaker = {
      press: (finger, note) => log.push(`+${finger}:${note}`),
      release: (finger) => log.push(`-${finger}`),
      releaseAll: () => log.push("all"),
      drum: (drum) => log.push(`d${drum}`),
      setTimbre: (sound, kit) => log.push(`${sound}/${kit}`),
    };
    const context = { state: "suspended", resume: vi.fn(async () => {}), suspend: vi.fn(async () => {}) };
    const load = vi.fn(async () => speaker);
    const output = createOutput({ createContext: () => context as unknown as AudioContext, load, onChange: () => {} });
    return { log, output, load, context };
  }

  it("PCを選んでいる間は、スマホで鳴らさず、音の部品も読まない", () => {
    const { log, output, load } = fakeOutput();
    output.set("pc");
    output.press("a", 1);
    output.drum(0);
    expect([log, load.mock.calls.length, output.mutesPc()]).toEqual([[], 0, false]);
  });

  it.each([["phone", true], ["both", false]] as const)("%s はスマホで鳴らす", async (next, mutes) => {
    const { log, output, context } = fakeOutput();
    output.setTimbre("piano", "retro");
    output.set(next);
    expect(context.resume).toHaveBeenCalled();
    // 読み込みが終わるまでは、PCで鳴らす
    expect(output.mutesPc()).toBe(false);
    await vi.waitFor(() => expect(log).toEqual(["piano/retro"]));
    output.press("a", 1);
    output.drum(2);
    output.release("a");
    expect(log.slice(1)).toEqual(["+a:1", "d2", "-a"]);
    expect(output.mutesPc()).toBe(mutes);
    output.set("pc");
    expect(log.at(-1)).toBe("all");
    expect(context.suspend).toHaveBeenCalled();
  });
});

describe("連番と差分", () => {
  it("押して離すと press / release になり、重複と順序の入れ替わりは無視する", () => {
    const { log, sent, sender, receiver } = pair();
    sender.press("a", 5);
    sender.release("a");
    const [down, up] = sent;
    for (const message of [down, down, up, down]) receiver.handle(message!);
    expect(log).toEqual(["+1:5", "-1"]);
  });

  it("押した知らせが抜けても、短い叩きは1回だけ鳴る", () => {
    const { log, sent, sender, receiver, wait } = pair();
    sender.press("a", 5);
    sender.release("a");
    sender.tick();
    receiver.handle(sent[1]!);
    receiver.handle(sent[2]!);
    wait(TAP_MS);
    receiver.tick();
    expect(log).toEqual(["+1:5", "-1"]);
  });

  it("離した知らせが抜けても、次の知らせで離す。同じ音の打ち直しも分かる", () => {
    const { log, sent, sender, receiver } = pair();
    sender.press("a", 5);
    sender.release("a");
    sender.press("a", 5);
    receiver.handle(sent[0]!);
    receiver.handle(sent[2]!);
    expect(log).toEqual(["+1:5", "-1", "+2:5"]);
  });

  it("ドラムはくり返し送っても二重に鳴らない", () => {
    const { log, sent, sender, receiver, wait } = pair();
    sender.drum(1);
    for (let i = 0; i < 10; i++) {
      wait(50);
      sender.tick();
    }
    sent.forEach((message) => receiver.handle(message));
    expect(sent).toHaveLength(5);
    expect(log).toEqual(["d1"]);
  });

  it("届かなくなったら全部離し、また届けば押している音を鳴らし直す", () => {
    const { log, sent, sender, receiver, wait } = pair();
    sender.press("a", 5);
    receiver.handle(sent[0]!);
    wait(301);
    receiver.tick();
    sender.tick();
    receiver.handle(sent[1]!);
    receiver.releaseAll();
    expect(log).toEqual(["+1:5", "-1", "+1:5", "-1"]);
  });

  it("多すぎる叩きは捨てる", () => {
    const { log, receiver } = pair();
    for (let seq = 1; seq <= 100; seq++) receiver.handle({ t: "play", seq, mute: false, held: [], taps: [], drums: [[seq, 0, 0]] });
    expect(log).toHaveLength(20);
  });
});

/** 2台をつないだふりをする道。 */
function fakeLinks() {
  const make = () => {
    const events = { open: () => {}, close: () => {}, message: (_: unknown) => {} };
    let closed = false;
    return {
      events,
      channel: {
        onMessage: (listener: (data: unknown) => void) => void (events.message = listener),
        onOpen: (listener: () => void) => void (events.open = listener),
        onClose: (listener: () => void) => void (events.close = listener),
        close: () => {
          if (closed) return;
          closed = true;
          events.close();
        },
        diagnostics: () => "診断",
      },
    };
  };
  const pc = make();
  const phone = make();
  const host: HostLink = {
    ...pc.channel,
    send: (text) => phone.events.message(text),
    prepare: async () => "code",
    connect: () => new Promise(() => {}),
  };
  const guest: GuestLink = { ...phone.channel, send: (text) => pc.events.message(text), connect: async () => {} };
  return { pc, phone, host, guest };
}

describe("つながったあと", () => {
  afterEach(() => vi.useRealTimers());

  async function setUp() {
    vi.useFakeTimers();
    const links = fakeLinks();
    const log: string[] = [];
    const input: PhoneInput = {
      press: (_, note) => log.push(`+${note}`),
      release: () => log.push("-"),
      drum: (drum) => log.push(`d${drum}`),
      sounds: () => ({ sound: "piano", kit: "live" }),
      rows: () => [4, 0],
    };
    const createLink = vi.fn(() => links.host);
    const host = createHost({ createLink, input });
    let state: GuestState | undefined;
    const guest = createGuest(() => links.guest, (next) => (state = next));
    void host.start();
    await vi.advanceTimersByTimeAsync(0);
    await guest.join("code");
    return { ...links, createLink, host, guest, log, guestState: () => state! };
  }

  it("つながるまでの演奏は捨て、つながったら届き、切れたら離す", async () => {
    const { pc, phone, host, guest, log, guestState } = await setUp();
    pc.events.message(JSON.stringify({ t: "play", seq: 1, mute: false, held: [[1, 3, 0]], taps: [], drums: [] }));
    expect(log).toEqual([]);
    pc.events.open();
    phone.events.open();
    guest.sender.press("a", 7);
    guest.sender.drum(2);
    expect(log).toEqual(["+7", "d2"]);
    expect(guestState().rtt).not.toBeNull();
    expect([guestState().sound, guestState().kit]).toEqual(["piano", "live"]);
    expect(guestState().rows).toEqual([4, 0]);
    host.disconnect();
    expect(log).toEqual(["+7", "d2", "-"]);
    expect(host.getState().phase).toBe("closed");
  });

  it("QRコードは5分で作り直す", async () => {
    const { createLink } = await setUp();
    await vi.advanceTimersByTimeAsync(QR_LIFETIME_MS);
    expect(createLink).toHaveBeenCalledTimes(2);
  });
});

describe("PC側になれるブラウザ", () => {
  it.each([
    ["Chrome", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36", true],
    ["Edge", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 Edg/156.0.0.0", true],
    ["Firefox", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:151.0) Gecko/20100101 Firefox/151.0", false],
    ["Safari", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15", false],
    ["iPhoneのChrome", "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/156.0.0.0 Mobile/15E148 Safari/604.1", false],
  ])("%s", (_, userAgent, expected) => expect(canHost(userAgent)).toBe(expected));
});

describe("スマホから指紋を届ける", () => {
  afterEach(() => void vi.unstubAllGlobals());

  // WebKit（iPhone）は、32本を一度に開くと、古い方の確認が進まないまま時間切れになる
  it("probeは少しずつ開き、届いたら閉じて、32バイトを全部届ける", async () => {
    const open = new Set<object>();
    let most = 0;
    const delivered = new Set<number>();
    const info = { ufrag: "abcd", pwd: "p".repeat(22), fingerprint: new Uint8Array(32).fill(7), candidates: [] };
    class FakePeer {
      static generateCertificate = async () => ({});
      localDescription: { sdp: string } | null = null;
      iceConnectionState = "new";
      createDataChannel = () => ({ readyState: "connecting", addEventListener() {} });
      addEventListener() {}
      async setRemoteDescription() {}
      createAnswer = async () => ({ sdp: buildSdp(info, "active") });
      async setLocalDescription(description: { sdp: string }) {
        this.localDescription = description;
        const probe = parseProbeUfrag(/a=ice-ufrag:(\S+)/.exec(description.sdp)![1]!);
        if (!probe) return;
        open.add(this);
        most = Math.max(most, open.size);
        this.iceConnectionState = "connected";
        delivered.add(probe.position);
      }
      close() {
        open.delete(this);
      }
    }
    vi.stubGlobal("RTCPeerConnection", FakePeer);
    const part = { ufrag: "abcd", pwd: "p".repeat(22), candidates: [{ address: "192.168.0.2", port: 5000 }] };
    const code = encodeOffer({ seed: createSeed(), fingerprint: info.fingerprint, probe: part, main: part });
    const progress: number[] = [];
    const link = createGuestLink();
    await link.connect(code, (done) => progress.push(done));
    expect(delivered.size).toBe(32);
    expect(progress.at(-1)).toBe(1);
    expect(most).toBeLessThanOrEqual(8);
    expect(open.size).toBe(0);
    link.close();
  });
});
