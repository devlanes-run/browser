import type { Lane, Route, Source } from '@devlanes/protocol';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { mainSource, openUrl, pageIn, type RouteAt } from '../lanes';
import { hidden, type Service, services, splitHost } from '../services';
import type { UseMethod } from '../state';
import type { Bridge } from './bridge';
import { type Flow, placeOf, replyFlow } from './flow';
import { Chevron, SummaryText, summary } from './list';
import { shapeOf, skipWords, wordClass, words } from './words';

/** The props of {@link LaneView}. */
export interface LaneProps {
  bridge: Bridge;
  lane: Lane;
  /** The other lanes of the project, for "Open this page in". */
  siblings: Lane[];
  /** Set when the current tab is on a route of this lane. */
  here: { at: RouteAt; page: URL } | undefined;
  /** False while the daemon or the host is away, which disables the box switch. */
  live: boolean;
  /** Goes to the lane list. Absent when the view has no other lane to go to. */
  onBack: (() => void) | undefined;
}

/** The 8 px shape of a state. Hidden from screen readers, since a word next to it says the state. */
export function Shape({ state }: { state: string }) {
  return <span class={`st ${shapeOf(state)}`} aria-hidden="true" />;
}

/** A command on one line, with a button that copies it. */
function Command({ bridge, command }: { bridge: Bridge; command: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <li class="cmd">
      <span class="prompt" aria-hidden="true">
        $
      </span>
      <code>{command}</code>
      <button
        type="button"
        class="copy"
        aria-label={copied ? `Copied ${command}` : `Copy ${command}`}
        onClick={() => {
          bridge.copy(command).then(
            () => setCopied(true),
            (error) => console.error(error)
          );
        }}
      >
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </li>
  );
}

/** What to do about a lane nothing serves. */
function Unserved({ lane }: { lane: Lane }) {
  return lane.sources.some((source) => source.box === null) ? (
    <p class="line2 warn">
      Nothing serves {lane.ref}. Start it with <code>devlanes start --lane {lane.ref}</code>.
    </p>
  ) : (
    <p class="line2 warn">
      Nothing serves {lane.ref}. It comes back when a box that has it connects.
    </p>
  );
}

/**
 * A host as a link that opens `url` in a new tab. The part every host of the
 * lane shares is dimmed, so the label in front of it is what the eye reads.
 */
function HostLink({
  bridge,
  url,
  domain,
  current
}: {
  bridge: Bridge;
  url: URL;
  domain: string | null;
  /** True for the host the current tab is on. */
  current: boolean;
}) {
  const { label, rest } = splitHost(url.host, domain);
  const path = url.pathname !== '/' || url.search !== '' || url.hash !== '';
  return (
    <li class="host">
      <a
        class="hl"
        href={url.href}
        aria-current={current ? 'page' : undefined}
        title={path ? url.href : url.host}
        onClick={(event) => {
          event.preventDefault();
          bridge.open(url.href);
        }}
      >
        {label}
        {rest && <span class="dom">{rest}</span>}
      </a>
    </li>
  );
}

/**
 * The hosts a service row lists: its exact hosts, and the page's own host when
 * the tab is on one of its wildcard routes, since a wildcard has no page to open.
 */
function hostsOf(
  service: Service,
  here: LaneProps['here']
): { urls: { url: URL; current: boolean }[]; plain: Route[] } {
  const urls: { url: URL; current: boolean }[] = [];
  const plain: Route[] = [];
  const tab = here && service.routes.includes(here.at.route) ? here.at.route : undefined;
  if (tab?.host.startsWith('*.') && here) {
    urls.push({ url: new URL(here.page.origin), current: true });
  }
  for (const route of service.routes) {
    const url = openUrl(route);
    if (url) {
      urls.push({ url, current: route === tab });
    } else if (!route.host.startsWith('*.')) {
      // A URL the browser can't open in a tab, so the host shows without a link.
      plain.push(route);
    }
  }
  return { urls, plain };
}

/**
 * One row of the services table: state, name, hosts, and the state word unless
 * ready. Rows under the idle line leave their word to screen readers, since
 * the line already says they're idle.
 */
function ServiceRow({
  bridge,
  lane,
  service,
  here
}: {
  bridge: Bridge;
  lane: Lane;
  service: Service;
  here: LaneProps['here'];
}) {
  const { urls, plain } = hostsOf(service, here);
  const wild = service.routes.filter((route) => route.host.startsWith('*.'));
  const quiet = service.state === 'ready' || hidden(service);
  return (
    <li class={service.here ? 'svc here' : 'svc'} aria-current={service.here ? 'page' : undefined}>
      <Shape state={service.state} />
      <span class="name" title={service.name}>
        {service.name}
      </span>
      <ul class="hosts">
        {urls.map(({ url, current }) => (
          <HostLink
            key={url.href}
            bridge={bridge}
            url={url}
            domain={lane.domain}
            current={current}
          />
        ))}
        {plain.map((route) => (
          <li key={route.host} class="host sec" title={route.host}>
            {route.host}
          </li>
        ))}
        {urls.length === 0 &&
          plain.length === 0 &&
          wild.map((route) => (
            <li key={route.host} class="host wild" title={route.host}>
              {route.host}
            </li>
          ))}
      </ul>
      {quiet ? (
        <span class="hidden">{words(service.state)}</span>
      ) : (
        <span class={`word ${wordClass(service.state)}`}>{words(service.state)}</span>
      )}
    </li>
  );
}

