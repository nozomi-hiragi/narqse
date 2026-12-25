/** ビルドのときに、版の印を index.html に書いておく meta の名前。開発中はない。 */
export const BUILD_META = "narqse-build";

export interface PageBuild {
  id: string;
  /** Service Workerを使う版か。 */
  worker: boolean;
}

/** 開いているページ自身の版。開発中は null。 */
export function pageBuild(page: Document = document): PageBuild | null {
  const meta = page.querySelector<HTMLMetaElement>(`meta[name="${BUILD_META}"]`);
  return meta?.content ? { id: meta.content, worker: meta.dataset.worker === "on" } : null;
}

/** 今開き直したら出てくるページの版。確かめられなければ null。 */
export async function nextBuildId(): Promise<string | null> {
  try {
    const response = await fetch(new URL("./", document.baseURI), { cache: "no-store" });
    if (!response.ok) return null;
    return pageBuild(new DOMParser().parseFromString(await response.text(), "text/html"))?.id ?? null;
  } catch {
    return null;
  }
}
