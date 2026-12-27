export const formatRate = (perSecond: number): string => `${Math.round(perSecond)}/s`;

/** "2,000 users"; English grouping regardless of the browser locale, so the UI stays consistent. */
export const formatUsers = (users: number): string =>
  `${Math.floor(users).toLocaleString('en-US')} ${Math.floor(users) === 1 ? 'user' : 'users'}`;

export const formatPercent = (ratio: number | null): string =>
  ratio === null ? '–' : `${(ratio * 100).toFixed(ratio === 1 ? 0 : 1)}%`;

export const formatSeconds = (seconds: number): string => `${seconds.toFixed(1)}s`;

/** "8.0 MB", "1.25 GB": binary units, as `pg_size_pretty` and most ops tools print them. */
export function formatBytes(bytes: number): string {
  const units = ['bytes', 'kB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  if (unit === 0) return `${Math.round(value)} bytes`;
  return `${value.toFixed(value < 10 ? 2 : value < 100 ? 1 : 0)} ${units[unit]}`;
}
