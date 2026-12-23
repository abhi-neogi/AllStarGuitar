import type { Voicing } from '@asg/core';

interface Props {
  name: string;
  voicing: Voicing | undefined;
  strings: number;
  leftHanded?: boolean;
}

const SX = 13; // string spacing
const SY = 15; // fret spacing
const PAD_L = 12;
const PAD_R = 20;
const TOP = 34; // y of the nut

/** Chord box diagram: strings vertical, nut on top, finger numbers in dots, barres as bars. */
export function ChordDiagram({ name, voicing, strings, leftHanded }: Props) {
  const width = PAD_L + PAD_R + (strings - 1) * SX;
  if (!voicing) {
    return (
      <svg className="chord-svg" viewBox={`0 0 ${width} 110`} width={width} height={110} role="img" aria-label={`${name}: no shape found`}>
        <text x={width / 2 - 4} y={14} className="chord-name" textAnchor="middle">{name}</text>
        <text x={width / 2 - 4} y={64} className="chord-missing" textAnchor="middle">?</text>
      </svg>
    );
  }
  const fretted = voicing.frets.filter((f): f is number => f !== null && f > 0);
  const maxFret = fretted.length ? Math.max(...fretted) : 0;
  const rows = Math.max(4, maxFret - voicing.baseFret + 1);
  const height = TOP + rows * SY + 6;
  const x = (s: number) => PAD_L + (leftHanded ? strings - 1 - s : s) * SX;
  const y = (fret: number) => TOP + (fret - voicing.baseFret + 0.5) * SY;
  const barreStrings = new Set<number>();
  voicing.barres.forEach((b) => {
    for (let s = b.fromString; s <= b.toString; s++) if (voicing.frets[s] === b.fret) barreStrings.add(s);
  });
  const label = voicing.frets.map((f) => (f === null ? 'x' : f)).join(' ');

  return (
    <svg
      className="chord-svg"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={`${name} chord: ${label}`}
    >
      <text x={PAD_L + ((strings - 1) * SX) / 2} y={14} className="chord-name" textAnchor="middle">
        {name}
      </text>
      {/* open / muted markers */}
      {voicing.frets.map((f, s) =>
        f === 0 ? (
          <circle key={`o${s}`} cx={x(s)} cy={TOP - 8} r={3.2} className="open-dot" />
        ) : f === null ? (
          <text key={`x${s}`} x={x(s)} y={TOP - 4.5} className="mute-mark" textAnchor="middle">×</text>
        ) : null,
      )}
      {/* grid */}
      {Array.from({ length: rows + 1 }, (_, r) => (
        <line key={`f${r}`} x1={PAD_L} x2={PAD_L + (strings - 1) * SX} y1={TOP + r * SY} y2={TOP + r * SY} className="fret-line" />
      ))}
      {Array.from({ length: strings }, (_, s) => (
        <line key={`s${s}`} x1={x(s)} x2={x(s)} y1={TOP} y2={TOP + rows * SY} className="string-line" />
      ))}
      {voicing.baseFret === 1 ? (
        <rect x={PAD_L - 1} y={TOP - 3} width={(strings - 1) * SX + 2} height={3.5} className="nut" />
      ) : (
        <text x={PAD_L + (strings - 1) * SX + 7} y={TOP + SY * 0.5 + 4} className="base-fret">
          {voicing.baseFret}
        </text>
      )}
      {voicing.barres.map((b, i) => {
        const x1 = Math.min(x(b.fromString), x(b.toString));
        const x2 = Math.max(x(b.fromString), x(b.toString));
        return <rect key={`b${i}`} x={x1 - 5} y={y(b.fret) - 4.5} width={x2 - x1 + 10} height={9} rx={4.5} className="barre" />;
      })}
      {voicing.frets.map((f, s) =>
        f !== null && f > 0 && !barreStrings.has(s) ? (
          <g key={`d${s}`}>
            <circle cx={x(s)} cy={y(f)} r={5.6} className="finger-dot" />
            {voicing.fingers[s] > 0 && (
              <text x={x(s)} y={y(f) + 3} className="finger-num" textAnchor="middle">
                {voicing.fingers[s]}
              </text>
            )}
          </g>
        ) : null,
      )}
    </svg>
  );
}
