// The kolam swara wheel: twelve pulli dots (swarasthanas), arohanam looping outside in gold,
// avarohanam looping inside in peacock. Vakra ragas show their twists as crossings.
import { useMemo } from 'react';
import type { Raga } from '../theory/ragas';
import { labelFor } from '../theory/ragas';
import { swaraText } from '../theory/swaras';
import { useStore } from '../state/store';

const C = 120;
const R = 84;

function ang(pc: number) {
  return ((-90 + pc * 30) * Math.PI) / 180;
}
function pt(pc: number, r: number): [number, number] {
  const a = ang(pc);
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
}
function angPt(a: number, r: number): [number, number] {
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
}

function pathFor(seq: number[], outward: boolean): string {
  let d = '';
  for (let i = 0; i < seq.length - 1; i++) {
    const a = seq[i];
    const b = seq[i + 1];
    const pa = ((a % 12) + 12) % 12;
    const pb = ((b % 12) + 12) % 12;
    const [x0, y0] = pt(pa, R);
    const [x1, y1] = pt(pb, R);
    const steps = b - a; // semitones moved (negative = down)
    const mid = ang(pa) + ((steps * 30) / 2) * (Math.PI / 180);
    const vakra = outward ? steps < 0 : steps > 0;
    const span = Math.abs(steps);
    const rc = outward ? R + 22 + span * 3 + (vakra ? 18 : 0) : R - 26 - span * 4 - (vakra ? 14 : 0);
    const [cx, cy] = angPt(mid, rc);
    if (i === 0) d += `M${x0.toFixed(1)} ${y0.toFixed(1)}`;
    d += ` Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

export function Kolam({ raga, profile, active, labels = true, animate = true, center }: { raga: Raga; profile?: number[]; active?: number | null; labels?: boolean; animate?: boolean; center?: string }) {
  const script = useStore((s) => s.settings.script);
  const aroD = useMemo(() => pathFor(raga.aro, true), [raga]);
  const avD = useMemo(() => pathFor(raga.avaro, false), [raga]);
  const notes = new Set(raga.notes);
  return (
    <svg viewBox="0 0 240 240" className="kolam" role="img" aria-label={`${raga.name} swara wheel`}>
      {profile && profile.map((v, pc) => {
        if (v <= 0.02) return null;
        const [x0, y0] = pt(pc, 20);
        const [x1, y1] = pt(pc, 20 + 52 * Math.min(1, v));
        return <line key={'p' + pc} x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--rose)" strokeOpacity={0.32} strokeWidth={11} strokeLinecap="round" />;
      })}
      <circle cx={C} cy={C} r={R} fill="none" stroke="var(--line)" strokeWidth={1} strokeDasharray="2 5" />
      <path d={aroD} fill="none" stroke="var(--gold)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" className={animate ? 'kolam-path' : undefined} style={{ ['--len' as string]: 1400 }} />
      <path d={avD} fill="none" stroke="var(--teal)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" className={animate ? 'kolam-path' : undefined} style={{ ['--len' as string]: 1400, animationDelay: '0.35s' }} />
      {Array.from({ length: 12 }, (_, pc) => {
        const [x, y] = pt(pc, R);
        const on = notes.has(pc);
        const sa = pc === 0;
        return (
          <g key={pc}>
            {active === pc && <circle cx={x} cy={y} r={14} fill="var(--rose)" fillOpacity={0.25} />}
            {on ? (
              <>
                <circle cx={x} cy={y} r={sa ? 8.5 : 7} fill={sa ? 'var(--gold)' : 'var(--teal)'} />
                <circle cx={x} cy={y} r={2.2} fill="var(--bg)" />
              </>
            ) : (
              <circle cx={x} cy={y} r={2.6} fill="var(--ink2)" fillOpacity={0.45} />
            )}
          </g>
        );
      })}
      {labels && Array.from({ length: 12 }, (_, pc) => {
        if (!notes.has(pc)) return null;
        const [x, y] = pt(pc, R + 21);
        return (
          <text key={'l' + pc} x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={13} fontWeight={700} fill="var(--ink)" style={{ fontFamily: 'var(--display)' }}>
            {swaraText(labelFor(raga, pc), script, true)}
          </text>
        );
      })}
      {center && !profile && (
        <text x={C} y={C} textAnchor="middle" dominantBaseline="central" fontSize={12} fill="var(--ink2)">{center}</text>
      )}
    </svg>
  );
}

export function KolamMini({ raga, size = 48 }: { raga: Raga; size?: number }) {
  const aroD = useMemo(() => pathFor(raga.aro, true), [raga]);
  const avD = useMemo(() => pathFor(raga.avaro, false), [raga]);
  const notes = new Set(raga.notes);
  return (
    <svg viewBox="0 0 240 240" width={size} height={size} aria-hidden="true" style={{ flex: 'none' }}>
      <path d={aroD} fill="none" stroke="var(--gold)" strokeWidth={9} strokeLinecap="round" />
      <path d={avD} fill="none" stroke="var(--teal)" strokeWidth={9} strokeLinecap="round" />
      {Array.from({ length: 12 }, (_, pc) => {
        const [x, y] = pt(pc, R);
        return notes.has(pc) ? <circle key={pc} cx={x} cy={y} r={pc === 0 ? 17 : 13} fill={pc === 0 ? 'var(--gold)' : 'var(--teal)'} /> : <circle key={pc} cx={x} cy={y} r={6} fill="var(--ink2)" fillOpacity={0.4} />;
      })}
    </svg>
  );
}
