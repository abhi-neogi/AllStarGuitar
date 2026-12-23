import { patternBars, slotLabel, slotsPerBar, slotsPerBeat, type Stroke, type StrumPattern } from '@asg/core';

function Arrow({ stroke }: { stroke: Stroke }) {
  if (stroke.kind === 'rest') {
    return (
      <svg viewBox="0 0 12 28" width={12} height={28} aria-label="rest">
        <circle cx={6} cy={14} r={1.6} className="rest-dot" />
      </svg>
    );
  }
  const down = stroke.kind === 'down';
  const w = stroke.accent ? 2.4 : 1.6;
  return (
    <svg viewBox="0 0 12 28" width={12} height={28} aria-label={`${stroke.kind}${stroke.muted ? ' muted' : ''}${stroke.accent ? ' accent' : ''}`}>
      {down ? (
        <>
          <line x1={6} y1={2} x2={6} y2={22} strokeWidth={w} className="arrow-line" />
          <path d="M1.5 19 L6 26 L10.5 19 Z" className="arrow-head" />
        </>
      ) : (
        <>
          <line x1={6} y1={6} x2={6} y2={26} strokeWidth={w} className="arrow-line" />
          <path d="M1.5 9 L6 2 L10.5 9 Z" className="arrow-head" />
        </>
      )}
      {stroke.muted && (
        <path d="M2 10 L10 18 M10 10 L2 18" className="mute-x" strokeWidth={1.8} />
      )}
    </svg>
  );
}

interface Props {
  pattern: StrumPattern;
  activeSlot?: number | null;
  activeBar?: number | null;
  editing?: boolean;
  onSlotClick?: (index: number) => void;
}

/** Arrows with "1 & 2 &" counts and a bracket under each beat. Multi-bar patterns wrap per bar. */
export function StrumPatternView({ pattern, activeSlot, activeBar, editing, onSlotClick }: Props) {
  const perBar = slotsPerBar(pattern);
  const perBeat = slotsPerBeat(pattern);
  const bars = patternBars(pattern);
  const activeIndex =
    activeSlot !== null && activeSlot !== undefined && activeBar !== null && activeBar !== undefined && activeBar >= 0
      ? (activeBar % bars) * perBar + activeSlot
      : -1;
  return (
    <div className={`strum-view${editing ? ' editing' : ''}${perBeat > 2 ? ' dense' : ''}`}>
      {Array.from({ length: bars }, (_, b) => (
        <div className="strum-bar" key={b}>
          {bars > 1 && <span className="bar-num">Bar {b + 1}</span>}
          <div className="strum-beats">
            {Array.from({ length: pattern.beatsPerBar }, (_, beat) => (
              <div className="strum-beat" key={beat}>
                <div className="strum-slots">
                  {Array.from({ length: perBeat }, (_, k) => {
                    const index = b * perBar + beat * perBeat + k;
                    const stroke = pattern.strokes[index] ?? { kind: 'rest' as const };
                    const Tag = editing ? 'button' : 'div';
                    return (
                      <Tag
                        key={k}
                        className={`strum-slot${index === activeIndex ? ' active' : ''}${stroke.accent ? ' accent' : ''}`}
                        onClick={editing ? () => onSlotClick?.(index) : undefined}
                        type={editing ? 'button' : undefined}
                        title={editing ? 'Click to change' : undefined}
                      >
                        <Arrow stroke={stroke} />
                        <span className="slot-label">{slotLabel(pattern, beat * perBeat + k)}</span>
                      </Tag>
                    );
                  })}
                </div>
                <div className="beat-bracket" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
