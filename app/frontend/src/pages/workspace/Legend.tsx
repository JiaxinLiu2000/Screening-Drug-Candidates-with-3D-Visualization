import { useT } from "../../lib/i18n";
import { SCALE } from "../../lib/scale";
import { WORKSPACE } from "../../i18n/workspace";
import { RangeAxis, RangeBar } from "../../ui/bits";

/**
 * 「怎么读一行」：三个记号各一句。用的是列表里同一批零件（RangeBar / .tc），
 * 读者在这里学到的长相，就是下面每一行的长相。
 */
export function Legend() {
  const t = useT(WORKSPACE);
  return (
    <div className="ws-legend">
      <h2>{t.legend.title}</h2>
      <ul>
        <li>
          <div className="lg">
            <RangeBar value={SCALE.median} state="ok" label={t.legend.barAria} />
            <RangeAxis />
          </div>
          <p>{t.legend.bar(SCALE.q1.toFixed(1), SCALE.q3.toFixed(1), SCALE.median.toFixed(1))}</p>
        </li>
        <li>
          <div className="lg">
            <RangeBar value={null} state="veiled" />
          </div>
          <p>{t.legend.veil}</p>
        </li>
        <li>
          <div className="tcs" aria-hidden="true">
            <span className="tc ok">{t.board.cellTox}</span>
            <span className="tc bad">{t.board.cellBind}</span>
          </div>
          <p>{t.legend.cells}</p>
        </li>
      </ul>
    </div>
  );
}
