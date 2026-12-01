/**
 * 怎么读这些数 + 这个站在你浏览器里存了什么。
 *
 * 两件事放一页，因为它们是同一个问题的两面："我能信这个界面吗"。左边是
 * 术语，右边是存储 —— 后者**现场读取**浏览器状态再显示，所以它是一条读者
 * 可以当场证伪的声明，不是一句承诺。
 */

import { useCallback, useState } from "react";
import { useStore } from "../lib/store";
import { apiBase } from "../lib/api";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/bits";
import { cookieReport, storageAvailable, storageReport } from "../lib/storage";

/** 术语。每条两句话以内，当成讲给小孩听。 */
const TERMS: { q: string; a: string }[] = [
  {
    q: "结合分数",
    a: "模型猜这个分子能多紧地黏在那个蛋白上。越大越紧。是算出来的，不是测出来的。",
  },
  {
    q: "毒性风险",
    a: "12 个毒性检查里，最吓人的那一个的分数。0 到 1，越大越该小心。",
  },
  {
    q: "距离",
    a: "这个分子跟模型学过的分子有多像。太不像，模型就是在瞎猜 —— 那时数字会被标成「不可信」。",
  },
  {
    q: "可信 / 不可信",
    a: "不是说分子好不好，是说这个数字能不能用。不可信＝模型没见过这类东西。",
  },
  {
    q: "对照",
    a: "我们故意掺进去的几个已知分子。它们的结果如果不对，说明模型那天状态不对。",
  },
  {
    q: "那个圈为什么是圆的",
    a: "中间是蛋白。离中心越远，结合越强；转得越偏，风险越高。所以「远而不偏」是好的。",
  },
  {
    q: "口袋里那个小分子是我投的吗",
    a: "不是。那是实验里跟蛋白一起长出来的分子，拿来说明「口袋长什么样」。你投的那个没有对接到里面。",
  },
  {
    q: "球为什么有大有小",
    a: "球大 = 遮住这个原子时，毒性结果变化最大。颜色只表示是什么元素。",
  },
];

export function HelpPage() {
  const { prefs, setPrefs, draft, setDraft, forgetEverything, toast } =
    useStore();
  const [confirming, setConfirming] = useState(false);
  const [report, setReport] = useState(() => ({
    items: storageReport(),
    cookies: cookieReport(),
  }));

  const refresh = useCallback(() => {
    setReport({ items: storageReport(), cookies: cookieReport() });
  }, []);

  return (
    <div className="page help-page scroll">
      <header>
        <h1>怎么读这些数</h1>
        <span className="sub">每条两句话。</span>
      </header>

      <div className="help-grid">
        <section className="panel">
          <h2>名词</h2>
          <dl className="terms">
            {TERMS.map((t) => (
              <div key={t.q}>
                <dt>{t.q}</dt>
                <dd>{t.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="panel">
          <h2>
            这个站在你浏览器里存了什么
            <span className="sp">
              <button
                type="button"
                className="icon-btn"
                onClick={refresh}
                title="重新读一遍"
              >
                <Icon name="refresh" />
                <span className="lbl">重读</span>
              </button>
            </span>
          </h2>

          {!storageAvailable.local && !storageAvailable.session ? (
            <p className="t-caption" style={{ margin: 0 }}>
              这个浏览器完全不让存东西（无痕或策略限制）。界面照常能用。
            </p>
          ) : report.items.length === 0 ? (
            <p className="t-caption" style={{ margin: 0 }}>
              现在什么都没存。
            </p>
          ) : (
            <table className="data">
              <thead>
                <tr>
                  <th>存了什么</th>
                  <th>存在哪</th>
                  <th className="n">多大</th>
                </tr>
              </thead>
              <tbody>
                {report.items.map((it) => (
                  <tr key={it.key + it.where}>
                    <td>{KEY_LABEL[it.key] ?? it.key}</td>
                    <td>{it.where}</td>
                    <td className="n">{it.bytes} 字节</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <p className="t-caption" style={{ margin: 0 }}>
            <Icon name="shield" /> <strong>不写 cookie。</strong>
            这个服务没有登录、没有会话，所以 cookie 只会把数据随每个请求发到
            网上却没人读。现在实测到的 cookie：
            {report.cookies.length === 0 ? (
              <strong> 0 个</strong>
            ) : (
              <strong style={{ color: "var(--sem-warn)" }}>
                {" "}
                {report.cookies.join("、")}
              </strong>
            )}
            。按「重读」可以自己再查一次。
          </p>
          <p className="t-caption" style={{ margin: 0 }}>
            你投入的分子结构只存在<strong>这个标签页</strong>里，关掉就没了，
            不落磁盘。打分服务地址：<code>{apiBase}</code>。
          </p>

          <button
            type="button"
            className="btn"
            onClick={() => setConfirming(true)}
          >
            <Icon name="trash" />
            全部清掉
          </button>
        </section>

        <section className="panel">
          <h2>看着不舒服？</h2>
          <div className="field">
            <label htmlFor="pal">配色</label>
            <select
              id="pal"
              value={prefs.palette}
              onChange={(e) => setPrefs({ palette: e.target.value })}
            >
              {PALETTES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <p className="t-caption" style={{ margin: 0 }}>
            投影用深色那几套，对比更强。字号跟随系统设置。
          </p>
          <div className="field">
            <label htmlFor="thr">
              判「不可信」的门限 {draft.threshold.toFixed(2)}
            </label>
            <input
              id="thr"
              type="range"
              min={0}
              max={0.9}
              step={0.05}
              value={draft.threshold}
              onChange={(e) =>
                setDraft({ threshold: Number(e.target.value) })
              }
            />
          </div>
          {/* 这个旋钮本来挡在投入页的第一步上。它是个高级选项：默认 0.40 有
              实验依据（`results/abstention.json`），第一次打开的人不需要动它，
              而摆在那儿会让"挑个蛋白按一下"看起来像要先做四个决定。 */}
          <p className="t-caption" style={{ margin: 0 }}>
            跟训练集最像的那个分子，相似度低于这个数就标成「不可信」。调高＝更严。
            默认 0.40 来自弃答实验，不是随手定的。
          </p>
        </section>
      </div>

      {confirming ? (
        <Modal
          title="清掉这个站存的所有东西？"
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setConfirming(false)}
              >
                算了
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  forgetEverything();
                  refresh();
                  setConfirming(false);
                  toast("ok", "清干净了。");
                }}
              >
                清掉
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            会清掉：主题、配色、跑过的批次记录。不会影响服务器上的任何东西，
            也不影响当前这一批的结果。
          </p>
        </Modal>
      ) : null}
    </div>
  );
}

/** 存储键名翻译。原始键名（prefs/history）对用户没有意义。 */
const KEY_LABEL: Record<string, string> = {
  prefs: "你的偏好（主题、配色）",
  history: "跑过哪些批次（摘要）",
};

const PALETTES: { id: string; name: string }[] = [
  { id: "vellum", name: "老片纸张" },
  { id: "journal", name: "冷白期刊" },
  { id: "blueprint", name: "蓝图" },
  { id: "letterpress", name: "单色铅字" },
  { id: "darkroom", name: "深色暗房" },
  { id: "observatory", name: "夜间天文台" },
];

export { PALETTES };
