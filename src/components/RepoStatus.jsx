// One short block per repo: loading, the error, or "loaded, N problems", plus the notes from the rules.
// WHY: the operator must know when a repo failed or when a rule could not answer ("limited history"), otherwise
// "no problems" could be mistaken for "all is well".

function scorecardText(project) {
  if (!project || project.scorecard === null) {
    return "Scorecard not available";
  }
  return "Scorecard " + project.scorecard + " / 10";
}

export default function RepoStatus({ names, results, found }) {
  return (
    <div className="repo-status">
      {names.map((name) => {
        const result = results[name];
        if (result.status === "loading") {
          return (
            <div key={name} className="repo-line">
              <b>{name}</b>: loading...
            </div>
          );
        }
        if (result.status === "error") {
          return (
            <div key={name} className="repo-line error">
              <b>{name}</b>: {result.error}
            </div>
          );
        }
        const repoFound = found[name];
        return (
          <div key={name} className="repo-line">
            <b>{name}</b>: {repoFound.signals.length} problems found. {scorecardText(result.data.project)}.
            {repoFound.notes.length > 0 && (
              <ul className="notes">
                {repoFound.notes.map((note, index) => (
                  <li key={index}>
                    {note.rule}: {note.text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
