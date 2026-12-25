export const REPOSITORY = "https://github.com/nozomi-hiragi/narqse";

export interface BuildInfo {
  version: string;
  /** gitのない場所でビルドしたときは null。 */
  commit: string | null;
  date: string | null;
}

export interface Library {
  name: string;
  version: string;
  license: string;
  text: string;
}

/** ビルド時に作る licenses.json の中身。 */
export interface Licenses {
  /** Narqse自体のライセンス。リポジトリに LICENSE を置くと入る。 */
  app: string | null;
  libraries: readonly Library[];
}

declare const __BUILD_INFO__: BuildInfo;

/** 開いているページそのものの版。あとから新しい版が公開されても変わらないよう、コードに埋め込む。 */
export const BUILD_INFO: BuildInfo = __BUILD_INFO__;
