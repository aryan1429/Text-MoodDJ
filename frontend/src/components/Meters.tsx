import { profileWord, type ProfileAxis } from '../lib/moods';

const AXIS_LABEL: Record<ProfileAxis, string> = {
  energy: 'Energy',
  tempo: 'Tempo',
  brightness: 'Brightness',
};

export function ProfileMeter({ axis, value }: { axis: ProfileAxis; value: number }) {
  const word = profileWord(axis, value);
  const label = AXIS_LABEL[axis];
  return (
    <div className="max-w-[16rem]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted">{label}</span>
        <span className="text-sm font-medium text-fg" aria-hidden="true">
          {word}
        </span>
      </div>
      <div
        className="led mt-1.5"
        role="meter"
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={10}
        aria-valuenow={value}
        aria-valuetext={`${label}: ${word.toLowerCase()}, ${value} of 10`}
      >
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} data-on={i < value} />
        ))}
      </div>
    </div>
  );
}
