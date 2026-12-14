/*
 * Code 128, subset B, written for the Miembro Gold customer code. No
 * dependency. Subset B covers printable ASCII (32-127), which includes every
 * character of a store code such as "TV-0001M-K3PX".
 *
 * Each pattern lists the widths of bar, space, bar, space, bar, space in
 * modules (11 modules per symbol). The stop symbol has a 7th element: a final
 * 2-module bar (13 modules).
 */
export const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export const START_B = 104;
export const STOP = 106;
export const QUIET_ZONE = 10;

/** Symbol values for `text`: start B, data, checksum, stop. */
export function code128BValues(text) {
  const value = String(text ?? '');
  if (!value) throw new Error('Code 128: empty text');
  const data = [...value].map((char) => {
    const code = char.charCodeAt(0);
    if (code < 32 || code > 127) throw new Error(`Code 128 B cannot encode "${char}"`);
    return code - 32;
  });
  const checksum = data.reduce((sum, symbol, index) => sum + symbol * (index + 1), START_B) % 103;
  return [START_B, ...data, checksum, STOP];
}

/** Module string, "1" for bar and "0" for space, without quiet zones. */
export function code128BModules(text) {
  return code128BValues(text)
    .map((symbol) =>
      [...CODE128_PATTERNS[symbol]]
        .map((width, index) => (index % 2 === 0 ? '1' : '0').repeat(Number(width)))
        .join('')
    )
    .join('');
}

/** Bars as [x, width] in modules, offset by the quiet zone. */
export function code128BBars(text) {
  const modules = code128BModules(text);
  const bars = [];
  let start = -1;
  for (let index = 0; index <= modules.length; index += 1) {
    const isBar = modules[index] === '1';
    if (isBar && start < 0) start = index;
    if (!isBar && start >= 0) {
      bars.push([start + QUIET_ZONE, index - start]);
      start = -1;
    }
  }
  return { bars, width: modules.length + QUIET_ZONE * 2 };
}
