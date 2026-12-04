import React, { useMemo } from 'react';

/*
 * Decorative QR-shaped pattern for the preview only. It is NOT a real QR code
 * and encodes nothing: the real token and code generation are not built yet.
 */
const SIZE = 29;

const seeded = (seedText) => {
  let seed = 0;
  for (const char of seedText) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
};

const isFinder = (x, y) => {
  const inBox = (bx, by) => x >= bx && x < bx + 7 && y >= by && y < by + 7;
  return inBox(0, 0) || inBox(SIZE - 7, 0) || inBox(0, SIZE - 7);
};

const finderCell = (x, y) => {
  const local = (value, origin) => value - origin;
  const origins = [
    [0, 0],
    [SIZE - 7, 0],
    [0, SIZE - 7],
  ];
  for (const [ox, oy] of origins) {
    const lx = local(x, ox);
    const ly = local(y, oy);
    if (lx >= 0 && lx < 7 && ly >= 0 && ly < 7) {
      const ring = Math.min(lx, ly, 6 - lx, 6 - ly);
      return ring === 0 || ring >= 2;
    }
  }
  return false;
};

export default function QrPattern({ seed = 'preview', size = 240, label = 'Código QR de ejemplo' }) {
  const cells = useMemo(() => {
    const random = seeded(seed);
    const list = [];
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const separator =
          (x === 7 && y <= 7) || (y === 7 && x <= 7) ||
          (x === SIZE - 8 && y <= 7) || (y === 7 && x >= SIZE - 8) ||
          (x === 7 && y >= SIZE - 8) || (y === SIZE - 8 && x <= 7);
        let on;
        if (isFinder(x, y)) on = finderCell(x, y);
        else if (separator) on = false;
        else if (y === 6) on = x % 2 === 0;
        else if (x === 6) on = y % 2 === 0;
        else on = random() > 0.52;
        if (on) list.push([x, y]);
      }
    }
    return list;
  }, [seed]);

  return (
    <svg
      viewBox={`-2 -2 ${SIZE + 4} ${SIZE + 4}`}
      width={size}
      height={size}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      style={{ display: 'block', background: '#fff' }}
    >
      {cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#142c3c" />
      ))}
    </svg>
  );
}
