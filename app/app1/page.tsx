'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Lock,
  LockOpen,
  MapPin,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import { DEFAULT_OUTSIDE_FACTOR, factorLabel, outsideFactorOf } from '../utils/appointments';
import {
  ALL_DAY,
  BookingSettings,
  City,
  CityClash,
  CitySchedule,
  Country,
  CountryDate,
  CountryMode,
  DEFAULT_COUNTRIES,
  DEFAULT_WEEKLY,
  LockedTime,
  TIME_ZONES,
  WEEKDAYS,
  bookable,
  cityClashes,
  countryProblem,
  hoursFor,
  hoursLabel,
  isAllDay,
  isLockedAt,
  newCitySchedule,
  normalizeSettings,
  sameCity,
  scheduleHours,
  scheduleProblem,
  schedulesByCity,
  slotsBetween,
} from '../utils/bookingSchedule';
import './schedule.css';

/**
 * Booking Schedule: what the website lets clients book.
 *  - Appointment countries. Each one can be locked (the website then says
 *    it isn't available right now and gives the salon's phone / WhatsApp).
 *    Lebanon has one schedule for all its cities; every other country gives
 *    each of its cities its own (one tab per city), which can be locked on
 *    its own too. A schedule either opens on every open day of the weekly
 *    hours or only on the dates picked in its own calendar (e.g. the days
 *    the team is in Riyadh), and has its locked dates & hours: days, all day
 *    or some hours, when the team isn't available there. The website hides
 *    them. Two cities of a country can't be open at the same date and time:
 *    the calendar leaves such a day out and saving refuses a clash.
 *  - Weekly days & hours (every day 08:00–24:00 by default).
 *  - Specific dates: close a date or give it its own hours.
 * Saved in one go with "Save changes".
 */

/** The salon's phone, as the website shows it for a locked country or city */
const SALON_PHONE = '+961 78 808 100';

/** Upcoming appointments of a place: date → start times. */
type Booked = Record<string, string[]>;

