import { useEffect, useState, type FormEvent } from 'react';
import { cx } from '../classNames';
import { useMenuBackground } from '../displaySettings';
import { DisplaySettings } from '../panels/DisplaySettings';
import { deleteGame, listGames, type GameEntry } from '../saves';
import styles from './MainMenu.module.css';
import { MenuBackground } from './MenuBackground';
import { newGame, openGame, type OpenGame, type OpenResult } from './openGame';
import { playedAgo } from './playedAgo';

type Page = 'main' | 'new' | 'load' | 'settings';

/** The first screen (D205): the title and the entries, centered over a live game. */
export function MainMenu({ onOpen }: { readonly onOpen: (game: OpenGame) => void }) {
  const background = useMenuBackground();
  const [page, setPage] = useState<Page>('main');
  const [games, setGames] = useState<readonly GameEntry[]>(listGames);
  const [error, setError] = useState<string | null>(null);

  const go = (next: Page) => {
    setError(null);
    setPage(next);
  };
  const open = (result: OpenResult) => {
    if (result.ok) onOpen(result.game);
    else setError(result.error);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setError(null);
      setPage('main');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const last = games[0];
  return (
    <div className={styles.screen}>
      {background && <MenuBackground />}
      <main className={styles.menu}>
        <h1 className={styles.title}>Ops Tycoon</h1>
        {page === 'main' && (
          <nav className={styles.entries} aria-label="Main menu">
            {last && (
              <button
                type="button"
                className={cx(styles.entry, styles.main)}
                autoFocus
                onClick={() => open(openGame(last.id))}
              >
                Continue
                <span className={styles.detail}>{describe(last)}</span>
              </button>
            )}
            <button
              type="button"
              className={cx(styles.entry, !last && styles.main)}
              autoFocus={!last}
              onClick={() => go('new')}
            >
              New game
            </button>
            {last && (
              <button type="button" className={styles.entry} onClick={() => go('load')}>
                Load game
              </button>
            )}
            <button type="button" className={styles.entry} onClick={() => go('settings')}>
              Settings
            </button>
          </nav>
        )}
        {page === 'new' && <NewGame initialName={freeName(games)} onStart={(name) => open(newGame(name))} />}
        {page === 'load' && (
          <LoadGame
            games={games}
            onLoad={(id) => open(openGame(id))}
            onDelete={(id) => {
              const result = deleteGame(id);
              setError(result.ok ? null : result.error);
              const left = listGames();
              setGames(left);
              if (left.length === 0) go('main');
            }}
          />
        )}
        {page === 'settings' && (
          <section className={styles.panel} aria-label="Settings">
            <DisplaySettings />
          </section>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {page !== 'main' && (
          <button type="button" className={styles.back} onClick={() => go('main')}>
            ← Back
          </button>
        )}
      </main>
    </div>
  );
}

const describe = (game: GameEntry): string => `${game.name} · ${playedAgo(game.playedAt, new Date())}`;

/** "Game 3": the first number no game has. */
function freeName(games: readonly GameEntry[]): string {
  const taken = new Set(games.map((game) => game.name));
  let number = games.length + 1;
  while (taken.has(`Game ${number}`)) number++;
  return `Game ${number}`;
}

function NewGame({
  initialName,
  onStart,
}: {
  readonly initialName: string;
  readonly onStart: (name: string) => void;
}) {
  const [name, setName] = useState(initialName);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onStart(name.trim() || initialName);
  };
  return (
    <form className={styles.panel} onSubmit={submit}>
      <label className={styles.field}>
        Name of the game
        <input
          className={styles.input}
          value={name}
          maxLength={40}
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <button type="submit" className={cx(styles.entry, styles.main)}>
        Start
      </button>
    </form>
  );
}

function LoadGame({
  games,
  onLoad,
  onDelete,
}: {
  readonly games: readonly GameEntry[];
  readonly onLoad: (id: string) => void;
  readonly onDelete: (id: string) => void;
}) {
  /** The game whose deletion waits for a second click. */
  const [doomed, setDoomed] = useState<string | null>(null);
  return (
    <ul className={cx(styles.panel, styles.games)} aria-label="Your games">
      {games.map((game) => (
        <li key={game.id} className={styles.game}>
          {doomed === game.id ? (
            <>
              <span className={styles.question}>Delete {game.name} for good?</span>
              <button type="button" className={styles.danger} onClick={() => onDelete(game.id)}>
                Delete
              </button>
              <button type="button" className={styles.small} autoFocus onClick={() => setDoomed(null)}>
                Keep
              </button>
            </>
          ) : (
            <>
              <button type="button" className={styles.load} onClick={() => onLoad(game.id)}>
                <span className={styles.name}>{game.name}</span>
                <span className={styles.detail}>
                  {game.users.toLocaleString('en-US')} users · {playedAgo(game.playedAt, new Date())}
                </span>
              </button>
              <button
                type="button"
                className={styles.small}
                aria-label={`Delete ${game.name}`}
                title="Delete this game"
                onClick={() => setDoomed(game.id)}
              >
                ×
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
