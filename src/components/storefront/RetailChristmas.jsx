import React, { useId } from 'react';
import './retailChristmas.css';

function PineRibbon() {
  return <svg className="retail-christmas-pine" viewBox="0 0 180 110" aria-hidden="true" focusable="false">
    <g fill="none" stroke="#426445" strokeWidth="2" strokeLinecap="round">
      <path d="M0 4 155 55M5 0 45 98M8 5 102 10" />
      {Array.from({ length: 10 }, (_, i) => <g key={i} transform={`translate(${i * 13} ${i * 4})`}>
        <path d="m7 9 2-16m0 18 20-14m-17 17 17 9m-20-9 4 20" />
      </g>)}
      <path d="m20 27-16 4m19 5 18-8m-15 18-19 1m24 8 18-9m-13 19-18 2m22 8 17-12m-14 23-16 3" />
    </g>
    <g fill="#b40c23" stroke="#e24c51" strokeWidth="1">
      <path d="M40 33Q7 5 10 38Q13 65 43 43Z" /><path d="M44 33Q77 2 78 35Q77 63 45 43Z" />
      <path d="m40 42-8 48-11-12-13 4 28-44m11 2 23 41-15-2-6 12-8-44" />
      <rect x="36" y="29" width="13" height="19" rx="5" />
    </g>
  </svg>;
}

export function ChristmasTitle({ children }) {
  const id = useId().replaceAll(':', '');
  return <span className="retail-christmas-title">{children}
    <svg className="retail-christmas-hangers" viewBox="0 0 180 28" aria-hidden="true" focusable="false">
      <defs><radialGradient id={`gold-${id}`} cx="32%" cy="25%"><stop stopColor="#fff0b8" /><stop offset=".6" stopColor="#d3a646" /><stop offset="1" stopColor="#9c6b1d" /></radialGradient></defs>
      <g stroke="#b48b37" strokeWidth=".8"><path d="M10 0v12M50 0v17M92 0v9M136 0v17M174 0v9" /></g>
      <g fill={`url(#gold-${id})`}><path d="m10 10 2 5 6 1-4 4 1 6-5-3-5 3 1-6-4-4 6-1Z" /><circle cx="92" cy="15" r="6" /><path d="m174 7 2 5 4 1-3 3 1 5-4-2-4 2 1-5-3-3 4-1Z" /></g>
      <g fill="#c51d32"><circle cx="50" cy="22" r="5" /><circle cx="136" cy="22" r="5" /></g>
      <g fill="#fff" opacity=".55"><circle cx="48.5" cy="20.5" r="1.1" /><circle cx="134.5" cy="20.5" r="1.1" /></g>
    </svg>
  </span>;
}

export function ChristmasHero({ onBrowse }) {
  return <section className="retail-christmas-hero" aria-labelledby="christmas-hero-title">
    <img className="retail-christmas-hero-image" src="/tienda/editorial/navidad-san-martin.webp"
      srcSet="/tienda/editorial/navidad-san-martin-small.webp 768w, /tienda/editorial/navidad-san-martin.webp 1536w"
      sizes="(max-width: 640px) 100vw, 1200px" width="1536" height="1024" alt="" aria-hidden="true" decoding="async" fetchpriority="high" />
    <PineRibbon />
    <div className="retail-christmas-hero-copy">
      <span className="retail-christmas-eyebrow">NAVIDAD SAN MARTÍN</span>
      <h2 id="christmas-hero-title">La Navidad<br />se sirve en casa.</h2>
      <button type="button" onClick={onBrowse}>Ver Menú Navideño <span aria-hidden="true">→</span></button>
    </div>
  </section>;
}