/** The line for a lane with no service running, and what to do when that's on this machine. */
function NothingRuns({ lane }: { lane: Lane }) {
  return lane.served_by === null && mainSource(lane)?.state === 'idle' ? (
    <p class="line2 sec">
      Nothing runs on {lane.ref}. Start it with <code>devlanes start --lane {lane.ref}</code>.
    </p>
  ) : (
    <p class="line2 sec">Nothing runs on {lane.ref}.</p>
  );
}

/** The props of {@link ServiceList}. */
interface ServiceListProps {
  bridge: Bridge;
  lane: Lane;
  list: Service[];
  here: LaneProps['here'];
  label: string;
  id?: string;
}

/** Service rows on the table's column grid. */
function ServiceList({ bridge, lane, list, here, label, id }: ServiceListProps) {
  return (
    <ul id={id} class="svcs" aria-label={label}>
      {list.map((service) => (
        <ServiceRow key={service.name} bridge={bridge} lane={lane} service={service} here={here} />
      ))}
    </ul>
  );
}

/**
 * The services of a lane as a table, one row per service. Idle services hide
 * behind a row that shows them, so a lane with many routes stays short. The
 * running and the idle services are two lists on one grid, so their columns
 * line up across the row between them.
 */
function ServiceTable({
  bridge,
  lane,
  here
}: {
  bridge: Bridge;
  lane: Lane;
  here: LaneProps['here'];
}) {
  const [idleShown, setIdleShown] = useState(false);
  const idleId = useId();
  const all = services(lane, here?.at.route);
  const shown = all.filter((service) => !hidden(service));
  const idle = all.filter(hidden);
  const count = idle.length === 1 ? '1 idle service' : `${idle.length} idle services`;
  return (
    <>
      {shown.length === 0 && lane.served_by !== undefined && <NothingRuns lane={lane} />}
      {all.length > 0 && (
        <div class="services">
          {shown.length > 0 && (
            <ServiceList
              bridge={bridge}
              lane={lane}
              list={shown}
              here={here}
              label={`Services of ${lane.ref}`}
            />
          )}
          {idle.length > 0 && (
            <button
              type="button"
              class="text-button more"
              aria-expanded={idleShown}
              aria-controls={idleShown ? idleId : undefined}
              onClick={() => setIdleShown(!idleShown)}
            >
              <Chevron />
              {idleShown ? `Hide ${count}` : `Show ${count}`}
            </button>
          )}
          {idleShown && idle.length > 0 && (
            <ServiceList
              id={idleId}
              bridge={bridge}
              lane={lane}
              list={idle}
              here={here}
              label={`Idle services of ${lane.ref}`}
            />
          )}
        </div>
      )}
    </>
  );
}

/**
 * One lane: the bar with its state, reference, name and branch, "Open this page
 * in" when the current tab is on it, the box picker when more than one machine
 * has the lane, and its services.
 */
