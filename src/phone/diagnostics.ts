/** 診断の文。鍵、指紋、IP、IDは入れない。 */
function browserName(userAgent: string): string {
  const browser = /(CriOS|EdgA?|EdgiOS|SamsungBrowser|Firefox|FxiOS|Chrome|Version)\/[\d.]+/.exec(userAgent)?.[0];
  const system = /(iPhone OS|CPU OS|Android|Mac OS X|Windows NT) [\d_.]+/.exec(userAgent)?.[0];
  return [system, browser].filter(Boolean).join(" ") || "ブラウザ不明";
}

export const connectionState = (pc: RTCPeerConnection | undefined) =>
  pc ? `ICE ${pc.iceConnectionState}、DTLS ${pc.sctp?.transport.state ?? "なし"}` : "まだ作っていない";

/** 新しいChromeの「ローカルネットワークへのアクセス」の許可。ない、または分からないブラウザでは null。 */
export async function localNetworkAccess(): Promise<PermissionState | null> {
  for (const name of ["local-network", "local-network-access"]) {
    try {
      return (await navigator.permissions.query({ name: name as PermissionName })).state;
    } catch {
      // この名前を知らないブラウザ
    }
  }
  return null;
}

const ACCESS = { granted: "許可", denied: "拒否", prompt: "まだ" };
export const describeAccess = (state: PermissionState | null) => (state === null ? "仕組みなし" : ACCESS[state]);

export const report = (side: string, lines: readonly string[]) =>
  [`Narqse ${side}`, `ブラウザ: ${browserName(navigator.userAgent)}`, ...lines].join("\n");
