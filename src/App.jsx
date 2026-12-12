// TEMPORARY test view. It shows what Stage 1 (Sense) returns for each repo, so we can check the data by eye.
// Phase 3 replaces it with the real screen (queues, detail view, Approve / Snooze / Override).

import { useState, useEffect } from "react";
import { config } from "./config.js";
import { senseRepo } from "./pipeline/1-sense.js";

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
      setResults((old) => ({ ...old, [name]: { status: "done", data: data } }));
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
      <p>Temporary test view: this shows what Stage 1 (Sense) loads. The real screen comes in Phase 3.</p>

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
