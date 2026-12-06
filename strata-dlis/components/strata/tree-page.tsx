"use client";
import { useI18n } from "@/lib/i18n/provider";
import { TreeView } from "./tree";
export function TreePage({ focus }: { focus?: string }) {
  const { translate } = useI18n();
  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">{translate("Biblioteca")}</div>
          <h1>
            {translate("Árvore de poços")}
            <span className="title-period">.</span>
          </h1>
        </div>
      </div>
      <TreeView focus={focus} />
    </div>
  );
}
