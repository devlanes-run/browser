import type { Lane, Project, View } from '@devlanes/protocol';
import { Fragment } from 'preact';
import { mainSource } from '../lanes';
import { stateCounts } from '../services';
import { type ShapeName, shapeOf, wordClass, words } from './words';

/** The projects of the view, the one the current tab is on first. */
function ordered(projects: Project[], first: Project | undefined): Project[] {
  return first ? [first, ...projects.filter((project) => project !== first)] : projects;
}

/** What a lane says runs, as {@link summary} gives it. */
export interface Summary {
  parts: { text: string; tone: string }[];
  shape: ShapeName;
}

/**
 * What a lane says runs, such as "3 ready, 1 failed", each part with the class
 * of its state, and the shape of the worst. Without a running service it is the
 * lane's own state. The lane list and the lane bar both show it, so they agree.
 */
export function summary(lane: Lane): Summary {
  if (lane.served_by === undefined) {
    return { parts: [{ text: 'not served', tone: 'warn' }], shape: 'warn' };
  }
  const counts = stateCounts(lane);
  const worst = counts.at(-1);
  if (!worst) {
    const state = mainSource(lane)?.state ?? 'idle';
    return { parts: [{ text: words(state), tone: wordClass(state) }], shape: shapeOf(state) };
  }
  return {
    parts: counts.map(({ state, count }) => ({
      text: `${count} ${words(state)}`,
      tone: wordClass(state)
    })),
    shape: shapeOf(worst.state)
  };
}

/** The parts of a {@link Summary}, separated by commas. */
export function SummaryText({ parts, class: name }: { parts: Summary['parts']; class: string }) {
  return (
    <span class={name}>
      {parts.map(({ text, tone }, index) => (
        // The comma stays in the muted text, so only the count itself takes its state's tone.
        <Fragment key={text}>
          {index > 0 && <span class="sec">, </span>}
          <span class={tone}>{text}</span>
        </Fragment>
      ))}
    </span>
  );
}

/** A chevron pointing right. The stylesheet turns it where a control needs another way. */
export function Chevron() {
  return (
    <svg class="chev" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M6 3.5l4.5 4.5L6 12.5" />
    </svg>
  );
}

/** The props of {@link LaneList}. */
interface ListProps {
  view: View;
  /** The project and lane the current tab is on. */
  tab: { project: Project; lane: Lane } | undefined;
  onPick: (lane: Lane) => void;
}

/** Every project with one row per lane. A row opens the lane's own view. */
export function LaneList({ view, tab, onPick }: ListProps) {
  return (
    <div class="list">
      {ordered(view.projects, tab?.project).map((project) => (
        <section key={project.name} class="project" aria-label={project.name}>
          <h2 class="group">{project.name}</h2>
          <ul class="rows">
            {project.lanes.map((lane) => {
              const here = tab?.lane === lane;
              const { parts, shape } = summary(lane);
              return (
                <li key={lane.ref} class="item">
                  <button
                    type="button"
                    class="row"
                    data-ref={lane.ref}
                    aria-current={here ? 'page' : undefined}
                    onClick={() => onPick(lane)}
                  >
                    <span class={`st ${shape}`} aria-hidden="true" />
                    <span class="ref">{lane.ref}</span>
                    <span class="name">
                      <span class="sub" title={lane.name}>
                        {lane.name}
                      </span>
                    </span>
                    <SummaryText parts={parts} class="count" />
                    <Chevron />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
