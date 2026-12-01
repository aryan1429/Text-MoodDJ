import { safeHttpUrl } from '../lib/text';
import { ChevronIcon } from './Icons';

type Props = {
  url: string | null;
  moodLabel: string;
  open: boolean;
  onToggle: () => void;
};

/** Collapsed by default; the GIF only loads once the disclosure is opened. */
export default function MoodGif({ url, moodLabel, open, onToggle }: Props) {
  const src = safeHttpUrl(url);
  if (!src) return null;
  return (
    <div>
      <button
        type="button"
        className="btn btn-text -ml-2 text-muted"
        aria-expanded={open}
        aria-controls="mood-gif"
        onClick={onToggle}
      >
        <ChevronIcon size={16} className={`transition-transform duration-base ${open ? 'rotate-180' : ''}`} />
        {open ? 'Hide mood GIF' : 'Show mood GIF'}
      </button>
      <div id="mood-gif" hidden={!open}>
        {open && (
          <figure className="mt-2">
            <img
              src={src}
              alt={`Reaction GIF for ${moodLabel} from GIPHY`}
              loading="lazy"
              decoding="async"
              className="mx-auto max-h-[280px] w-auto max-w-full rounded-md"
            />
            <figcaption className="meta mt-2 text-center">via GIPHY</figcaption>
          </figure>
        )}
      </div>
    </div>
  );
}
