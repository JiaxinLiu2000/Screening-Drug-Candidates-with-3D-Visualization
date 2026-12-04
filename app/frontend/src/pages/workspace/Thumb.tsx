import { useEffect, useRef } from "react";
import { loadThumb } from "../../lib/thumbs";

/**
 * 行首的 2D 缩略图，滚进视口才去取（见 lib/thumbs.ts：CSP 不放行 `<img>` 指向 API，
 * 所以是 fetch + 洗过的内联 SVG）。容器在窄宽度下 `display:none`，
 * IntersectionObserver 永远不触发，手机上一个请求都不发。
 */
export function Thumb({ smiles }: { smiles: string }) {
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cancel = () => {};
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        cancel = loadThumb(smiles, (svg) => {
          if (svg) el.replaceChildren(svg);
          else el.dataset.state = "none";
        });
      },
      { rootMargin: "240px" },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancel();
    };
  }, [smiles]);

  return <span ref={box} className="wl-thumb-img" />;
}
