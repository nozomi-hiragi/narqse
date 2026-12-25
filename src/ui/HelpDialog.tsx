import { helpPages } from "./helpPages";
import { useCompact } from "./layoutState";
import { PagesDialog } from "./PagesDialog";

/** ヘルプの画面。やりたいことごとに、短い手順を出す。 */
export function HelpDialog() {
  const compact = useCompact();
  return <PagesDialog id="help" title="ヘルプ" action="help" pages={helpPages(compact)} />;
}
