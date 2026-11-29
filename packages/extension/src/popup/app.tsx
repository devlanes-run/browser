import { type Lane, PROTOCOL_VERSION } from '@devlanes/protocol';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { findRoute } from '../lanes';
import { Mark } from '../mark';
import { findLane, type LaneAt, openingLane } from '../services';
import { CONNECTING, type Snapshot, type Status } from '../state';
import type { Bridge } from './bridge';
import { Cross, LaneView } from './lane';
import { LaneList } from './list';
import { LoginSettings } from './settings';
import type { ShapeName } from './words';

/** The store listing, where the protocol mismatch text sends people for a newer extension. */
const STORE_LISTING =
  'https://chromewebstore.google.com/detail/devlanes/konofbnhgejkgkonkleipkkpkphbfgee';

/** The short word and the shape of each status, for the header. */
const STATUS: Record<Status['state'], { word: string; shape: ShapeName }> = {
  connecting: { word: 'Connecting', shape: 'busy' },
  running: { word: 'Running', shape: 'ok' },
  daemon_stopped: { word: 'Daemon stopped', shape: 'idle' },
  outdated: { word: 'Daemon outdated', shape: 'warn' },
  not_installed: { word: 'Not set up', shape: 'warn' },
  not_allowed: { word: 'Not allowed', shape: 'warn' },
  protocol_mismatch: { word: 'Incompatible', shape: 'fail' },
  host_failed: { word: 'Not connected', shape: 'fail' }
};

/** Shell commands inside a sentence, in the mono font. */
function Cmd({ children }: { children: ComponentChildren }) {
  return <code>{children}</code>;
}

/**
 * What's wrong with the connection and what to do, or nothing while it works.
 * Known states get the popup's own sentence, with commands in mono, so the
 * daemon's plain-text message is never shown for them.
 */
function StatusLine({ status, bridge }: { status: Status; bridge: Bridge }) {
  switch (status.state) {
    case 'connecting':
    case 'running':
      return null;
    case 'daemon_stopped':
      return (
        <p class="line warn">
          devlanes isn't running. Run <Cmd>devlanes</Cmd> in a terminal.
        </p>
      );
    case 'outdated':
      return (
        <p class="line warn">
          The devlanes daemon is too old for this extension. Restart the daemon with{' '}
          <Cmd>devlanes daemon restart</Cmd>.
        </p>
      );
    case 'not_installed':
      return (
        <p class="line warn">
          devlanes isn't set up for this browser. Run <Cmd>devlanes setup</Cmd>, then reopen this
          popup.
        </p>
      );
    case 'not_allowed':
      return (
        <p class="line warn">
          This version of devlanes doesn't allow this extension. Update devlanes, run{' '}
          <Cmd>devlanes setup</Cmd>, then reopen this popup.
        </p>
      );
    case 'protocol_mismatch':
      return Math.max(...status.supported) > PROTOCOL_VERSION ? (
        <p class="line danger">
          This version of devlanes is newer than the extension. Update the extension from{' '}
          <a
            class="lk"
            href={STORE_LISTING}
            onClick={(event) => {
              event.preventDefault();
              bridge.open(STORE_LISTING);
            }}
          >
            the Chrome Web Store
          </a>
          , then reopen this popup.
        </p>
      ) : (
        <p class="line danger">
          This extension needs a newer devlanes. Update devlanes, then reopen this popup.
        </p>
      );
    case 'host_failed':
      // The browser's reason names causes the sentence can't, such as an allowed_origins mismatch.
      return (
        <div class="line">
          <p class="danger">
            The extension lost its connection to devlanes. It tries again by itself. If it keeps
            failing, run <Cmd>devlanes doctor</Cmd>.
          </p>
          <p class="meta">{status.detail}</p>
        </div>
      );
  }
}

/** The popup: the header, then the lanes or the login settings. */
export function App({ bridge }: { bridge: Bridge }) {
  // The first paint never waits for the background: it shows "Connecting" until a snapshot comes.
  const [snapshot, setSnapshot] = useState<Snapshot>(CONNECTING);
  const [settings, setSettings] = useState(false);

  useEffect(() => bridge.watch(setSnapshot), [bridge]);

  const head = STATUS[snapshot.status.state];

  return (
    <main>
      <header class="top">
        <Mark />
        <span class="brand">devlanes</span>
        {snapshot.devlanes && <span class="ver">{snapshot.devlanes}</span>}
        <span class="end" role="status">
          <span class={`st ${head.shape}`} aria-hidden="true" />
          <span>{head.word}</span>
        </span>
        <button
          type="button"
          class="x gear"
          aria-label="Login settings"
          title="Login settings"
          aria-pressed={settings}
          onClick={() => setSettings(!settings)}
        >
          <Sliders />
        </button>
      </header>
      {settings ? <LoginSettings bridge={bridge} /> : <Lanes snapshot={snapshot} bridge={bridge} />}
    </main>
  );
}

