import { cn } from '@/lib/utils';

const levels = [62, 87, 50, 75, 68];

export function LoginAnimation({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 480 300"
      className={cn('w-full text-sidebar-primary', className)}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="level" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#ffdc60" />
          <stop offset=".35" stopColor="currentColor" />
          <stop offset="1" stopColor="#c68404" />
        </linearGradient>
        <pattern id="ticks" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V8" stroke="white" opacity=".19" strokeWidth="2" />
        </pattern>
      </defs>
      {[0, 1, 2, 3].map(i => (
        <path key={i} d={`M0 ${30 + 64 * i}h480`} stroke="#fff" opacity=".17" strokeDasharray="3 6" />
      ))}
      {levels.map((level, index) => {
        const height = level * 2.56;
        return (
          <g key={index} transform={`translate(${16 + index * 96} 0)`}>
            <rect y="30" width="64" height="256" rx="8" fill="url(#ticks)" />
            <g className="login-column" style={{ animationDelay: `${index * 110}ms` }}>
              <rect y={286 - height} width="64" height={height} rx="8" fill="url(#level)" />
              <rect y="274" width="64" height="12" fill="#c68404" />
            </g>
            <text x="32" y={269 - height} textAnchor="middle" fill="white" fontSize="21" fontWeight="700"
              className="login-percentage hidden lg:block" style={{ animationDelay: `${index * 110 + 350}ms` }}>
              {level}%
            </text>
          </g>
        );
      })}
      <path d="M0 286h480" stroke="currentColor" strokeOpacity=".6" />
    </svg>
  );
}
