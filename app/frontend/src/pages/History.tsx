/**
 * 批次历史。
 *
 * 只存在**这个标签页**里（sessionStorage），关掉就没了。这是故意的：SMILES
 * 是用户正在研究的化学结构，留在磁盘上等于替他决定"这台机器可以共享你的
 * 研究方向"。页面把这件事直接写出来，不藏在隐私政策里。
 *
 * 历史只有摘要，不留完整结果：一批 500 个分子的完整结果是几 MB，而回看一批
 * 只需要知道"什么时候、对着谁、多少个能信"。要重新看细节就重跑 —— 打一次分
 * 几秒钟，存几 MB 到浏览器里不值得。
 */

import type { CSSProperties } from "react";
import { useStore } from "../lib/store";
import { Icon } from "../ui/Icon";
import { Empty, Hint } from "../ui/bits";
import { storageAvailable } from "../lib/storage";
import type { Catalogue } from "../lib/catalogue";

function when(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function HistoryPage({
  catalogue,
  onGoSubmit,
}: {
  /** 名字在渲染时解析，不信记录里存的那个 —— 存进去的值是写入那一刻的代码
      决定的，而代码会变。目录是名字的唯一出处。 */
  catalogue: Catalogue;
  onGoSubmit: () => void;
}) {
  const { history, forgetHistory, toast } = useStore();

  if (!storageAvailable.session) {
    return (
      <div className="page">
        <Empty
          icon="warn"
          kind="warn"
          title="这个浏览器不让我记东西"
          body="无痕模式或者企业策略关掉了本地存储。打分照常能用，只是跑过的批次不会留下记录。"
        />
      </div>
    );
  }

  if (history.length === 0) {
    return (
      <div className="page">
        <Empty
          icon="history"
          title="还没跑过"
          body="跑过的批次会列在这里，只留在这个标签页里，关掉就没了。"
          action={
            <button type="button" className="btn primary" onClick={onGoSubmit}>
              <Icon name="submit" />
              去跑一批
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="page history-page">
      <header>
        <h1>跑过的批次</h1>
        <span className="sub">
          {history.length} 条，只在这个标签页里
          <Hint label="说明：这些记录存在哪" text="关掉标签页就全没了。这是故意的：你投入的结构不该留在这台机器的磁盘上。" />
        </span>
        <div className="sp">
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              forgetHistory();
              toast("ok", "记录已清掉。");
            }}
            title="清掉记录"
          >
            <Icon name="trash" />
            <span className="lbl">清掉</span>
          </button>
        </div>
      </header>

      <div className="panel scroll">
        <table className="data">
          <thead>
            <tr>
              <th>什么时候</th>
              <th>对着谁</th>
              <th className="n">投入</th>
              <th className="n">可信</th>
              <th className="n">用时</th>
              <th>头几个</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h, i) => (
              // 和排名列表同一套逐行滑入；延迟封顶在第 12 行，再往下看不见。
              <tr
                key={h.id}
                style={{ "--row-delay": `${Math.min(i, 12) * 26}ms` } as CSSProperties}
              >
                <td>{when(h.at)}</td>
                <td title={h.targetId ?? undefined}>
                  {h.targetId
                    ? (catalogue.byAccession[h.targetId]?.gene ??
                      h.targetGene ??
                      h.targetId)
                    : "只算毒性"}
                </td>
                <td className="n">{h.nInput}</td>
                <td className="n">{h.nInDomain}</td>
                <td className="n">{h.seconds === null ? "—" : `${h.seconds}s`}</td>
                <td
                  style={{
                    maxWidth: "32ch",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                  title={h.preview.join("\n")}
                >
                  {h.preview.join("  ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
