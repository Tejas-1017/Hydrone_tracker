import { cn } from '@/lib/utils';

const SHADES = [
  'from-brand-3 to-brand-2',
  'from-brand-4 to-brand-3',
  'from-brand-2 to-brand-1',
  'from-brand-5/80 to-brand-4',
];

const initials = (name = '?') =>
  name
    .split(/\s+/)
    .map((part) => part.match(/\p{L}/u)?.[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

const shadeOf = (name = '') =>
  SHADES[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % SHADES.length];

/** A round person badge: initials on one of the brand blues. */
export function Avatar({ name, className }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-sm font-bold text-white shadow-md shadow-black/15 ring-1 ring-edge',
        shadeOf(name),
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
