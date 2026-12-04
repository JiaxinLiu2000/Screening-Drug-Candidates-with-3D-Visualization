/**
 * 路由切换时的骨架屏。
 *
 * **单独一个模块**，不是跟页面放在一起。放在一起的话，外壳为了拿骨架会静态
 * 导入那个页面，于是 `lazy()` 的动态导入就白写了 —— Rollup 会直接把页面并回
 * 首屏包（构建会报 INEFFECTIVE_DYNAMIC_IMPORT）。骨架只有十几行，复制一份
 * 形状比丢掉代码分割便宜得多。
 *
 * 形状刻意和真页面对齐：骨架和内容的布局不一样的话，加载完会跳一下，那比
 * 不显示骨架更烦人。样式在 design/shell.css（.skel-*）。
 */

import { Skeleton } from "./bits";

/** 工作台：标题 + 选择卡 + 几行结果。 */
export function WorkspaceSkeleton() {
  return (
    <div className="skel-page scan" data-scan="loop" aria-busy="true">
      <div className="sk" style={{ height: 36, width: "min(22ch, 80%)" }} />
      <div className="card">
        <Skeleton lines={4} height={16} />
      </div>
      <div className="panel skel-rows">
        {Array.from({ length: 5 }, (_, i) => (
          <div className="skel-row" key={i}>
            <div className="sk" style={{ height: 44, width: 56 }} />
            <div className="sk" style={{ height: 12, width: `${64 - i * 6}%` }} />
            <div className="sk" style={{ height: 12 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 文档式页面（跑过的 / 数从哪来 / 怎么读 / 证据）。 */
export function DocSkeleton() {
  return (
    <div className="skel-page scan" data-scan="loop" aria-busy="true">
      <div className="sk" style={{ height: 32, width: "min(16ch, 70%)" }} />
      <div className="card">
        <Skeleton lines={6} />
      </div>
      <div className="card">
        <Skeleton lines={4} />
      </div>
    </div>
  );
}
