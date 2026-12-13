// TEMPORARY test view. It shows what Stage 1 (Sense) loads for each repo, and the signals that Stages 2 to 4
// (Detect, Decide, Draft) make from it, as plain text, so we can check them by eye.
// Phase 3 replaces it with the real screen (queues, detail view, Approve / Snooze / Override).

import { useState, useEffect } from "react";
import { config } from "./config.js";
import { senseRepo } from "./pipeline/1-sense.js";
import { detectSignals } from "./pipeline/2-detect.js";
import { decideAll } from "./pipeline/3-decide.js";
import { draftAll } from "./pipeline/4-draft.js";

// Runs Stages 2, 3 and 4 on one repo's clean data. Each stage hands its result to the next:
// Detect finds the signals, Decide adds score + working + queue, Draft adds the message.
function runRules(data) {
  const found = detectSignals(data, config.rules, new Date());
  const decided = decideAll(found.signals, config.rules);
  return { signals: draftAll(decided), notes: found.notes };
}

// Shows the signals and notes of one repo, highest score first.
function SignalList({ found }) {
  return (
    <div>
      <h4>Signals: {found.signals.length}</h4>
      {found.signals.length === 0 && <p>No problems found.</p>}
      {found.signals.map((signal) => (
        <div key={signal.id} className="signal">
          <p>
            <b>[{signal.queue}] score {signal.score}</b>: {signal.title} (<a href={signal.subject.url}>link</a>)
          </p>
          <p>Why: {signal.reason}</p>
          <p>Working: {signal.math}</p>
          <pre>{signal.draft}</pre>
        </div>
      ))}
      <h4>Notes: {found.notes.length}</h4>
      <ul>
        {found.notes.map((note, index) => (
          <li key={index}>
            {note.rule}: {note.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Counts how many items in a list pass a test. Example: countIf(pulls, (p) => p.state === "open")
function countIf(list, test) {
  let count = 0;
  for (const item of list) {
    if (test(item)) {
      count++;
    }
  }
  return count;
}

// Turns the "history" object of Stage 1 into one line of text.
function historyText(history) {
  if (history.coversDays === null) {
    return "no items loaded";
  }
  const pageLimit = history.hitPageLimit ? "yes" : "no";
  return "covers " + history.coversDays.toFixed(1) + " days. Page limit hit: " + pageLimit;
}

// The summary box of one repo.
function RepoSummary({ name, result }) {
  if (result.status === "loading") {
    return (
      <div className="repo">
        <h3>{name}</h3>
        <p>Loading...</p>
      </div>
    );
  }

  if (result.status === "error") {
    return (
      <div className="repo">
        <h3>{name}</h3>
        <p className="error">Error: {result.error}</p>
      </div>
    );
  }

  const data = result.data;
  const openPulls = countIf(data.pulls, (p) => p.state === "open");
  const mergedPulls = countIf(data.pulls, (p) => p.state === "merged");
  const closedPulls = countIf(data.pulls, (p) => p.state === "closed");
  const unknownComments = countIf(data.pulls, (p) => p.state === "open" && p.comments === null);

  let releaseText = "none";
  if (data.releases.length > 0) {
    releaseText = data.releases[0].name + " (" + data.releases[0].publishedAt.toISOString().slice(0, 10) + ")";
  }

  let projectText = "not available";
  if (data.project) {
    const scorecard = data.project.scorecard === null ? "not available" : data.project.scorecard;
    projectText = "stars " + data.project.stars + ", forks " + data.project.forks + ", Scorecard " + scorecard;
  }

  return (
    <div className="repo">
      <h3>{name}</h3>
      <ul>
        <li>Pull requests loaded: {data.pulls.length} (open {openPulls}, merged {mergedPulls}, closed {closedPulls})</li>
        <li>Open pull requests whose comment count is unknown: {unknownComments} of {openPulls}</li>
        <li>Real issues loaded: {data.issues.length}</li>
        <li>Newest release: {releaseText}</li>
        <li>Pull request history {historyText(data.history.pulls)}</li>
        <li>Issue history {historyText(data.history.issues)}</li>
        <li>Bots removed: {data.botsRemoved}. Items skipped (missing date): {data.skipped}</li>
        <li>deps.dev: {projectText}</li>
      </ul>
      <SignalList found={result.found} />
    </div>
  );
}

export default function App() {
  // results holds one entry for each repo: { status: "loading" | "done" | "error", data, error }
  const [results, setResults] = useState({});
  const [typed, setTyped] = useState("");

  // Loads one repo and saves the outcome. "...old" copies the existing results,
  // so we add or replace only this repo's entry.
  async function loadRepo(name) {
    setResults((old) => ({ ...old, [name]: { status: "loading" } }));
    try {
      const data = await senseRepo(name);
      const found = runRules(data);
      setResults((old) => ({ ...old, [name]: { status: "done", data: data, found: found } }));
    } catch (error) {
      setResults((old) => ({ ...old, [name]: { status: "error", error: error.message } }));
    }
  }

  // When the page opens, load the preloaded repos.
  useEffect(() => {
    for (const name of config.repos) {
      loadRepo(name);
    }
  }, []);

  function analyzeTyped() {
    const name = typed.trim();
    if (name !== "") {
      loadRepo(name);
    }
  }

  // Repos you typed go on top (newest first), so a new result or error is right under the input box.
  // The preloaded repos stay below, in their normal order.
  const names = Object.keys(results);
  const typedNames = names.filter((name) => !config.repos.includes(name)).reverse();
  const preloadedNames = names.filter((name) => config.repos.includes(name));
  const shownNames = typedNames.concat(preloadedNames);

  // While any repo is still loading, the Analyze button is disabled.
  const isLoading = names.some((name) => results[name].status === "loading");

  return (
    <main>
      <h1>OSS Friction &amp; Triage Engine</h1>
      <p>Temporary test view: this shows what Stage 1 (Sense) loads and the signals the rules find. The real screen comes in Phase 3.</p>

      <div className="analyze">
        <input
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="owner/repo, for example ClickHouse/ClickHouse"
        />
        <button onClick={analyzeTyped} disabled={isLoading}>
          {isLoading ? "Loading..." : "Analyze"}
        </button>
      </div>

      {shownNames.map((name) => (
        <RepoSummary key={name} name={name} result={results[name]} />
      ))}
    </main>
  );
}
