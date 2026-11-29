/**
 * 各页的骨架屏。
 *
 * **单独一个模块**，不是跟页面放在一起。放在一起的话，外壳为了拿骨架会静态
 * 导入那个页面，于是 `lazy()` 的动态导入就白写了 —— Rollup 会直接把页面并回
 * 首屏包（构建会报 INEFFECTIVE_DYNAMIC_IMPORT）。骨架只有十几行，复制一份
 * 形状比丢掉代码分割便宜得多。
 *
 * 形状刻意和真页面对齐：骨架和内容的布局不一样的话，加载完会跳一下，那比
 * 不显示骨架更烦人。
 */

import { Skeleton } from "./bits";

export function SubmitSkeleton() {
  return (
    <div className="page">
      <header>
        <div className="sk" style={{ height: 26, width: "18ch" }} />
      </header>
      <div className="submit-grid">
        <div className="panel">
          <Skeleton lines={8} />
        </div>
        <div className="panel">
          <Skeleton lines={6} />
        </div>
      </div>
    </div>
  );
}

export function ResultsSkeleton() {
  return (
    <div className="page">
      <header>
        <div className="sk" style={{ height: 26, width: "16ch" }} />
      </header>
      <div className="results-grid">
        <div className="panel">
          <Skeleton lines={10} height={11} />
        </div>
        <div className="panel">
          <div className="sk" style={{ height: "100%", minHeight: 200 }} />
        </div>
      </div>
    </div>
  );
}

export function MoleculeSkeleton() {
  return (
    <div className="page">
      <header>
        <div className="sk" style={{ height: 26, width: "10ch" }} />
      </header>
      <div className="mol-grid">
        <div className="sk" style={{ aspectRatio: "1", borderRadius: "50%" }} />
        <div className="sk" style={{ aspectRatio: "1", borderRadius: "50%" }} />
        <div className="panel">
          <Skeleton lines={6} height={10} />
        </div>
      </div>
    </div>
  );
}

export function PlainSkeleton() {
  return (
    <div className="page">
      <header>
        <div className="sk" style={{ height: 26, width: "14ch" }} />
      </header>
      <div className="panel">
        <Skeleton lines={7} />
      </div>
    </div>
  );
}