/** The settings icon: two sliders. */
function Sliders() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M2 5h12M2 11h12" />
      <circle cx="10" cy="5" r="1.8" />
      <circle cx="6" cy="11" r="1.8" />
    </svg>
  );
}

/** The props of {@link Lanes}. */
interface LanesProps {
  snapshot: Snapshot;
  bridge: Bridge;
}

/**
 * The connection, notices, then the lane the current tab is on or the list of
 * every lane.
 */
function Lanes({ snapshot, bridge }: LanesProps) {
  // `undefined` until the browser answered, so the list never flashes before the tab's lane.
  const [page, setPage] = useState<URL | null | undefined>();
  // The lane picked in the popup, `null` for the list, or `undefined` to open by the rule.
  const [pick, setPick] = useState<string | null | undefined>();
  const body = useRef<HTMLDivElement>(null);
  // What takes the focus after the view the user asked for renders.
  const focus = useRef<string | undefined>(undefined);
  useEffect(() => {
    // A failed tab query, even one that throws before it returns a promise, still opens
    // the popup on the list.
    Promise.resolve()
      .then(() => bridge.currentPage())
      .then(
        (url) => setPage(url && URL.canParse(url) ? new URL(url) : null),
        (error) => {
          console.error(error);
          setPage(null);
        }
      );
  }, [bridge]);
  // An effect of an earlier render can still be waiting when the user picks, so the
  // target only clears once it exists.
  useEffect(() => {
    const target = focus.current && body.current?.querySelector<HTMLElement>(focus.current);
    if (target) {
      target.focus();
      focus.current = undefined;
    }
  }, [pick]);

  const { status, view, notices } = snapshot;
  const live = status.state === 'running';
  const stale = !live && status.state !== 'connecting' && (view?.projects.length ?? 0) > 0;
  const at = view && page ? findRoute(view, page.hostname) : undefined;
  const lanes = view?.projects.reduce((sum, project) => sum + project.lanes.length, 0) ?? 0;
  const ready = view !== undefined && page !== undefined;
  const ruled = ready && pick === undefined ? openingLane(view, at) : undefined;
  // The lane the rule chose stays, so a later view with a second lane, or without the
  // tab's route, doesn't swap the lane view for the list. Only a lane that's gone does.
  let shown: LaneAt | undefined;
  if (view && page !== undefined && pick !== null) {
    shown = pick === undefined ? ruled : findLane(view, pick);
  }
  const gone = ready && typeof pick === 'string' && shown === undefined ? pick : undefined;
  // Effects run after the paint, so a click can pick a lane before this runs. The updates
  // only change the pick they were computed from, so they never undo that click. Only a lane
  // gets pinned: while the rule gives the list, a later view can still open the tab's lane.
  useEffect(() => {
    if (ruled) {
      const chosen = ruled.lane.ref;
      setPick((current) => (current === undefined ? chosen : current));
    } else if (gone !== undefined) {
      // The lane view goes away under the focus, so it moves to the list, unless it was
      // somewhere else such as the header.
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        body.current?.querySelector('.lane')?.contains(active)
      ) {
        focus.current = '.list .row';
      }
      // The list stays when the lane comes back, so it doesn't swap under the user either.
      setPick((current) => (current === gone ? null : current));
    }
  }, [ruled?.lane.ref, gone]);

  /** Opens the lane view of `lane`, with the focus on its name. */
  const open = (lane: Lane) => {
    focus.current = '.lane .title';
    setPick(lane.ref);
  };

  /** Goes to the lane list, with the focus on the row of the lane it came from. */
  const back = (from: Lane) => {
    focus.current = `.row[data-ref="${CSS.escape(from.ref)}"]`;
    setPick(null);
  };

  return (
    <div ref={body}>
      <StatusLine status={status} bridge={bridge} />
      {notices.length > 0 && (
        <ul class="notices">
          {notices.map(({ id, notice }) => (
            <li key={id} class="notice">
              <p>{notice.message}</p>
              <button
                type="button"
                class="x"
                aria-label="Dismiss notice"
                onClick={() => bridge.dismiss(id)}
              >
                <Cross />
              </button>
            </li>
          ))}
        </ul>
      )}
      {view && view.projects.length === 0 && (
        <p class="line">
          devlanes has no projects yet. Run <Cmd>devlanes start</Cmd> in a project to add one.
        </p>
      )}
      {stale && (
        <p class="line sec">
          {status.state === 'daemon_stopped'
            ? 'These lanes are from before devlanes stopped.'
            : 'These lanes may be out of date.'}
        </p>
      )}
      {view && page !== undefined && shown && (
        <LaneView
          key={shown.lane.ref}
          bridge={bridge}
          lane={shown.lane}
          siblings={shown.project.lanes.filter((other) => other !== shown.lane)}
          here={at && page && at.lane === shown.lane ? { at, page } : undefined}
          live={live}
          onBack={lanes > 1 ? () => back(shown.lane) : undefined}
        />
      )}
      {view && page !== undefined && !shown && view.projects.length > 0 && (
        <LaneList view={view} tab={at} onPick={open} />
      )}
    </div>
  );
}
