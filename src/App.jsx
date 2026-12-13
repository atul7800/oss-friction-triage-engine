// The real screen (the "control plane"): the place where the operator sees the problems and decides what happens.
// This file holds the data and joins the five stages together. The parts of the screen live in src/components.
//
// How the stages connect here:
//   1. Sense (1-sense.js) loads each repo's clean data. That happens once per repo.
//   2-4. Detect, Decide and Draft run on that data with the CURRENT limits. When the operator changes a limit, only
//        these three run again. GitHub is not asked again.
//   5. Approve (5-approve.js): the operator's buttons, and the saved status in the browser.

import { useState, useEffect, useMemo } from "react";
import { config } from "./config.js";
import { senseRepo } from "./pipeline/1-sense.js";
import { detectSignals } from "./pipeline/2-detect.js";
import { decideAll, byScore } from "./pipeline/3-decide.js";
import { draftAll } from "./pipeline/4-draft.js";
import {
  loadSaved,
  writeSaved,
  currentStatus,
  messageFor,
  saveEdit,
  resetEdit,
  markSent,
  markSnoozed,
  markOverridden,
  markRestored,
  sendToWebhook,
} from "./pipeline/5-approve.js";
import TopBar from "./components/TopBar.jsx";
import RepoStatus from "./components/RepoStatus.jsx";
import LimitsPanel from "./components/LimitsPanel.jsx";
import Queues, { RepoFilter } from "./components/Queues.jsx";
import SignalDetail from "./components/SignalDetail.jsx";
import DoneList from "./components/DoneList.jsx";

// Runs Stages 2, 3 and 4 on one repo's clean data, with the given limits. Each stage hands its result to the
// next: Detect finds the signals, Decide adds score + working + queue, Draft adds the message.
function runRules(data, rules, now) {
  const found = detectSignals(data, rules, now);
  const decided = decideAll(found.signals, rules);
  return { signals: draftAll(decided), notes: found.notes };
}

// A full, separate copy of the default limits from config.js. WHY a copy: the operator changes the copy on the
// screen, and the defaults stay as they are, so "Reset to defaults" can always go back to them.
function defaultRules() {
  return structuredClone(config.rules);
}

export default function App() {
  // results: one entry per repo: { status: "loading" | "done" | "error", data, error }
  const [results, setResults] = useState({});
  // rules: the limits in use right now (changed in the Limits panel; back to config.js after a reload).
  const [rules, setRules] = useState(defaultRules);
  const [resetCount, setResetCount] = useState(0);
  // saved: what the operator did with each signal, kept in localStorage (see 5-approve.js).
  const [saved, setSaved] = useState(loadSaved);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [repoFilter, setRepoFilter] = useState("all");
  // sendingId: the signal being sent right now (its Approve button is disabled). sendError: { id, text }.
  const [sendingId, setSendingId] = useState(null);
  const [sendError, setSendError] = useState(null);

  // Every time "saved" changes, write it to localStorage, so it survives a reload.
  useEffect(() => {
    writeSaved(saved);
  }, [saved]);

  // Loads one repo (Stage 1) and keeps its clean data. "...old" copies the other repos' entries.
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

  // Stages 2 to 4 for every loaded repo. useMemo means: only run again when the data or the limits change,
  // not on every key press in the message box.
  const found = useMemo(() => {
    const now = new Date();
    const byRepo = {};
    for (const name of Object.keys(results)) {
      if (results[name].status === "done") {
        byRepo[name] = runRules(results[name].data, rules, now);
      }
    }
    return byRepo;
  }, [results, rules]);

  // Repo order on screen: repos typed by the operator on top (newest first), then the preloaded ones.
  const names = Object.keys(results);
  const typedNames = names.filter((name) => !config.repos.includes(name)).reverse();
  const preloadedNames = names.filter((name) => config.repos.includes(name));
  const shownNames = typedNames.concat(preloadedNames);
  const isLoading = names.some((name) => results[name].status === "loading");

  // All signals of all repos in one list, highest score first (choice 1A), then split by status:
  // "new" ones go to the queues, the others to the Done list.
  const now = new Date();
  let allSignals = [];
  for (const name of Object.keys(found)) {
    allSignals = allSignals.concat(found[name].signals);
  }
  allSignals.sort(byScore); // highest score first; same score: further past the limit first
  const shown = allSignals.filter((signal) => repoFilter === "all" || signal.repo === repoFilter);
  const open = shown.filter((signal) => currentStatus(saved[signal.id], now) === "new");
  const done = shown
    .map((signal) => ({ signal: signal, status: currentStatus(saved[signal.id], now) }))
    .filter((item) => item.status !== "new");

  const selected = allSignals.find((signal) => signal.id === selectedId) || null;

  // ---------- The operator's actions ----------

  function analyze(name) {
    loadRepo(name);
  }

  function changeLimit(group, name, value) {
    setRules((old) => ({ ...old, [group]: { ...old[group], [name]: value } }));
  }

  function resetLimits() {
    setRules(defaultRules());
    setResetCount((count) => count + 1);
  }

  function select(id) {
    setSelectedId(id);
    setSendError(null);
  }

  // Approve: send first. Only when the send worked is the status set to "sent". If it failed, the error is shown
  // and the signal stays in its queue, so nothing is lost.
  async function approve() {
    const signal = selected;
    setSendingId(signal.id);
    setSendError(null);
    try {
      await sendToWebhook(webhookUrl.trim(), signal, messageFor(signal, saved[signal.id]));
      setSaved((old) => markSent(old, signal.id, new Date()));
    } catch (error) {
      setSendError({ id: signal.id, text: error.message });
    } finally {
      setSendingId(null);
    }
  }

  return (
    <main>
      <h1>OSS Friction &amp; Triage Engine</h1>
      <TopBar onAnalyze={analyze} isLoading={isLoading} webhookUrl={webhookUrl} onWebhookUrl={setWebhookUrl} />
      <RepoStatus names={shownNames} results={results} found={found} />
      <LimitsPanel rules={rules} onChange={changeLimit} onReset={resetLimits} resetCount={resetCount} />

      <RepoFilter repoNames={Object.keys(found)} repoFilter={repoFilter} onRepoFilter={setRepoFilter} />

      <div className="columns">
        <div>
          <Queues
            signals={open}
            selectedId={selectedId}
            onSelect={select}
          />
          <DoneList
            items={done}
            onSelect={select}
            onRestore={(id) => setSaved((old) => markRestored(old, id))}
          />
        </div>
        <SignalDetail
          signal={selected}
          status={selected ? currentStatus(saved[selected.id], now) : "new"}
          record={selected ? saved[selected.id] : null}
          message={selected ? messageFor(selected, saved[selected.id]) : ""}
          onEdit={(text) => setSaved((old) => saveEdit(old, selected.id, text))}
          onResetMessage={() => setSaved((old) => resetEdit(old, selected.id))}
          onApprove={approve}
          onSnooze={() => setSaved((old) => markSnoozed(old, selected.id, new Date(), config.approve.snoozeDays))}
          onOverride={() => setSaved((old) => markOverridden(old, selected.id, new Date()))}
          isSending={selected !== null && sendingId === selected.id}
          sendError={sendError && selected && sendError.id === selected.id ? sendError.text : null}
          hasWebhook={webhookUrl.trim() !== ""}
          snoozeDays={config.approve.snoozeDays}
        />
      </div>
    </main>
  );
}
