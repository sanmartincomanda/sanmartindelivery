import React, { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/*
 * A real, scannable QR code drawn as one SVG path. Error correction M, byte
 * mode, version chosen by length, 4-module quiet zone. qrcode-generator is
 * MIT licensed and has no dependencies.
 */
export const qrMatrix = (text) => {
  const code = qrcode(0, 'M');
  code.addData(String(text), 'Byte');
  code.make();
  const count = code.getModuleCount();
  const rows = [];
  for (let row = 0; row < count; row += 1) {
    const cells = [];
    for (let col = 0; col < count; col += 1) cells.push(code.isDark(row, col));
    rows.push(cells);
  }
  return rows;
};

const QUIET = 4;

export default function QrCode({ value, label }) {
  const { size, path } = useMemo(() => {
    const rows = qrMatrix(value);
    let d = '';
    rows.forEach((cells, row) => {
      let col = 0;
      while (col < cells.length) {
        if (!cells[col]) {
          col += 1;
          continue;
        }
        const start = col;
        while (col < cells.length && cells[col]) col += 1;
        d += `M${start + QUIET} ${row + QUIET}h${col - start}v1h-${col - start}z`;
      }
    });
    return { size: rows.length + QUIET * 2, path: d };
  }, [value]);

  return (
    <svg
      className="gp-qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
