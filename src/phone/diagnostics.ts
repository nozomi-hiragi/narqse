/** 診断の文。鍵、指紋、IP、IDは入れない。 */
function browserName(userAgent: string): string {
  const browser = /(CriOS|EdgA?|EdgiOS|SamsungBrowser|Firefox|FxiOS|Chrome|Version)\/[\d.]+/.exec(userAgent)?.[0];
  const system = /(iPhone OS|CPU OS|Android|Mac OS X|Windows NT) [\d_.]+/.exec(userAgent)?.[0];
  return [system, browser].filter(Boolean).join(" ") || "ブラウザ不明";
}

export const connectionState = (pc: RTCPeerConnection | undefined) =>
  pc ? `ICE ${pc.iceConnectionState}、DTLS ${pc.sctp?.transport.state ?? "なし"}` : "まだ作っていない";

export const report = (side: string, lines: readonly string[]) =>
  [`Narqse ${side}`, `ブラウザ: ${browserName(navigator.userAgent)}`, ...lines].join("\n");
