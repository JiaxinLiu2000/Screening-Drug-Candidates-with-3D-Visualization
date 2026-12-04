import type { ReactNode } from "react";
import { href, type EvidenceId } from "../lib/route";
import { useT } from "../lib/i18n";
import { SHELL } from "../i18n/shell";
import { Icon } from "./Icon";

/**
 * 行内链接，指向证据页的某一节。就是一个普通的 `<a href="#/evidence/<id>">`：
 * 中键、复制链接、读屏的「链接」列表都认它；滚动由证据页按路由里的 id 自己做。
 */
export function EvidenceLink({
  to,
  children,
}: {
  to: EvidenceId;
  children?: ReactNode;
}) {
  const m = useT(SHELL);
  return (
    <a className="evlink" href={href({ name: "evidence", id: to })}>
      {children ?? m.evidenceLinkDefault}
      <Icon name="arrow-right" />
    </a>
  );
}
