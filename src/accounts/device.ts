type Signs = ReadonlyArray<readonly [sign: RegExp, name: string]>;

/** In this order, because most browsers also claim to be Chrome or Safari. */
const BROWSERS: Signs = [
  [/Edg(?:e|A|iOS)?\//u, 'Edge'],
  [/OPR\/|Opera/u, 'Opera'],
  [/SamsungBrowser\//u, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//u, 'Firefox'],
  [/Chrome\/|CriOS\//u, 'Chrome'],
  [/Safari\//u, 'Safari'],
];
const SYSTEMS: Signs = [
  [/iPhone/u, 'iPhone'],
  [/iPad/u, 'iPad'],
  [/Android/u, 'Android'],
  [/Windows/u, 'Windows'],
  [/CrOS/u, 'ChromeOS'],
  [/Mac OS X/u, 'Mac'],
  [/Linux/u, 'Linux'],
];

/** "Chrome on Mac". Only this is stored, never what the browser really sent. */
export function deviceOf(request: Request): string {
  const agent = request.headers.get('user-agent') ?? '';
  const nameIn = (signs: Signs): string | undefined => signs.find(([sign]) => sign.test(agent))?.[1];
  const browser = nameIn(BROWSERS) ?? 'A browser';
  const system = nameIn(SYSTEMS);
  return system === undefined ? browser : `${browser} on ${system}`;
}
