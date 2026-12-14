import React, { useMemo } from 'react';
import { code128BBars } from '../../services/code128.js';

// The customer code as a Code 128 B barcode, drawn as SVG, for the cashier's
// scanner. The same code is printed under it in text.
export default function GoldCode128({ value, height = 64 }) {
  const drawing = useMemo(() => {
    try {
      return code128BBars(value);
    } catch {
      return null;
    }
  }, [value]);
  if (!drawing) return null;
  const { bars, width } = drawing;
  return (
    <svg
      className="gold-inv-barcode"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Código de barras de ${value}`}
      shapeRendering="crispEdges"
    >
      <rect width={width} height={height} fill="#fff" />
      {bars.map(([x, barWidth]) => (
        <rect key={x} x={x} y="0" width={barWidth} height={height} fill="#000" />
      ))}
    </svg>
  );
}
