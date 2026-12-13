// The three queues: High, Medium and Low. Each signal is one line: score, repo, title. Highest score first.
// One list across all repos (choice 1A), so "what is the worst thing right now?" is answered in one look.

const QUEUE_NAMES = ["High", "Medium", "Low"];

export default function Queues({ signals, selectedId, onSelect }) {
  return (
    <div className="queues">
      {QUEUE_NAMES.map((queue) => {
        const inQueue = signals.filter((signal) => signal.queue === queue);
        return (
          <section key={queue} className={"queue queue-" + queue.toLowerCase()}>
            <h2>
              {queue} ({inQueue.length})
            </h2>
            {inQueue.length === 0 && <p className="empty">Nothing here.</p>}
            {inQueue.map((signal) => (
              <button
                key={signal.id}
                className={"signal-line" + (signal.id === selectedId ? " selected" : "")}
                onClick={() => onSelect(signal.id)}
              >
                <span className="score">{signal.score}</span>
                <span className="repo-name">{signal.repo}</span>
                <span>{signal.title}</span>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}

// The Repo filter: shows only one repo when the operator wants that.
// WHY it is its own part, above the two columns: so the High queue (left) and the detail box (right) start at the
// same height.
export function RepoFilter({ repoNames, repoFilter, onRepoFilter }) {
  return (
    <div className="row repo-filter">
      <label htmlFor="repo-filter">Show</label>
      <select id="repo-filter" value={repoFilter} onChange={(event) => onRepoFilter(event.target.value)}>
        <option value="all">All repos</option>
        {repoNames.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
