// Stage 4: Draft. Writes a ready-to-send message for each signal.
// WHY: the operator should not have to write each message from nothing. One fixed fill-in-the-blanks template per
// type of signal also means the same problem always gives the same message, with no AI.
// The blanks are filled with the signal's real numbers, dates and GitHub links (from Stage 2 and 3).

// Turns a list of links into text, e.g. "PR #12 (80 h): https://... , PR #9 (75 h): https://...".
function linksText(links) {
  return links.map((link) => link.text + ": " + link.url).join(", ");
}

// The last line of every message, so the reader knows where it came from and how urgent it was judged.
function footer(signal) {
  return "\n\n(Sent from the OSS triage engine. Score " + signal.score + ", queue " + signal.queue + ".)";
}

// Template for rule 1: a Slack nudge to the maintainers.
function draftBottleneck(signal) {
  const m = signal.metrics;
  return (
    "Heads up on " + signal.repo + ": pull requests accepted in the last " + signal.limits.recentDays +
    " days took a median of " + m.recentMedianHours + " hours, against " + m.baselineMedianHours +
    " hours before (" + m.ratio + " times slower, our limit is " + signal.limits.mergeTimeMultiplier + " times). " +
    "Slowest recent ones: " + linksText(signal.links) + ". Can we look at review time this week?" + footer(signal)
  );
}

// Template for rule 2: a check-in about a waiting contributor.
function draftChurn(signal) {
  const m = signal.metrics;
  const label = signal.subject.kind === "pr" ? "PR" : "issue";
  return (
    signal.subject.author + " (" + m.mergedBefore + " accepted PRs before) opened " + label + " #" +
    signal.subject.number + " on " + m.openedAt + ". It has waited " + m.daysWaiting +
    " days with no reply (our limit is " + signal.limits.slaDays + "). Link: " + signal.subject.url +
    ". Can someone take a look?" + footer(signal)
  );
}

// Template for rule 3: a bug escalation brief.
function draftRegression(signal) {
  const m = signal.metrics;
  return (
    m.afterCount + " new bug reports in the " + m.afterDays + " days after " + m.release + " (released " +
    m.releasedAt + "): " + m.afterRate + " a day, against " + m.beforeRate + " a day before (our limit is " +
    signal.limits.bugSpikeMultiplier + " times). Release: " + signal.subject.url + ". Bug reports: " +
    linksText(signal.links) + ". Did " + m.release + " break something?" + footer(signal)
  );
}

// Adds the "draft" field to one signal. Returns a new signal (the old fields stay as they are).
export function draftSignal(signal) {
  let draft = "";
  if (signal.type === "bottleneck") {
    draft = draftBottleneck(signal);
  } else if (signal.type === "churn") {
    draft = draftChurn(signal);
  } else {
    draft = draftRegression(signal);
  }
  return { ...signal, draft: draft };
}

export function draftAll(signals) {
  return signals.map(draftSignal);
}
