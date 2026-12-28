/** "12 min ago": when a game was last played, for the main menu. Empty when it isn't known. */
export function playedAgo(playedAt: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(playedAt).getTime()) / 60_000);
  if (Number.isNaN(minutes)) return 'played earlier';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
