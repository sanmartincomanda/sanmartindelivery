import React, { useMemo } from 'react';
import { code128BBars } from './code128.js';

/*
 * Customer code as a Code 128 B barcode, drawn as SVG. The text under it is
 * the same code, for when the cashier types it instead of scanning.
 */
export default function Code128Barcode({ value, height = 56, label }) {
  const { bars, width } = useMemo(() => code128BBars(value), [value]);
  return (
    <svg
      className="gp-barcode"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label || `Código de barras de ${value}`}
      shapeRendering="crispEdges"
    >
      <rect width={width} height={height} fill="#fff" />
      {bars.map(([x, barWidth]) => (
        <rect key={x} x={x} y="0" width={barWidth} height={height} fill="#000" />
      ))}
    </svg>
  );
}
