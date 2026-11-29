import type { Lane, Project, View } from '@devlanes/protocol';
import { mainSource } from '../lanes';
import { stateCounts } from '../services';
import { Chevron } from './lane';
import { type ShapeName, shapeOf, wordClass, words } from './words';

/** The projects of the view, the one the current tab is on first. */
function ordered(projects: Project[], first: Project | undefined): Project[] {
  return first ? [first, ...projects.filter((project) => project !== first)] : projects;
}

/**
 * What a lane row says runs, such as "3 ready, 1 failed", each part with the
 * class of its state, and the shape of the worst. Without a running service it
 * is the lane's own state.
 */
function summary(lane: Lane): { parts: { text: string; tone: string }[]; shape: ShapeName } {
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
        <section key={project.name} class="project" aria-labelledby={`project-${project.name}`}>
          <h2 id={`project-${project.name}`} class="group">
            {project.name}
          </h2>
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
                      {here && <span class="pill accent">This tab</span>}
                    </span>
                    <span class="count">
                      {parts.map(({ text, tone }, index) => (
                        <span key={text} class={tone}>
                          {index > 0 && ', '}
                          {text}
                        </span>
                      ))}
                    </span>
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