/** A place without upcoming appointments (one object, so its calendars don't rebuild each render) */
const NO_BOOKINGS: Booked = {};
const NO_CITY_BOOKINGS: Record<string, Booked> = {};
const NO_CLASHES: CityClash<CityDraft>[] = [];

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const todayISO = () => toIso(new Date());
const longDate = (iso: string) =>
  fromIso(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const shortDate = (iso: string) => fromIso(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** 00:00 … 24:00 every 30 minutes */
const TIMES = Array.from({ length: 49 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);
const timeLabel = (t: string) => (t === '24:00' ? '24:00 (midnight)' : t);

const citiesToText = (c: Country) => c.cities.map(([en, ar]) => (ar ? `${en} | ${ar}` : en)).join('\n');
const textToCities = (text: string): City[] =>
  text
    .split('\n')
    .map((l) => l.split('|').map((x) => x.trim()))
    .filter((p) => p[0])
    .map((p) => [p[0], p[1] || '']);

type Hours = { from: string; until: string };
type NewLock = { allDay: boolean; from: string; until: string };

/** What the booking-days and locked-times blocks edit: a country's schedule or a city's. */
type PlanDraft = {
  locked: boolean;
  mode: CountryMode;
  dates: CountryDate[];
  unavailable: LockedTime[];
  /** the hours given to newly picked dates */
  newHours: Hours;
  /** how newly locked days are locked */
  newLock: NewLock;
};

/** A city abroad being edited: its names (`city` is the English one) and its own schedule. */
type CityDraft = CitySchedule & PlanDraft & { uid: string; ar: string; fresh?: boolean };

/**
 * A country being edited, with a stable key: Lebanon with its cities as text
 * and one schedule for all of them, every other country with each city's
 * own schedule (`cityDrafts`).
 */
type Draft = Omit<Country, 'citySchedules'> &
  PlanDraft & {
    uid: string;
    citiesText: string;
    cityDrafts: CityDraft[] | null;
    fresh?: boolean;
  };
type Schedule = Omit<BookingSettings, 'countries'> & { countries: Draft[] };
/** The weekly hours and specific dates: what "Every open day" follows. */
type Rules = Pick<BookingSettings, 'weekly' | 'overrides'>;
/** Another city of the same country open on a day: its name and start times. */
type OtherCity = { name: string; weekly: boolean; hours: string[] };

let uidSeq = 0;
const nextUid = (kind: string) => {
  uidSeq += 1;
  return `${kind}-${uidSeq}`;
};

const NEW_LOCK: NewLock = { allDay: true, from: '08:00', until: '12:00' };
/** The hours for new dates: those of the next date already picked, else 08:00–24:00. */
const firstHours = (dates: CountryDate[]): Hours => {
  const next = dates.find((d) => d.date >= todayISO());
  return next ? { from: next.from, until: next.until } : { from: '08:00', until: '24:00' };
};

const cityName = (x: { city: string }) => x.city.trim() || 'New city';

/** A city abroad as edited; `prev` is the same city before a save (keeps its tab and new-day settings). */
const toCityDraft = (s: CitySchedule, ar: string, fresh = false, prev?: CityDraft): CityDraft => ({
  ...s,
  ar,
  uid: prev?.uid || nextUid('city'),
  fresh,
  newHours: prev?.newHours || firstHours(s.dates),
  newLock: prev?.newLock || { ...NEW_LOCK },
});

/**
 * A country as edited. Outside Lebanon each city gets its own schedule: the
 * saved one, else (a reset, a new country) one without dates yet.
 * `prev` is the same country before a save, so its cards stay as they were.
 */
const toDraft = (c: Country, fresh = false, prev?: Draft): Draft => {
  const { citySchedules, ...country } = c;
  let cityDrafts: CityDraft[] | null = null;
  if (schedulesByCity(c.name)) {
    cityDrafts = c.cities.map(([en, ar]) =>
      toCityDraft(
        citySchedules?.find((x) => sameCity(x.city, en)) || newCitySchedule(en),
        ar,
        false,
        prev?.cityDrafts?.find((x) => sameCity(x.city, en))
      )
    );
    if (fresh && !cityDrafts.length) cityDrafts.push(toCityDraft(newCitySchedule(''), '', true));
  }
  return {
    ...country,
    uid: prev?.uid || nextUid('country'),
    citiesText: citiesToText(c),
    cityDrafts,
    fresh,
    newHours: prev?.newHours || firstHours(c.dates),
    newLock: prev?.newLock || { ...NEW_LOCK },
  };
};

/** Sorts by date only, so the hours of one day keep the order they are edited in. */
const sortByDate = <T extends { date: string }>(list: T[]) => list.sort((a, b) => a.date.localeCompare(b.date));

/** Each date in a list of locked hours, with its hours. */
const groupByDate = (list: LockedTime[]) => {
  const out = new Map<string, LockedTime[]>();
  list.forEach((t) => {
    if (!out.has(t.date)) out.set(t.date, []);
    out.get(t.date)!.push(t);
  });
  return out;
};

type Status = 'locked' | 'none' | 'open';
/** Can a schedule be booked: locked, no upcoming dates in its own calendar, or open. */
const planStatus = (p: Pick<PlanDraft, 'locked' | 'mode' | 'dates'>): Status =>
  p.locked ? 'locked' : p.mode === 'dates' && !p.dates.some((d) => d.date >= todayISO()) ? 'none' : 'open';

/** The dates a city is open at the same time as another one: date → those cities and the hours they share. */
const clashMap = (clashes: CityClash<CityDraft>[], x: CityDraft) => {
  const out = new Map<string, OtherCity[]>();
  clashes.forEach((k) => {
    if (!k.date || (k.a !== x && k.b !== x)) return;
    const other = k.a === x ? k.b : k.a;
    if (!out.has(k.date)) out.set(k.date, []);
    out.get(k.date)!.push({ name: cityName(other), weekly: other.mode === 'weekly', hours: k.hours || [] });
  });
  return out;
};

/** Why picked days were left out of a city's calendar: another city of the country is open then. */
function refusal(skipped: { iso: string; by: OtherCity[] }[], added: number) {
  const names = Array.from(new Set(skipped.flatMap((s) => s.by.map((o) => o.name))));
  const many = names.length > 1;
  const who = names.join(' and ');
  const fix = skipped.some((s) => s.by.some((o) => o.weekly))
    ? `${who} ${many ? 'are' : 'is'} open on every open day: lock those days in ${many ? 'their' : 'its'} “Locked dates & hours”, or set ${many ? 'them' : 'it'} to “Only chosen dates”.`
    : `Remove the day from ${who} first, or give new dates other hours.`;
  if (skipped.length === 1 && !added) {
    const [{ iso, by }] = skipped;
    const where = by.map((o) => `${o.name} (${hoursLabel(o.hours)})`).join(' and ');
    return `${longDate(iso)} is already open in ${where}. A date and time can only belong to one city. ${fix}`;
  }
  const days = skipped
    .slice(0, 4)
    .map((s) => shortDate(s.iso))
    .join(', ');
  return `${added ? `${added} day${added === 1 ? '' : 's'} added. ` : ''}${skipped.length} day${
    skipped.length === 1 ? '' : 's'
  } left out, already open in ${who} at those hours: ${days}${skipped.length > 4 ? '…' : ''}. ${fix}`;
}

/* ------------------------------------------------------------ pieces */

function TimeSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <select className="rd-input rd-input--sm" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      {TIMES.map((t) => (
        <option key={t} value={t}>
          {timeLabel(t)}
        </option>
      ))}
    </select>
  );
}

/** Opening – closing time (or the start – end of locked hours), with a warning while they are in the wrong order. */
function HoursPicker({
  from,
  until,
  onChange,
  labels = ['Opens at', 'Closes at'],
  bad = 'Closing must be after opening',
}: {
  from: string;
  until: string;
  onChange: (patch: { from?: string; until?: string }) => void;
  labels?: [string, string];
  bad?: string;
}) {
  return (
    <span className="sch-hours">
      <TimeSelect value={from} onChange={(v) => onChange({ from: v })} label={labels[0]} />
      <span className="rd-muted">to</span>
      <TimeSelect value={until} onChange={(v) => onChange({ until: v })} label={labels[1]} />
      {from >= until && <span className="sch-bad">{bad}</span>}
    </span>
  );
}

function StatusBadge({ status, open = 'Open for booking' }: { status: Status; open?: string }) {
  if (status === 'locked') return <span className="rd-badge rd-badge--danger">Locked</span>;
  if (status === 'none') return <span className="rd-badge rd-badge--warn">No upcoming dates</span>;
  return <span className="rd-badge rd-badge--success">{open}</span>;
}

function LockButton({ locked, onChange }: { locked: boolean; onChange: (locked: boolean) => void }) {
  return (
    <button
      type="button"
      className={`rd-btn rd-btn--sm ${locked ? 'rd-btn--primary' : 'rd-btn--ghost'}`}
      onClick={() => onChange(!locked)}
      aria-pressed={locked}
    >
      {locked ? (
        <>
          <LockOpen size={15} /> Unlock
        </>
      ) : (
        <>
          <Lock size={15} /> Lock
        </>
      )}
    </button>
  );
}

/**
 * A month to pick a place's days: click a day to add or remove it,
 * Shift-click another day to add every day in between. Days that already
 * have appointments there get a dot.
 *  - tone "open": its booking dates. In a city abroad, days another city of
 *    the country is open are striped (`other` names it), and a ring marks
 *    the dates open in both at the same time (`clash`);
 *  - tone "lock": its locked days, in red, lighter when only some hours are locked (`partial`).
 */
function DatesCalendar({
  picked,
  partial,
  marked,
  other,
  clash,
  tone = 'open',
  onToggle,
  onAddRange,
}: {
  picked: Set<string>;
  partial?: Set<string>;
  marked: Set<string>;
  other?: (iso: string) => string;
  clash?: Set<string>;
  tone?: 'open' | 'lock';
  onToggle: (iso: string) => void;
  onAddRange: (a: string, b: string) => void;
}) {
  const today = todayISO();
  const [month, setMonth] = useState(() => {
    const next = Array.from(picked).filter((d) => d >= today).sort()[0];
    return (next || today).slice(0, 7);
  });
  const lastClicked = useRef<string | null>(null);

  const first = fromIso(`${month}-01`);
  const lead = (first.getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => `${month}-${pad(i + 1)}`),
  ];
  const busy = new Map(cells.map((iso) => [iso, iso && other && iso >= today ? other(iso) : '']));
  const shift = (n: number) => setMonth(toIso(new Date(first.getFullYear(), first.getMonth() + n, 1)).slice(0, 7));
  const state = (iso: string) =>
    !picked.has(iso)
      ? ''
      : tone === 'open'
        ? clash?.has(iso)
          ? ' (open, at the same time as another city)'
          : ' (open)'
        : partial?.has(iso)
          ? ' (some hours locked)'
          : ' (locked all day)';

  return (
    <div className={`sch-cal ${tone === 'lock' ? 'sch-cal--lock' : ''}`}>
      <div className="sch-cal__head">
        <button
          type="button"
          className="rd-btn rd-btn--quiet rd-btn--sm rd-btn--icon"
          onClick={() => shift(-1)}
          disabled={month <= today.slice(0, 7)}
          aria-label="Previous month"
        >
          <ChevronLeft size={16} />
        </button>
        <span>{first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span>
        <button type="button" className="rd-btn rd-btn--quiet rd-btn--sm rd-btn--icon" onClick={() => shift(1)} aria-label="Next month">
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="sch-cal__grid">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
          <span key={d} className="sch-cal__dow">
            {d}
          </span>
        ))}
        {cells.map((iso, i) =>
          iso === null ? (
            <span key={`lead-${i}`} />
          ) : (
            <button
              type="button"
              key={iso}
              className={[
                'sch-cal__day',
                picked.has(iso) ? 'is-on' : '',
                picked.has(iso) && partial?.has(iso) ? 'is-part' : '',
                busy.get(iso) ? 'is-other' : '',
                picked.has(iso) && clash?.has(iso) ? 'is-clash' : '',
                iso === today ? 'is-today' : '',
                marked.has(iso) ? 'has-dot' : '',
              ].join(' ')}
              disabled={iso < today}
              aria-pressed={picked.has(iso)}
              aria-label={`${longDate(iso)}${state(iso)}${busy.get(iso) ? `, open in ${busy.get(iso)}` : ''}${
                marked.has(iso) ? ', has appointments' : ''
              }`}
              title={busy.get(iso) ? `Open in ${busy.get(iso)}` : undefined}
              onClick={(e) => {
                if (e.shiftKey && lastClicked.current && lastClicked.current !== iso) onAddRange(lastClicked.current, iso);
                else onToggle(iso);
                lastClicked.current = iso;
              }}
            >
              {Number(iso.slice(8))}
            </button>
          )
        )}
      </div>
      <div className="sch-cal__legend">
        {tone === 'open' ? (
          <span>
            <i />
            Open for booking
          </span>
        ) : (
          <>
            <span>
              <i />
              Locked all day
            </span>
            <span>
              <i className="is-part" />
              Some hours locked
            </span>
          </>
        )}
        {Array.from(busy.values()).some(Boolean) && (
          <span>
            <i className="is-other" />
            Another city
          </span>
        )}
        {cells.some((iso) => iso && picked.has(iso) && clash?.has(iso)) && (
          <span>
            <i className="is-clash" />
            Same time as another city
          </span>
        )}
        {marked.size > 0 && (
          <span>
            <i className="is-dot" />
            Has appointments
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * When a place can be booked: every open day of the weekly hours, or only
 * the dates picked in its own calendar, each with its hours. In a city
 * abroad, `others` gives the other cities of the country open on a day: a
 * date and time can't belong to two cities, so a day open in another city
 * at those hours is left out (and explained), and `clashes` points out the
 * dates already open in two cities at once.
 */
function BookingDays({
  place,
  plan,
  booked,
  others,
  otherBooked,
  clashes,
  onChange,
}: {
  place: string;
  plan: Pick<PlanDraft, 'mode' | 'dates' | 'unavailable' | 'newHours'>;
  booked: Booked;
  others?: (iso: string) => OtherCity[];
  otherBooked?: (iso: string) => { name: string; hours: string[] }[];
  clashes?: Map<string, OtherCity[]>;
  onChange: (patch: Partial<Pick<PlanDraft, 'mode' | 'dates' | 'newHours'>>) => void;
}) {
  const today = todayISO();
  const [note, setNote] = useState<string | null>(null);
  const upcoming = plan.dates.filter((d) => d.date >= today);
  const picked = useMemo(() => new Set(plan.dates.map((d) => d.date)), [plan.dates]);
  const marked = useMemo(() => new Set(Object.keys(booked)), [booked]);
  const clashDays = new Set(clashes ? Array.from(clashes.keys()) : []);

  const withDates = (dates: CountryDate[]) => onChange({ dates: sortByDate(dates) });
  /** The other cities open at some of these hours on that day (this place's locked hours left aside). */
  const takenBy = (iso: string, h: Hours) => {
    if (!others) return [];
    const locks = plan.unavailable.filter((t) => t.date === iso);
    const mine = new Set(slotsBetween(h.from, h.until).filter((x) => !isLockedAt(locks, x)));
    return others(iso).filter((o) => o.hours.some((x) => mine.has(x)));
  };
  const add = (isos: string[]) => {
    const skipped: { iso: string; by: OtherCity[] }[] = [];
    const extra = isos
      .filter((iso) => iso >= today && !picked.has(iso))
      .filter((iso) => {
        const by = takenBy(iso, plan.newHours);
        if (by.length) skipped.push({ iso, by });
        return !by.length;
      })
      .map((iso) => ({ date: iso, ...plan.newHours }));
    if (extra.length) withDates([...plan.dates, ...extra]);
    setNote(skipped.length ? refusal(skipped, extra.length) : null);
  };
  const remove = (iso: string) => {
    withDates(plan.dates.filter((d) => d.date !== iso));
    setNote(null);
  };
  const toggle = (iso: string) => (picked.has(iso) ? remove(iso) : add([iso]));
  const addRange = (a: string, b: string) => {
    const [from, to] = a < b ? [a, b] : [b, a];
    const list: string[] = [];
    for (const d = fromIso(from); toIso(d) <= to; d.setDate(d.getDate() + 1)) list.push(toIso(d));
    add(list);
  };
  const setDate = (iso: string, patch: Partial<CountryDate>) =>
    withDates(plan.dates.map((d) => (d.date === iso ? { ...d, ...patch } : d)));
  const otherLabel = (iso: string) =>
    (others ? others(iso) : []).map((o) => `${o.name} ${hoursLabel(o.hours)}`).join(', ');

  return (
    <>
      <div className="sch-row">
        <span className="rd-label">Booking days</span>
        <div className="rd-seg" role="group" aria-label={`Booking days in ${place}`}>
          <button
            type="button"
            className={plan.mode === 'weekly' ? 'is-on' : ''}
            aria-pressed={plan.mode === 'weekly'}
            onClick={() => {
              onChange({ mode: 'weekly' });
              setNote(null);
            }}
          >
            Every open day
          </button>
          <button
            type="button"
            className={plan.mode === 'dates' ? 'is-on' : ''}
            aria-pressed={plan.mode === 'dates'}
            onClick={() => onChange({ mode: 'dates' })}
          >
            Only chosen dates
          </button>
        </div>
      </div>

      {plan.mode === 'weekly' ? (
        <p className="rd-hint">
          Clients can book any open day of the weekly hours below (and the specific dates). Choose “Only chosen dates”
          to open {place} on certain days only.
        </p>
      ) : (
        <div className="sch-dates">
          <DatesCalendar
            picked={picked}
            marked={marked}
            other={others ? otherLabel : undefined}
            clash={clashDays}
            onToggle={toggle}
            onAddRange={addRange}
          />
          <div>
            <div className="sch-new">
              <span className="rd-label">Hours for new dates</span>
              <HoursPicker
                from={plan.newHours.from}
                until={plan.newHours.until}
                onChange={(p) => onChange({ newHours: { ...plan.newHours, ...p } })}
              />
              {upcoming.length > 1 && (
                <button
                  type="button"
                  className="rd-btn rd-btn--quiet rd-btn--sm"
                  onClick={() => withDates(plan.dates.map((d) => (d.date >= today ? { ...d, ...plan.newHours } : d)))}
                >
                  Apply to all dates
                </button>
              )}
            </div>
            {note && (
              <div className="rd-alert rd-alert--warn sch-note" role="status">
                <AlertTriangle size={16} />
                <span>{note}</span>
                <button
                  type="button"
                  className="rd-btn rd-btn--quiet rd-btn--sm rd-btn--icon"
                  aria-label="Close this message"
                  onClick={() => setNote(null)}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            {upcoming.length === 0 ? (
              <p className="rd-empty-note">
                No dates yet — click days in the calendar. Until there are, the website asks clients to contact you.
              </p>
            ) : (
              <ul className="sch-datelist">
                {upcoming.map((d) => {
                  const same = clashes?.get(d.date) || [];
                  const theirs = otherBooked ? otherBooked(d.date) : [];
                  return (
                    <li key={d.date} className={same.length ? 'is-clash' : ''}>
                      <span className="sch-datelist__date">{longDate(d.date)}</span>
                      <HoursPicker from={d.from} until={d.until} onChange={(p) => setDate(d.date, p)} />
                      <button
                        type="button"
                        className="rd-btn rd-btn--quiet rd-btn--sm rd-btn--icon"
                        aria-label={`Remove ${longDate(d.date)}`}
                        title="Remove this date"
                        onClick={() => toggle(d.date)}
                      >
                        <X size={15} />
                      </button>
                      {same.length > 0 && (
                        <span className="sch-rowline sch-clash">
                          <AlertTriangle size={14} />
                          Also open in {same.map((o) => `${o.name} at ${hoursLabel(o.hours)}`).join(' and ')}: a time can
                          only belong to one city.
                        </span>
                      )}
                      {theirs.length > 0 && (
                        <span className="sch-rowline sch-warn">
                          <AlertTriangle size={14} />
                          {theirs.map((o) => `${o.name} has an appointment at ${o.hours.slice().sort().join(', ')}`).join('; ')}{' '}
                          this day.
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="rd-hint">
              Click a day to open or close it · Shift-click a second day to add every day in between.
              {others ? ' Striped days are open in another city.' : ''}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * A place's locked dates & hours: the days, all day or some hours, when the
 * team isn't available there. The website doesn't offer those times (in both
 * booking modes) and /api/booking refuses them. Appointments already booked
 * then stay booked, so they are pointed out.
 */
function LockedTimes({
  place,
  timeZone,
  plan,
  booked,
  onChange,
}: {
  place: string;
  timeZone: string;
  plan: Pick<PlanDraft, 'unavailable' | 'newLock'>;
  booked: Booked; // this place's upcoming appointments: date → start times
  onChange: (patch: Partial<Pick<PlanDraft, 'unavailable' | 'newLock'>>) => void;
}) {
  const today = todayISO();
  const locks = useMemo(() => groupByDate(plan.unavailable), [plan.unavailable]);
  const picked = useMemo(() => new Set(Array.from(locks.keys())), [locks]);
  const partial = useMemo(
    () => new Set(Array.from(locks.entries()).filter(([, l]) => !l.some(isAllDay)).map(([d]) => d)),
    [locks]
  );
  const marked = useMemo(() => new Set(Object.keys(booked)), [booked]);
  const days = Array.from(locks.keys()).filter((d) => d >= today);

  /** The hours a newly locked day gets: the whole day or the "Some hours" below. */
  const newHours = () => (plan.newLock.allDay ? { ...ALL_DAY } : { from: plan.newLock.from, until: plan.newLock.until });
  const withLocks = (list: LockedTime[]) => onChange({ unavailable: sortByDate(list) });
  /** Replaces the locked hours of one day. */
  const setDay = (iso: string, hours: { from: string; until: string }[]) =>
    withLocks([...plan.unavailable.filter((t) => t.date !== iso), ...hours.map((h) => ({ date: iso, ...h }))]);
  const add = (isos: string[]) => {
    const extra = isos.filter((iso) => iso >= today && !picked.has(iso)).map((iso) => ({ date: iso, ...newHours() }));
    if (extra.length) withLocks([...plan.unavailable, ...extra]);
  };
  const unlock = (iso: string) => withLocks(plan.unavailable.filter((t) => t.date !== iso));
  const toggle = (iso: string) => (picked.has(iso) ? unlock(iso) : add([iso]));
  const addRange = (a: string, b: string) => {
    const [from, to] = a < b ? [a, b] : [b, a];
    const list: string[] = [];
    for (const d = fromIso(from); toIso(d) <= to; d.setDate(d.getDate() + 1)) list.push(toIso(d));
    add(list);
  };
  /** Another stretch of locked hours on a day, starting when the last one ends. */
  const addHours = (iso: string) => {
    const list = locks.get(iso) || [];
    const last = list[list.length - 1];
    const from = last && last.until < '24:00' ? last.until : '08:00';
    setDay(iso, [...list, { from, until: TIMES[Math.min(Math.max(0, TIMES.indexOf(from)) + 2, TIMES.length - 1)] }]);
  };

  return (
    <div className="sch-lock">
      <div className="sch-row">
        <span className="rd-label sch-lock__title">
          <Lock size={15} strokeWidth={2} /> Locked dates &amp; hours
        </span>
        {days.length > 0 ? (
          <span className="rd-badge rd-badge--danger">
            {days.length} locked day{days.length === 1 ? '' : 's'}
          </span>
        ) : (
          <span className="rd-badge">Nothing locked</span>
        )}
      </div>
      <p className="rd-hint">
        Choose the days and hours you aren’t available in {place}. The website doesn’t show them, so clients can’t book
        them. Hours are {place}’s local time ({timeZone}).
      </p>
      <div className="sch-dates">
        <DatesCalendar
          tone="lock"
          picked={picked}
          partial={partial}
          marked={marked}
          onToggle={toggle}
          onAddRange={addRange}
        />
        <div>
          <div className="sch-new">
            <span className="rd-label">Lock new days</span>
            <div className="rd-seg" role="group" aria-label={`How new days are locked in ${place}`}>
              <button
                type="button"
                className={plan.newLock.allDay ? 'is-on' : ''}
                aria-pressed={plan.newLock.allDay}
                onClick={() => onChange({ newLock: { ...plan.newLock, allDay: true } })}
              >
                All day
              </button>
              <button
                type="button"
                className={plan.newLock.allDay ? '' : 'is-on'}
                aria-pressed={!plan.newLock.allDay}
                onClick={() => onChange({ newLock: { ...plan.newLock, allDay: false } })}
              >
                Some hours
              </button>
            </div>
            {!plan.newLock.allDay && (
              <HoursPicker
                from={plan.newLock.from}
                until={plan.newLock.until}
                labels={['Locked from', 'Locked until']}
                bad="The end must be after the start"
                onChange={(p) => onChange({ newLock: { ...plan.newLock, ...p } })}
              />
            )}
            {days.length > 1 && (
              <button
                type="button"
                className="rd-btn rd-btn--quiet rd-btn--sm"
                onClick={() =>
                  withLocks([
                    ...plan.unavailable.filter((t) => t.date < today),
                    ...days.map((iso) => ({ date: iso, ...newHours() })),
                  ])
                }
              >
                Apply to all days
              </button>
            )}
          </div>
          {days.length === 0 ? (
            <p className="rd-empty-note">
              Nothing locked — click the days you aren’t available. The website then hides those dates or hours.
            </p>
          ) : (
            <ul className="sch-datelist sch-locklist">
              {days.map((iso) => {
                const list = locks.get(iso) || [];
                const allDay = list.some(isAllDay);
                const hit = (booked[iso] || []).filter((h) => isLockedAt(list, h)).sort();
                return (
                  <li key={iso}>
                    <span className="sch-datelist__date">{longDate(iso)}</span>
                    <div className="sch-lock__body">
                      <select
                        className="rd-input rd-input--sm"
                        value={allDay ? 'all' : 'hours'}
                        aria-label={`How ${longDate(iso)} is locked`}
                        onChange={(e) =>
                          setDay(
                            iso,
                            e.target.value === 'all'
                              ? [{ ...ALL_DAY }]
                              : [{ from: plan.newLock.from, until: plan.newLock.until }]
                          )
                        }
                      >
                        <option value="all">Locked all day</option>
                        <option value="hours">Some hours locked</option>
                      </select>
                      {!allDay && (
                        <div className="sch-lock__ranges">
                          {list.map((t, i) => (
                            <span className="sch-lock__range" key={i}>
                              <HoursPicker
                                from={t.from}
                                until={t.until}
                                labels={['Locked from', 'Locked until']}
                                bad="The end must be after the start"
                                onChange={(p) => setDay(iso, list.map((x, k) => (k === i ? { ...x, ...p } : x)))}
                              />
                              {list.length > 1 && (
                                <button
                                  type="button"
                                  className="rd-btn rd-btn--quiet rd-btn--sm rd-btn--icon"
                                  aria-label={`Remove ${t.from} to ${t.until}`}
                                  title="Remove these hours"
                                  onClick={() => setDay(iso, list.filter((_, k) => k !== i))}
                                >
                                  <X size={14} />
                                </button>
                              )}
                            </span>
                          ))}
                          <button type="button" className="rd-btn rd-btn--quiet rd-btn--sm" onClick={() => addHours(iso)}>
                            <Plus size={14} /> Add hours
                          </button>
                        </div>
                      )}
                      {hit.length > 0 && (
                        <span className="sch-warn">
                          <AlertTriangle size={14} />
                          Already booked at {hit.join(', ')}: locking doesn’t cancel{' '}
                          {hit.length === 1 ? 'it' : 'them'}.
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="rd-btn rd-btn--quiet rd-btn--sm rd-btn--icon"
                      aria-label={`Unlock ${longDate(iso)}`}
                      title="Unlock this day"
                      onClick={() => unlock(iso)}
                    >
                      <X size={15} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="rd-hint">Click a day to lock or unlock it · Shift-click a second day to lock every day in between.</p>
        </div>
      </div>
    </div>
  );
}

/** The clashes of a country abroad: two of its cities open at the same time. */
function ClashAlert({ clashes }: { clashes: CityClash<CityDraft>[] }) {
  const shown = clashes.slice(0, 4);
  return (
    <div className="rd-alert rd-alert--error" role="alert">
      <AlertTriangle size={16} />
      <div>
        <strong>Two cities are open at the same time.</strong> A date and time can only belong to one city, so change
        this before saving:
        <ul className="sch-clashlist">
          {shown.map((k, i) => (
            <li key={i}>
              {cityName(k.a)} and {cityName(k.b)}:{' '}
              {k.everyDay ? 'both open on every open day' : `${longDate(k.date!)}, ${hoursLabel(k.hours!)}`}
            </li>
          ))}
          {clashes.length > shown.length && <li>and {clashes.length - shown.length} more</li>}
        </ul>
      </div>
    </div>
  );
}

/** One city abroad: its lock, booking days, locked dates & hours, and names. */
function CityPanel({
  x,
  first,
  timeZone,
  canRemove,
  booked,
  others,
  otherBooked,
  clashes,
  everyDay,
  onChange,
  onRemove,
}: {
  x: CityDraft;
  first: boolean;
  timeZone: string;
  canRemove: boolean;
  booked: Booked; // this city's upcoming appointments
  others: (iso: string) => OtherCity[];
  otherBooked: (iso: string) => { name: string; hours: string[] }[];
  clashes: Map<string, OtherCity[]>;
  everyDay: string[]; // the other cities open on every open day, like this one
  onChange: (patch: Partial<CityDraft>) => void;
  onRemove: () => void;
}) {
  const today = todayISO();
  const name = cityName(x);
  const upcoming = x.dates.filter((d) => d.date >= today).length;
  const lockedDays = new Set(x.unavailable.filter((t) => t.date >= today).map((t) => t.date)).size;

  return (
    <div
      className={`sch-city ${x.locked ? 'is-locked' : ''}`}
      role="tabpanel"
      id={`${x.uid}-panel`}
      aria-labelledby={`${x.uid}-tab`}
    >
      <div className="sch-city__head">
        <div className="sch-country__title">
          <span className="sch-pin sch-pin--sm" aria-hidden="true">
            {x.locked ? <Lock size={16} strokeWidth={1.8} /> : <MapPin size={16} strokeWidth={1.8} />}
          </span>
          <div>
            <h4 className="sch-city__name">
              {name}
              {x.ar && (
                <span className="sch-country__ar">
                  {' · '}
                  <bdi dir="rtl">{x.ar}</bdi>
                </span>
              )}
            </h4>
            <p className="rd-card__sub">
              {x.mode === 'dates' ? `${upcoming} upcoming date${upcoming === 1 ? '' : 's'}` : 'Every open day'}
              {lockedDays ? ` · ${lockedDays} locked day${lockedDays === 1 ? '' : 's'}` : ''}
            </p>
          </div>
        </div>
        <div className="rd-actions">
          <StatusBadge status={planStatus(x)} />
          <LockButton locked={x.locked} onChange={(locked) => onChange({ locked })} />
        </div>
      </div>

      {x.locked && (
        <div className="rd-alert rd-alert--info">
          <Lock size={16} />
          <span>
            Clients can’t book {name} online. When they choose it, the website shows “Not available right now” with your
            phone ({SALON_PHONE}) and a WhatsApp button. Its dates and hours stay {name}’s, so other cities can’t take
            them.
          </span>
        </div>
      )}
      {everyDay.length > 0 && (
        <div className="rd-alert rd-alert--error">
          <AlertTriangle size={16} />
          <span>
            {name} and {everyDay.join(' and ')} are both open on every open day. A date and time can only belong to one
            city, so set one of them to “Only chosen dates”.
          </span>
        </div>
      )}

      <BookingDays
        place={name}
        plan={x}
        booked={booked}
        others={others}
        otherBooked={otherBooked}
        clashes={clashes}
        onChange={onChange}
      />

      <LockedTimes place={name} timeZone={timeZone} plan={x} booked={booked} onChange={onChange} />

      <details className="rd-details" open={x.fresh || undefined}>
        <summary>
          <ChevronRight size={15} /> City name
        </summary>
        <div className="rd-details__body rd-form">
          <div className="rd-grid">
            <label className="rd-field">
              <span className="rd-label">Name (English) *</span>
              <input className="rd-input" value={x.city} onChange={(e) => onChange({ city: e.target.value })} />
            </label>
            <label className="rd-field">
              <span className="rd-label">Name (Arabic)</span>
              <input dir="rtl" className="rd-input" value={x.ar} onChange={(e) => onChange({ ar: e.target.value })} />
            </label>
          </div>
          <div className="rd-actions" style={{ justifyContent: 'space-between' }}>
            <span className="rd-hint">
              {first ? 'First in the list on the website; the other cities follow in alphabetical order.' : ''}
            </span>
            <button type="button" className="rd-btn rd-btn--danger rd-btn--sm" disabled={!canRemove} onClick={onRemove}>
              <Trash2 size={15} /> Remove city
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}

/**
 * The cities of a country abroad, one tab each, every one with its own
 * schedule and lock. A date and time can only belong to one of them.
 */
function CityPlans({
  c,
  cities,
  rules,
  clashes,
  bookedByCity,
  onChange,
}: {
  c: Draft;
  cities: CityDraft[];
  rules: Rules;
  clashes: CityClash<CityDraft>[];
  bookedByCity: Record<string, Booked>; // city (lower case) → its upcoming appointments
  onChange: (patch: Partial<Draft>) => void;
}) {
  const [tab, setTab] = useState(() => cities[0]?.uid || '');
  const x = cities.find((y) => y.uid === tab) || cities[0];
  const label = c.name.trim() || 'this country';
  const clashed = new Set(clashes.flatMap((k) => [k.a.uid, k.b.uid]));

  const setCities = (next: CityDraft[]) => onChange({ cityDrafts: next });
  const setCity = (uid: string, patch: Partial<CityDraft>) =>
    setCities(cities.map((y) => (y.uid === uid ? { ...y, ...patch } : y)));
  const addCity = () => {
    const d = toCityDraft(newCitySchedule(''), '', true);
    setCities([...cities, d]);
    setTab(d.uid);
  };
  const removeCity = (y: CityDraft) => {
    if (!window.confirm(`Remove ${cityName(y)}? Clients will no longer be able to book it.`)) return;
    setCities(cities.filter((z) => z.uid !== y.uid));
    setTab(cities.find((z) => z.uid !== y.uid)?.uid || '');
  };
  const bookedAt = (y: CityDraft) => bookedByCity[y.city.trim().toLowerCase()] || NO_BOOKINGS;
  const othersThan = (y: CityDraft) => cities.filter((z) => z !== y);

  return (
    <div className="sch-cityplans">
      <div className="sch-row">
        <span className="rd-label">Cities · each with its own schedule</span>
        <button type="button" className="rd-btn rd-btn--ghost rd-btn--sm" onClick={addCity}>
          <Plus size={14} /> Add city
        </button>
      </div>
      <p className="rd-hint sch-cityplans__hint">
        A date and time can only belong to one city of {label}: the team can’t be in two cities at once.
      </p>
      {clashes.length > 0 && <ClashAlert clashes={clashes} />}

      <div className="sch-tabs" role="tablist" aria-label={`Cities of ${label}`}>
        {cities.map((y) => {
          const status = planStatus(y);
          const clash = clashed.has(y.uid);
          return (
            <button
              key={y.uid}
              id={`${y.uid}-tab`}
              type="button"
              role="tab"
              aria-selected={y === x}
              aria-controls={`${y.uid}-panel`}
              className={`sch-tab ${y === x ? 'is-on' : ''}`}
              onClick={() => setTab(y.uid)}
            >
              <span className={`sch-tab__dot is-${status}`} aria-hidden="true" />
              {cityName(y)}
              <span className="sch-sr">
                {status === 'locked' ? ', locked' : status === 'none' ? ', no upcoming dates' : ', open'}
                {clash ? ', open at the same time as another city' : ''}
              </span>
              {clash && <AlertTriangle size={14} className="sch-tab__warn" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      {x && (
        <CityPanel
          key={x.uid}
          x={x}
          first={x === cities[0]}
          timeZone={c.timeZone}
          canRemove={cities.length > 1}
          booked={bookedAt(x)}
          others={(iso) =>
            othersThan(x)
              .map((y) => ({ name: cityName(y), weekly: y.mode === 'weekly', hours: scheduleHours(rules, iso, y) }))
              .filter((o) => o.hours.length > 0)
          }
          otherBooked={(iso) =>
            othersThan(x)
              .map((y) => ({ name: cityName(y), hours: bookedAt(y)[iso] || [] }))
              .filter((o) => o.hours.length > 0)
          }
          clashes={clashMap(clashes, x)}
          everyDay={clashes
            .filter((k) => k.everyDay && (k.a === x || k.b === x))
            .map((k) => cityName(k.a === x ? k.b : k.a))}
          onChange={(patch) => setCity(x.uid, patch)}
          onRemove={() => removeCity(x)}
        />
      )}
    </div>
  );
}

/**
 * One appointment country: its lock, then Lebanon's schedule or, abroad,
 * each city's own (CityPlans), then its name, time zone (and Lebanon's cities).
 * The arrow by its name folds it down to that top line and opens it again.
 */
function CountryCard({
  c,
  first,
  canRemove,
  folded,
  booked,
  bookedByCity,
  rules,
  clashes,
  onFold,
  onChange,
  onRemove,
}: {
  c: Draft;
  first: boolean;
  canRemove: boolean;
  folded: boolean;
  booked: Booked; // upcoming appointments in this country: date → start times
  bookedByCity: Record<string, Booked>; // … and per city (lower case)
  rules: Rules;
  clashes: CityClash<CityDraft>[];
  onFold: () => void;
  onChange: (patch: Partial<Draft>) => void;
  onRemove: () => void;
}) {
  const today = todayISO();
  const bodyId = `${c.uid}-body`;
  const cities = c.cityDrafts;
  const label = c.name.trim() || 'this country';
  const cityCount = cities ? cities.length : textToCities(c.citiesText).length;

  let status: Status;
  let openText = 'Open for booking';
  let sub = `${c.timeZone} · ${cityCount} ${cityCount === 1 ? 'city' : 'cities'}`;
  if (cities) {
    const open = cities.filter((x) => planStatus(x) === 'open').length;
    status = c.locked || (cities.length > 0 && cities.every((x) => x.locked)) ? 'locked' : open ? 'open' : 'none';
    if (open < cities.length) openText = `Open in ${open} of ${cities.length} cities`;
    sub += cityCount === 1 ? ', with its own schedule' : ', each with its own schedule';
  } else {
    status = planStatus(c);
    const upcoming = c.dates.filter((d) => d.date >= today).length;
    const lockedDays = new Set(c.unavailable.filter((t) => t.date >= today).map((t) => t.date)).size;
    if (c.mode === 'dates') sub += ` · ${upcoming} upcoming date${upcoming === 1 ? '' : 's'}`;
    if (lockedDays) sub += ` · ${lockedDays} locked day${lockedDays === 1 ? '' : 's'}`;
  }

  return (
    <section className={`rd-card sch-country${c.locked ? ' is-locked' : ''}${folded ? ' is-folded' : ''}`}>
      <div className="rd-card__head">
        <h3 className="sch-fold">
          <button
            type="button"
            className="sch-fold__btn"
            aria-expanded={!folded}
            aria-controls={bodyId}
            onClick={onFold}
          >
            <ChevronRight className="sch-fold__arrow" size={18} aria-hidden="true" />
            <span className="sch-pin" aria-hidden="true">
              {c.locked ? <Lock size={18} strokeWidth={1.8} /> : <MapPin size={18} strokeWidth={1.8} />}
            </span>
            <span className="sch-fold__text">
              <span className="rd-card__title">
                {c.name.trim() || 'New country'}
                {c.ar && (
                  <span className="sch-country__ar">
                    {' · '}
                    <bdi dir="rtl">{c.ar}</bdi>
                  </span>
                )}
              </span>
              <span className="rd-card__sub">{sub}</span>
            </span>
          </button>
        </h3>
        <div className="rd-actions">
          {/* folded away, a clash would be out of sight */}
          {folded && clashes.length > 0 && (
            <span className="rd-badge rd-badge--danger">
              <AlertTriangle size={12} /> Two cities at the same time
            </span>
          )}
          <StatusBadge status={status} open={openText} />
          <LockButton locked={c.locked} onChange={(locked) => onChange({ locked })} />
        </div>
      </div>

      {/* hidden rather than removed when folded, so the open city tab and calendar months stay */}
      <div id={bodyId} className="sch-country__body" hidden={folded}>
        {c.locked && (
          <div className="rd-alert rd-alert--info">
            <Lock size={16} />
            <span>
              Clients can’t book {cities ? `any city in ${label}` : label} online. When they choose it, the website
              shows “Not available right now” with your phone ({SALON_PHONE}) and a WhatsApp button.
            </span>
          </div>
        )}

        {cities ? (
          <CityPlans
            c={c}
            cities={cities}
            rules={rules}
            clashes={clashes}
            bookedByCity={bookedByCity}
            onChange={onChange}
          />
        ) : (
          <>
            <BookingDays place={label} plan={c} booked={booked} onChange={onChange} />
            <LockedTimes place={label} timeZone={c.timeZone} plan={c} booked={booked} onChange={onChange} />
          </>
        )}

        <details className="rd-details" open={c.fresh || undefined}>
          <summary>
            <ChevronRight size={15} /> {cities ? 'Name & time zone' : 'Name, time zone & cities'}
          </summary>
          <div className="rd-details__body rd-form">
            <div className="rd-grid">
              <label className="rd-field">
                <span className="rd-label">Name (English) *</span>
                <input className="rd-input" value={c.name} onChange={(e) => onChange({ name: e.target.value })} />
              </label>
              <label className="rd-field">
                <span className="rd-label">Name (Arabic)</span>
                <input dir="rtl" className="rd-input" value={c.ar} onChange={(e) => onChange({ ar: e.target.value })} />
              </label>
              <label className="rd-field">
                <span className="rd-label">
                  Time zone <small>({cities ? 'the hours of its cities, and ' : ''}the 1-hour reminder)</small>
                </span>
                <select
                  className="rd-input"
                  value={c.timeZone}
                  onChange={(e) => onChange({ timeZone: e.target.value })}
                >
                  {Array.from(new Set([...TIME_ZONES, c.timeZone])).map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!cities && (
              <label className="rd-field">
                <span className="rd-label">
                  Cities * <small>({cityCount}) — one per line, optionally “English | Arabic”</small>
                </span>
                <textarea
                  className="rd-input sch-cities"
                  rows={6}
                  value={c.citiesText}
                  onChange={(e) => onChange({ citiesText: e.target.value })}
                />
              </label>
            )}
            <div className="rd-actions" style={{ justifyContent: 'space-between' }}>
              <span className="rd-hint">{first ? 'First in the list on the website.' : ''}</span>
              <button
                type="button"
                className="rd-btn rd-btn--danger rd-btn--sm"
                disabled={!canRemove}
                onClick={onRemove}
              >
                <Trash2 size={15} /> Remove country
              </button>
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------- page */

/** Where this browser remembers the folded country cards (their names) */
const FOLDED_KEY = 'rd-schedule-folded';
const readFolded = (): string[] => {
  try {
    const names = JSON.parse(localStorage.getItem(FOLDED_KEY) || '[]');
    return Array.isArray(names) ? names.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export default function BookingSchedulePage() {
  const [s, setS] = useState<Schedule | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [newDate, setNewDate] = useState('');
  const [orders, setOrders] = useState<any[] | null>(null);
  const [outsideFactor, setOutsideFactor] = useState(DEFAULT_OUTSIDE_FACTOR); // set on Prices & Tax
  const [folded, setFolded] = useState<Set<string>>(() => new Set()); // the folded country cards (uids)

  /**
   * Shows a saved schedule; after a save, `prev` keeps each card's open tab,
   * settings and folding. The first time, the countries folded on the last
   * visit in this browser start folded.
   */
  const load = (data: any, prev?: Schedule | null) => {
    const n = normalizeSettings(data);
    const used = new Set<string>();
    const countries = n.countries.map((c) => {
      const before = prev?.countries.find((d) => !used.has(d.uid) && d.name.trim() === c.name);
      if (before) used.add(before.uid);
      return toDraft(c, false, before);
    });
    setS({ ...n, countries });
    if (!prev) {
      const names = readFolded();
      setFolded(new Set(countries.filter((c) => names.includes(c.name.trim())).map((c) => c.uid)));
    }
    setDirty(false);
  };

  useEffect(() => {
    fetch('/api/booking-settings', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => load(d))
      .catch(() => load(null));
    fetch('/api/order')
      .then((r) => r.json())
      .then((d) => setOrders(Array.isArray(d) ? d : []))
      .catch(() => setOrders([]));
    fetch('/api/tax', { cache: 'no-store' })
      .then((r) => r.json())
      .then((t) => setOutsideFactor(outsideFactorOf(t?.outsideFactor)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (fn: (prev: Schedule) => Schedule) => {
    setS((prev) => (prev ? fn(prev) : prev));
    setDirty(true);
  };
  /** Folds a country card (on) or opens it; not a change to save */
  const fold = (uid: string, on: boolean) =>
    setFolded((prev) => {
      if (prev.has(uid) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(uid);
      else next.delete(uid);
      return next;
    });

  const today = todayISO();
  const upcoming = useMemo(
    () =>
      (orders || [])
        .filter((o) => o.date >= today && o.status !== 'cancelled')
        .sort((a, b) => `${a.date} ${a.hour}`.localeCompare(`${b.date} ${b.hour}`)),
    [orders, today]
  );
  // Start times of the upcoming appointments per country and day (the dots in
  // the calendars, the warning on a locked time that is booked), and per city
  // for the countries whose cities have their own schedules
  const booked = useMemo(() => {
    const byCountry: Record<string, Booked> = {};
    const byCity: Record<string, Record<string, Booked>> = {};
    const add = (map: Booked, o: any) => {
      if (!map[o.date]) map[o.date] = [];
      map[o.date].push(o.hour);
    };
    upcoming.forEach((o) => {
      const city = String(o.city || '').trim().toLowerCase();
      if (!byCountry[o.country]) byCountry[o.country] = {};
      if (!byCity[o.country]) byCity[o.country] = {};
      if (!byCity[o.country][city]) byCity[o.country][city] = {};
      add(byCountry[o.country], o);
      add(byCity[o.country][city], o);
    });
    return { byCountry, byCity };
  }, [upcoming]);

  // remember the folded countries for the next visit
  const foldedNames = s
    ? JSON.stringify(s.countries.filter((c) => folded.has(c.uid) && c.name.trim()).map((c) => c.name.trim()))
    : null;
  useEffect(() => {
    if (foldedNames === null) return;
    try {
      localStorage.setItem(FOLDED_KEY, foldedNames);
    } catch {}
  }, [foldedNames]);

  if (!s) {
    return (
      <div className="rd-page">
        <PageHeader title="Booking Schedule" subtitle="Loading…" />
      </div>
    );
  }

  const rules: Rules = { weekly: s.weekly, overrides: s.overrides };

  const save = async () => {
    // past dates are no use any more
    const future = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date >= today);
    const countries = s.countries.map(({ uid, citiesText, fresh, newHours, newLock, cityDrafts, ...c }) => {
      const country = { ...c, dates: future(c.dates), unavailable: future(c.unavailable) };
      if (!cityDrafts) return { ...country, cities: textToCities(citiesText) };
      return {
        ...country,
        cities: cityDrafts.map((x): City => [x.city.trim(), x.ar.trim()]),
        citySchedules: cityDrafts.map((x) => ({
          city: x.city.trim(),
          locked: x.locked,
          mode: x.mode,
          dates: future(x.dates),
          unavailable: future(x.unavailable),
        })),
      };
    });
    // a refused save opens the card it is about (`countries` is in the order of s.countries)
    const empty = countries.findIndex((c) => !c.name.trim() || c.cities.length === 0);
    if (empty >= 0) {
      const name = countries[empty].name.trim();
      fold(s.countries[empty].uid, false);
      return setMsg({ text: `Every country needs a name and at least one city${name ? ` (${name})` : ''}.`, error: true });
    }
    const unnamed = countries.findIndex((c) => c.cities.some(([en]) => !en));
    if (unnamed >= 0) {
      fold(s.countries[unnamed].uid, false);
      return setMsg({ text: `Every city needs a name (${countries[unnamed].name.trim()}).`, error: true });
    }
    // closing before opening, locked hours ending before they start, two cities open at the same time…
    const settings = normalizeSettings({ weekly: s.weekly, overrides: s.overrides, countries });
    const problem = scheduleProblem(settings, longDate);
    if (problem) {
      const at = settings.countries.findIndex((c) => countryProblem(settings, c));
      if (at >= 0 && settings.countries.length === s.countries.length) fold(s.countries[at].uid, false);
      return setMsg({ text: problem, error: true });
    }
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch('/api/booking-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekly: s.weekly, overrides: s.overrides, countries }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not save');
      load(json, s);
      setMsg({ text: 'Saved — the website uses the new schedule now.' });
    } catch (e: any) {
      setMsg({ text: e.message, error: true });
    } finally {
      setSaving(false);
    }
  };

  const addDate = () => {
    if (!newDate) return;
    if (s.overrides.some((o) => o.date === newDate)) return setMsg({ text: 'That date is already in the list.', error: true });
    const w = s.weekly[fromIso(newDate).getDay()];
    update((p) => ({
      ...p,
      overrides: [...p.overrides, { date: newDate, closed: false, from: w.from, until: w.until, note: '' }].sort((a, b) =>
        a.date.localeCompare(b.date)
      ),
    }));
    setNewDate('');
    setMsg(null);
  };

  const setDay = (i: number, patch: any) =>
    update((p) => ({ ...p, weekly: p.weekly.map((w, k) => (k === i ? { ...w, ...patch } : w)) }));
  const setOverride = (date: string, patch: any) =>
    update((p) => ({ ...p, overrides: p.overrides.map((o) => (o.date === date ? { ...o, ...patch } : o)) }));
  const setCountry = (uid: string, patch: Partial<Draft>) =>
    update((p) => ({ ...p, countries: p.countries.map((c) => (c.uid === uid ? { ...c, ...patch } : c)) }));

  const pastOverrides = s.overrides.filter((o) => o.date < today).length;
  const todayHours = hoursFor(s, today);
  const lockedCount = s.countries.filter((c) => c.locked).length;

  return (
    <div className="rd-page">
      <PageHeader
        title="Booking Schedule"
        subtitle="Where and when clients can book on the website. A start time is offered every 30 minutes; a booked time disappears for everybody."
        actions={
          <>
            {dirty && (
              <button type="button" className="rd-btn rd-btn--ghost" onClick={() => window.location.reload()}>
                <RotateCcw size={16} /> Discard
              </button>
            )}
            <button type="button" className="rd-btn rd-btn--primary" disabled={saving || !dirty} onClick={save}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      />

      {msg && <div className={`rd-alert ${msg.error ? 'rd-alert--error' : 'rd-alert--success'}`}>{msg.text}</div>}

      {/* ---------------------------------------------------- countries */}
      <div className="rd-section">
        <span>
          Appointment countries · {s.countries.length}
          {lockedCount ? ` (${lockedCount} locked)` : ''}
        </span>
        <div className="rd-actions">
          <button
            type="button"
            className="rd-btn rd-btn--ghost rd-btn--sm"
            onClick={() => {
              if (
                !window.confirm(
                  'Go back to Lebanon, KSA and Kuwait with their default cities and nothing locked? Lebanon opens every day; each city abroad starts without dates, so clients can’t book it until you choose its days.'
                )
              )
                return;
              update((p) => ({ ...p, countries: DEFAULT_COUNTRIES.map((c) => toDraft(c)) }));
            }}
          >
            <RotateCcw size={14} /> Reset to defaults
          </button>
          <button
            type="button"
            className="rd-btn rd-btn--ghost rd-btn--sm"
            onClick={() =>
              update((p) => ({
                ...p,
                countries: [...p.countries, toDraft({ name: '', ar: '', timeZone: 'Asia/Beirut', cities: [], ...bookable() }, true)],
              }))
            }
          >
            <Plus size={14} /> Add country
          </button>
        </div>
      </div>
      <p className="rd-hint" style={{ marginBottom: 12 }}>
        Clients pick one of these as the appointment country. Prices: Lebanon uses the normal rate, every other country
        the travelling rate ({factorLabel(outsideFactor)}, change it on <a href="/tax">Prices &amp; Tax</a>) with a 25%
        deposit. Outside Lebanon each city has its own schedule and lock, and a date and time can only belong to one city
        of a country.
      </p>

      {s.countries.map((c, i) => (
        <CountryCard
          key={c.uid}
          c={c}
          first={i === 0}
          canRemove={s.countries.length > 1}
          folded={folded.has(c.uid)}
          booked={booked.byCountry[c.name.trim()] || NO_BOOKINGS}
          bookedByCity={booked.byCity[c.name.trim()] || NO_CITY_BOOKINGS}
          rules={rules}
          clashes={c.cityDrafts ? cityClashes(rules, c.cityDrafts, today) : NO_CLASHES}
          onFold={() => fold(c.uid, !folded.has(c.uid))}
          onChange={(patch) => setCountry(c.uid, patch)}
          onRemove={() => {
            if (!window.confirm(`Remove ${c.name.trim() || 'this country'}? Clients will no longer be able to book it.`)) return;
            update((p) => ({ ...p, countries: p.countries.filter((x) => x.uid !== c.uid) }));
          }}
        />
      ))}

      {/* ---------------------------------------------------- weekly */}
      <div className="rd-section" id="weekly">
        <span>Weekly days &amp; hours</span>
        <button
          type="button"
          className="rd-btn rd-btn--ghost rd-btn--sm"
          onClick={() => update((p) => ({ ...p, weekly: DEFAULT_WEEKLY.map((w) => ({ ...w })) }))}
        >
          <RotateCcw size={14} /> Every day 08:00–24:00
        </button>
      </div>
      <p className="rd-hint" style={{ marginBottom: 12 }}>
        Used by the countries and cities set to “Every open day”.
      </p>
      <div className="rd-table-wrap">
        <table className="rd-table">
          <tbody>
            {s.weekly.map((w, i) => (
              <tr key={i}>
                <td className="sch-day">{WEEKDAYS[i]}</td>
                <td className="is-nowrap" style={{ width: 130 }}>
                  <label className="rd-switch">
                    <input type="checkbox" checked={w.open} onChange={(e) => setDay(i, { open: e.target.checked })} />
                    <span className="rd-switch__track" />
                    {w.open ? 'Open' : 'Closed'}
                  </label>
                </td>
                <td>
                  {w.open ? (
                    <HoursPicker from={w.from} until={w.until} onChange={(p) => setDay(i, p)} />
                  ) : (
                    <span className="rd-muted">No bookings</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ---------------------------------------------- specific dates */}
      <div className="rd-section">
        <span>Specific dates</span>
        {pastOverrides > 0 && (
          <button
            type="button"
            className="rd-btn rd-btn--ghost rd-btn--sm"
            onClick={() => update((p) => ({ ...p, overrides: p.overrides.filter((o) => o.date >= today) }))}
          >
            <Trash2 size={14} /> Remove {pastOverrides} past date{pastOverrides > 1 ? 's' : ''}
          </button>
        )}
      </div>
      <div className="rd-card">
        <p className="rd-hint" style={{ marginBottom: 12 }}>
          Close a date (holiday, day off) or give it its own hours. It replaces the weekly hours of that day, for the
          countries and cities set to “Every open day”. Today:{' '}
          {todayHours.length ? `${todayHours[0]} – last start ${todayHours[todayHours.length - 1]}` : 'closed'}.
        </p>
        <div className="sch-add-date" style={{ marginBottom: s.overrides.length ? 8 : 0 }}>
          <input
            type="date"
            min={today}
            className="rd-input"
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
            aria-label="Date"
          />
          <button type="button" className="rd-btn rd-btn--ghost" onClick={addDate} disabled={!newDate}>
            <Plus size={16} /> Add date
          </button>
        </div>
        {s.overrides.length > 0 && (
          <ul className="sch-datelist" style={{ maxHeight: 'none' }}>
            {s.overrides.map((o) => (
              <li key={o.date} style={{ opacity: o.date < today ? 0.5 : 1 }}>
                <span className="sch-datelist__date">{longDate(o.date)}</span>
                <select
                  className="rd-input rd-input--sm"
                  style={{ width: 'auto' }}
                  value={o.closed ? 'closed' : 'open'}
                  onChange={(e) => setOverride(o.date, { closed: e.target.value === 'closed' })}
                  aria-label="Open or closed"
                >
                  <option value="open">Open — custom hours</option>
                  <option value="closed">Closed all day</option>
                </select>
                {!o.closed && <HoursPicker from={o.from} until={o.until} onChange={(p) => setOverride(o.date, p)} />}
                <input
                  className="rd-input rd-input--sm"
                  style={{ width: 'auto', flex: '1 1 160px' }}
                  placeholder="Note (optional)"
                  value={o.note || ''}
                  onChange={(e) => setOverride(o.date, { note: e.target.value })}
                />
                <button
                  type="button"
                  className="rd-btn rd-btn--quiet rd-btn--sm rd-btn--icon"
                  aria-label={`Remove ${longDate(o.date)}`}
                  title="Remove this date"
                  onClick={() => update((p) => ({ ...p, overrides: p.overrides.filter((x) => x.date !== o.date) }))}
                >
                  <X size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ---------------------------------------------------- upcoming */}
      <div className="rd-section">
        <span>Upcoming appointments · {orders === null ? '…' : upcoming.length}</span>
        <a href="/reservation" className="rd-btn rd-btn--ghost rd-btn--sm">
          <CalendarDays size={14} /> Open the calendar
        </a>
      </div>
      <div className="rd-table-wrap">
        <table className="rd-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Time</th>
              <th>Location</th>
              <th>Client</th>
              <th>Reference</th>
            </tr>
          </thead>
          <tbody>
            {orders === null ? (
              <tr>
                <td colSpan={5} className="rd-empty">
                  Loading…
                </td>
              </tr>
            ) : upcoming.length === 0 ? (
              <tr>
                <td colSpan={5} className="rd-empty">
                  No upcoming appointments.
                </td>
              </tr>
            ) : (
              upcoming.map((o) => (
                <tr key={o.id}>
                  <td className="is-nowrap">{longDate(o.date)}</td>
                  <td>{o.hour}</td>
                  <td>
                    {o.city}
                    <span className="rd-cell-sub">{o.country}</span>
                  </td>
                  <td>
                    <span className="rd-cell-title">{o.name}</span>
                    {o.clientCountry ? <span className="rd-cell-sub">from {o.clientCountry}</span> : null}
                  </td>
                  <td className="is-muted">{o.reference || '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
