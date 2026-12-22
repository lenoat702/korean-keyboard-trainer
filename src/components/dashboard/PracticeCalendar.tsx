import { useRef, useState, type KeyboardEvent } from 'react';
import { calendarMove, type DayPoint } from '../../engine/history';
import { longDate } from './TrendChart';

/** Minutes thresholds for the four shades; 10 minutes is the default daily goal. */
const LEVELS = [5, 10, 20];

const level = (minutes: number) => (minutes === 0 ? 0 : 1 + LEVELS.filter((l) => minutes >= l).length);

/** One square per day, Monday-first weeks as columns, shaded by minutes practised. */
export function PracticeCalendar({ days }: { days: readonly DayPoint[] }) {
  const [active, setActive] = useState<DayPoint | null>(null);
  // Pad the front so the first column starts on a Monday.
  const lead = (days[0].date.getDay() + 6) % 7;
  const cells: Array<DayPoint | null> = [...new Array(lead).fill(null), ...days];
  const weeks: Array<Array<DayPoint | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const practised = days.filter((d) => d.minutes > 0).length;

  // The calendar is a single tab stop: one day takes the focus, today at first, and arrow keys move it.
  const [cursor, setCursor] = useState<string | null>(null);
  const found = days.findIndex((d) => d.day === cursor);
  const tabbable = found === -1 ? days.length - 1 : found;
  const gridRef = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const to = calendarMove(tabbable, e.key, days.length);
    if (to === undefined) return;
    e.preventDefault(); // arrows would otherwise scroll the page
    gridRef.current?.querySelector<HTMLElement>(`[data-day="${days[to].day}"]`)?.focus();
  }

  return (
    <section className="dash-card">
      <h3>Practice calendar</h3>
      <p className="sub">
        {practised} of {days.length} days practised
      </p>
      <div
        className="calendar"
        ref={gridRef}
        role="group"
        aria-label="Days. Use the arrow keys to move between them."
        onKeyDown={onKeyDown}
      >
        <div className="cal-days" aria-hidden="true">
          {['Mon', '', 'Wed', '', 'Fri', '', ''].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        {weeks.map((week, w) => (
          <div className="cal-week" key={w}>
            {week.map((d, i) =>
              d ? (
                <div
                  key={d.day}
                  className={`cal-cell c${level(d.minutes)} ${active?.day === d.day ? 'active' : ''}`}
                  data-day={d.day}
                  role="img"
                  tabIndex={days[tabbable].day === d.day ? 0 : -1}
                  aria-label={`${longDate(d.date)}: ${d.minutes} minutes`}
                  onPointerEnter={() => setActive(d)}
                  onFocus={() => {
                    setActive(d);
                    setCursor(d.day);
                  }}
                  onPointerLeave={() => setActive(null)}
                  onBlur={() => setActive(null)}
                />
              ) : (
                <div key={`pad${i}`} className="cal-cell pad" />
              ),
            )}
          </div>
        ))}
      </div>
      <p className="readout" aria-live="polite">
        {active
          ? `${longDate(active.date)}: ${active.minutes} min · ${active.rounds} round${active.rounds === 1 ? '' : 's'}`
          : 'Point at a day, or tab in and use the arrow keys.'}
      </p>
      <div className="scale" aria-hidden="true">
        <span className="cal-cell c0" /> none <span className="cal-cell c1" /> &lt;5 <span className="cal-cell c2" /> 5–10{' '}
        <span className="cal-cell c3" /> 10–20 <span className="cal-cell c4" /> 20+ min
      </div>
    </section>
  );
}