export function LaneView({ bridge, lane, siblings, here, live, onBack }: LaneProps) {
  const [flow, setFlow] = useState<Flow | undefined>();
  const picker = useRef<HTMLFieldSetElement>(null);
  const titleId = useId();
  const { parts, shape } = summary(lane);
  const unserved = lane.served_by === undefined;
  const branch = lane.sources.find((each) => each.branch !== null)?.branch;
  const many = lane.sources.length > 1;
  const busy = flow?.kind === 'busy';

  /** Sends `method` to switch the lane to `box`, showing its progress and answer. */
  const send = (method: UseMethod, box: string | null) => {
    const to = placeOf(box);
    setFlow({
      kind: 'busy',
      text:
        method === 'use'
          ? `Switching ${lane.ref} to ${to}.`
          : `Stopping ${lane.ref} on this machine, then switching to ${to}. This can take 30 seconds.`
    });
    bridge.use(method, { lane: lane.ref, box }).then((reply) => {
      setFlow(replyFlow(lane, box, reply));
    });
  };

  /** Switches to `target`, asking first when a plain switch would be refused. */
  const choose = (target: Source) => {
    if (target.skipped && !target.skipped.can_use) {
      setFlow({ kind: 'confirm', box: target.box, localLane: lane.ref });
      return;
    }
    send('use', target.box);
  };

  /** Closes the panel and gives the focus back to the picker it came from. */
  const close = () => {
    setFlow(undefined);
    // The picker's buttons are disabled while a switch runs, so this waits for the render.
    requestAnimationFrame(() =>
      picker.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    );
  };

  const targets = here
    ? siblings.flatMap((other) => {
        const url = pageIn(here.at, here.page, other);
        return url ? [{ lane: other, url }] : [];
      })
    : [];

  return (
    <section class="lane" aria-labelledby={titleId}>
      {onBack && (
        <button type="button" class="text-button back" onClick={onBack}>
          <Chevron />
          All lanes
        </button>
      )}
      <div class="bar">
        {/* The focus lands here when the lane opens from the list, so a screen reader names it. */}
        <h2 id={titleId} class="title" tabIndex={-1}>
          <span class={`st ${shape}`} aria-hidden="true" />
          <span class="ref lane-ref">{lane.ref}</span>
          <span class="sub" title={lane.name}>
            {lane.name}
          </span>
        </h2>
        <SummaryText parts={parts} class="end" />
      </div>
      {((branch && branch !== lane.name) || (!many && lane.served_by)) && (
        <p class="meta">
          {branch && branch !== lane.name && (
            <span class="branch-of">
              Branch{' '}
              <span class="branch" title={branch}>
                {branch}
              </span>
            </span>
          )}
          {!many && lane.served_by && <span>Served by {lane.served_by}</span>}
        </p>
      )}
      {unserved && <Unserved lane={lane} />}
      {targets.length > 0 && (
        <div class="open">
          <p class="label">Open this page in</p>
          <div class="chips">
            {targets.map(({ lane: other, url }) => (
              <button
                key={other.ref}
                type="button"
                class="text-button chip"
                title={url}
                onClick={() => bridge.open(url)}
              >
                <span class="ref chip-ref">{other.ref}</span>
                <span class="sec">{other.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {many && (
        <fieldset ref={picker} class="picker" aria-label={`Machine that serves ${lane.ref}`}>
          <span class="label">Served by</span>
          {lane.sources.map((each) => (
            <button
              key={each.box ?? ''}
              type="button"
              class="text-button seg"
              aria-pressed={each.serving}
              disabled={!live || busy || each.serving}
              title={each.skipped ? skipWords(each.skipped.cause) : words(each.state)}
              onClick={() => choose(each)}
            >
              {/* The title carries the state, so the name stays the machine's. */}
              <span class={`st ${shapeOf(each.state)}`} aria-hidden="true" />
              <span class="seg-name">{each.box ?? 'This machine'}</span>
            </button>
          ))}
        </fieldset>
      )}
      {flow && (
        <FlowView
          bridge={bridge}
          flow={flow}
          lane={lane}
          live={live}
          onSend={send}
          onClose={close}
        />
      )}
      <ServiceTable bridge={bridge} lane={lane} here={here} />
    </section>
  );
}

/** The props of {@link FlowView}. */
interface FlowProps {
  bridge: Bridge;
  flow: Flow;
  lane: Lane;
  live: boolean;
  onSend: (method: UseMethod, box: string | null) => void;
  onClose: () => void;
}

/** The state of a switch: progress, the stop question, commands to run, or the answer. */
function FlowView({ bridge, flow, lane, live, onSend, onClose }: FlowProps) {
  const panel = useRef<HTMLDivElement>(null);
  const asks = flow.kind === 'confirm' || flow.kind === 'commands';
  // A panel that asks for a decision takes the focus, so keyboard users land on it.
  useEffect(() => {
    if (asks) {
      panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }
  }, [flow.kind, asks]);

  switch (flow.kind) {
    case 'busy':
      return (
        <div class="flow" role="status">
          <Shape state="starting" />
          <p>{flow.text}</p>
        </div>
      );
    case 'confirm':
      return (
        <div ref={panel} class="flow ask" role="alert">
          <p>{`${flow.localLane} runs on this machine. Stop it and switch?`}</p>
          <div class="acts">
            <button type="button" class="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              class="btn primary"
              disabled={!live}
              onClick={() => onSend('stop_and_use', flow.box)}
            >
              Stop and switch
            </button>
          </div>
        </div>
      );
    case 'commands':
      return (
        <div ref={panel} class="flow ask" role="alert">
          <p>{flow.text}</p>
          <ul class="cmds" aria-label={`Commands that free the ports of ${lane.ref}`}>
            {flow.commands.map((command) => (
              <Command key={command} bridge={bridge} command={command} />
            ))}
          </ul>
          <div class="acts">
            <button type="button" class="btn" onClick={onClose}>
              Close
            </button>
            <button
              type="button"
              class="btn primary"
              disabled={!live}
              onClick={() => onSend('use', flow.box)}
            >
              Switch again
            </button>
          </div>
        </div>
      );
    case 'note':
    case 'error':
      return (
        <div class={`flow ${flow.kind}`} role="status">
          <p>{flow.text}</p>
          <button type="button" class="x" aria-label="Dismiss message" onClick={onClose}>
            <Cross />
          </button>
        </div>
      );
  }
}

/** The close icon. */
export function Cross() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}
