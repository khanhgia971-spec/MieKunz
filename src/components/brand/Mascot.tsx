export function Mascot({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <ellipse cx="32" cy="38" rx="18" ry="16" fill="#ffb3cc" />
      <path d="M16 28c-2-12 8-18 12-8" fill="#ff8fb8" />
      <path d="M48 28c2-12-8-18-12-8" fill="#ff8fb8" />
      <path d="M18 22c-1-8 6-12 9-4" fill="#ffd1e3" />
      <path d="M46 22c1-8-6-12-9-4" fill="#ffd1e3" />
      <circle cx="25" cy="36" r="2.2" fill="#07080c" />
      <circle cx="39" cy="36" r="2.2" fill="#07080c" />
      <circle cx="25.7" cy="35.4" r="0.7" fill="#f7f8fb" />
      <circle cx="39.7" cy="35.4" r="0.7" fill="#f7f8fb" />
      <path d="M32 39c2 2 4 2 6 0" stroke="#c45d80" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      <ellipse cx="32" cy="42.5" rx="2.2" ry="1.4" fill="#ff6b9d" />
      <path d="M20 44c4 6 20 6 24 0" stroke="#e889ab" strokeWidth="1.2" fill="none" />
    </svg>
  );
}

export function LogoMark({ className = "text-2xl" }: { className?: string }) {
  return (
    <span className={`inline-flex items-baseline gap-0 ${className}`}>
      <span className="logo-mie text-paper">Mie</span>
      <span className="logo-kunz">Kunz</span>
    </span>
  );
}
