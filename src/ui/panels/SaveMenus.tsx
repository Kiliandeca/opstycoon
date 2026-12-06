import { useRef, useState, type ChangeEvent } from 'react';
import { parseSave } from '../../sim';
import { addSlot, defaultSaveName, deleteSlot, fileNameFor, listSlots, type SaveSlot } from '../saves';
import { useSimulation } from '../simulation/hooks';
import { Dropdown } from './Dropdown';
import styles from './SaveMenus.module.css';

type Status = { readonly tone: 'ok' | 'error'; readonly text: string } | null;

/** Export and Import menus in the top bar (D028). */
export function SaveMenus() {
  return (
    <div className={styles.group}>
      <Dropdown label="Export">{() => <ExportPanel />}</Dropdown>
      <Dropdown label="Import">{(close) => <ImportPanel onLoaded={close} />}</Dropdown>
    </div>
  );
}

/** Three ways out: clipboard, a named save in this browser, a downloaded file. */
function ExportPanel() {
  const simulation = useSimulation();
  const [name, setName] = useState(() => defaultSaveName(simulation.getState()));
  const [status, setStatus] = useState<Status>(null);
  const saveText = () => JSON.stringify(simulation.save());

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(saveText());
      setStatus({ tone: 'ok', text: 'Copied to the clipboard.' });
    } catch {
      setStatus({ tone: 'error', text: 'The browser refused clipboard access.' });
    }
  };

  const storeInBrowser = () => {
    const result = addSlot(name, simulation.save());
    setStatus(
      result.ok
        ? { tone: 'ok', text: `Saved as "${name.trim() || 'Untitled save'}".` }
        : { tone: 'error', text: result.error },
    );
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([saveText()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileNameFor(name);
    link.click();
    URL.revokeObjectURL(url);
    setStatus({ tone: 'ok', text: `Downloaded ${link.download}.` });
  };

  return (
    <>
      <h2 className={styles.heading}>Export the world</h2>
      <label className={styles.field}>
        <span className={styles.label}>Name</span>
        <input
          className={styles.input}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={() => void copy()}>
          Copy to clipboard
        </button>
        <button type="button" className={styles.button} onClick={storeInBrowser}>
          Save in browser
        </button>
        <button type="button" className={styles.button} onClick={download}>
          Download file
        </button>
      </div>
      <StatusLine status={status} />
    </>
  );
}

/** Three ways in, mirroring Export: a save from this browser, pasted text, an uploaded file. */
function ImportPanel({ onLoaded }: { onLoaded: () => void }) {
  const simulation = useSimulation();
  const [slots, setSlots] = useState<SaveSlot[]>(listSlots);
  const [pasted, setPasted] = useState('');
  const [status, setStatus] = useState<Status>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = (text: string) => {
    const parsed = parseSave(text);
    if (!parsed.ok) {
      setStatus({ tone: 'error', text: parsed.error });
      return;
    }
    simulation.dispatch({ type: 'loadSave', save: parsed.save });
    onLoaded();
  };

  const remove = (id: string) => {
    const result = deleteSlot(id);
    if (!result.ok) setStatus({ tone: 'error', text: result.error });
    setSlots(listSlots());
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) load(await file.text());
  };

  return (
    <>
      <h2 className={styles.heading}>Saved in this browser</h2>
      {slots.length === 0 ? (
        <p className={styles.muted}>No saves yet. Use Export → Save in browser.</p>
      ) : (
        <ul className={styles.slots}>
          {slots.map((slot) => (
            <li key={slot.id} className={styles.slot}>
              <span className={styles.slotName} title={slot.name}>
                {slot.name}
              </span>
              <button type="button" className={styles.button} onClick={() => load(slot.text)}>
                Load
              </button>
              <button
                type="button"
                className={styles.remove}
                aria-label={`Delete save ${slot.name}`}
                title="Delete this save"
                onClick={() => remove(slot.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <h2 className={styles.heading}>Paste a save</h2>
      <textarea
        className={styles.textarea}
        value={pasted}
        placeholder="Paste the text copied with Export → Copy to clipboard"
        spellCheck={false}
        onChange={(event) => setPasted(event.currentTarget.value)}
      />
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.button}
          disabled={!pasted.trim()}
          onClick={() => load(pasted)}
        >
          Load pasted save
        </button>
        <button type="button" className={styles.button} onClick={() => fileRef.current?.click()}>
          Upload file…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => void upload(event)}
        />
      </div>
      <p className={styles.muted}>Loading replaces the current world.</p>
      <StatusLine status={status} />
    </>
  );
}

function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <p className={status.tone === 'ok' ? styles.ok : styles.error} role="status">
      {status.text}
    </p>
  );
}
