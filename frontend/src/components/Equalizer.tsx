/** Five-bar equalizer: the app's only looping animation (static under reduced motion). */
export default function Equalizer({ className = '' }: { className?: string }) {
  return (
    <span className={`eq ${className}`} aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}
