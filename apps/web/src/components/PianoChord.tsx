import { midiToName, mod12, pianoVoicing } from '@asg/core';

const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
const BLACK_AFTER_WHITE: Record<number, number> = { 0: 1, 2: 3, 5: 6, 7: 8, 9: 10 };
const W = 11;
const H = 46;

/** Two-octave keyboard with the chord's right-hand notes highlighted and the bass note named. */
export function PianoChord({ name }: { name: string }) {
  const v = pianoVoicing(name);
  if (!v) return <div className="chord-missing">?</div>;
  const startOctaveC = Math.floor(Math.min(...v.right) / 12) * 12;
  const highlighted = new Set(v.right.map((n) => n - startOctaveC).filter((n) => n >= 0 && n < 24));
  const whites: { semis: number; i: number }[] = [];
  for (let o = 0; o < 2; o++) WHITE_PCS.forEach((pc) => whites.push({ semis: o * 12 + pc, i: whites.length }));
  const width = whites.length * W + 1;
  return (
    <svg className="chord-svg piano" viewBox={`0 0 ${width} ${H + 34}`} width={width} height={H + 34} role="img" aria-label={`${name} on piano`}>
      <text x={width / 2} y={14} className="chord-name" textAnchor="middle">{name}</text>
      <g transform="translate(0, 22)">
        {whites.map((k) => (
          <rect key={k.semis} x={k.i * W + 0.5} y={0} width={W} height={H} className={highlighted.has(k.semis) ? 'key white on' : 'key white'} />
        ))}
        {whites.map((k) => {
          const black = BLACK_AFTER_WHITE[mod12(k.semis)];
          if (black === undefined) return null;
          const semis = Math.floor(k.semis / 12) * 12 + black;
          return (
            <rect key={`b${semis}`} x={k.i * W + W * 0.68} y={0} width={W * 0.64} height={H * 0.6} className={highlighted.has(semis) ? 'key black on' : 'key black'} />
          );
        })}
      </g>
      <text x={width / 2} y={H + 33} className="piano-bass" textAnchor="middle">
        bass {midiToName(v.left[0]).replace(/\d+$/, '')}
      </text>
    </svg>
  );
}
