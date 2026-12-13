// Stage 2: Detect. Reads the clean data of one repo (from 1-sense.js) and runs the three rules.
// A RULE is one function that asks a fixed list of yes/no questions about the data. When every answer is yes,
// it creates a SIGNAL: a record that says "here is a problem, and here are its numbers".
// When a rule cannot give an answer (too little data, for example), it creates a NOTE instead. A note is shown
// to the operator, but it is never treated as a problem.
// All limits come from config.rules, so a limit is changed in config.js and nowhere else.
//
// ---------- The fields of one signal ----------
// The same signal object travels through Stage 2, 3 and 4. Each stage adds fields.
//
// Added here, in Stage 2 (Detect):
//   id        never changes for the same problem, e.g. "churn:vitejs/vite:pr:123". Phase 3 uses it to remember
//             whether a signal was sent, snoozed or overridden.
//   type      which rule found it: "bottleneck", "churn" or "regression"
//   repo      e.g. "vitejs/vite"
//   title     one short line for a list, e.g. "sam has waited 10 days for a reply on PR #123"
//   subject   what the problem is about: { kind: "repo" | "pr" | "issue" | "release", number?, tag?, url, author? }
//   metrics   the measured numbers, e.g. { daysWaiting: 10, mergedBefore: 4, comments: 0 }
//   limits    the limits that were used, e.g. { slaDays: 7, minMergedBefore: 2 }
//   links     extra GitHub links that back up the problem (e.g. the slowest PRs, the new bug reports)
//   reason    one sentence that says why the rule fired, with the real numbers
//
// Added in Stage 3 (Decide, 3-decide.js):
//   score     a number from 0 to 100
//   math      the score's working, as text, so a person can check it by hand
//   queue     "High", "Medium" or "Low"
//
// Added in Stage 4 (Draft, 4-draft.js):
//   draft     the ready-to-send message
//
// ---------- The fields of one note ----------
//   rule      which rule wrote it: "bottleneck", "churn" or "regression"
//   text      what happened, e.g. "Limited history: the loaded pull requests cover 2.2 days, the rule needs 56."

// One hour and one day in milliseconds. These are units of time, not settings, so they are not in config.js.
const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

// ---------- Small helpers ----------

// The median is the middle number of a sorted list. For 2, 3 and 100 it is 3.
// WHY a median and not an average: one PR that took 6 months would pull an average far up, but not the median.
// For an even count there are two middle numbers, so we take the halfway point between them.
function median(numbers) {
  const sorted = numbers.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle];
  }
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

// Rounds to 1 number after the dot, e.g. 3.456 -> 3.5. Used so the numbers we show are easy to read.
function round1(number) {
  return Math.round(number * 10) / 10;
}

// Writes a date as "2026-12-02".
function dayText(date) {
  return date.toISOString().slice(0, 10);
}

// ---------- Rule 1: Maintainer Bottleneck ----------
// WHY: if the people who review code become slow, helpers wait longer and may give up. Every repo has its own
// normal speed, so we compare the repo only with itself: the last 14 days against the 6 weeks before.
function detectBottleneck(data, limits, now) {
  const result = { signals: [], notes: [] };

  // Limited history: if we hit the page limit and the loaded PRs do not reach back far enough, the "normal"
  // period is not fully loaded, so any answer would be a guess. If we did NOT hit the page limit, we have every
  // PR there is, so a short history is simply the whole history and is fine.
  const history = data.history.pulls;
  if (history.hitPageLimit && (history.coversDays === null || history.coversDays < limits.baselineDays)) {
    const covers = history.coversDays === null ? 0 : round1(history.coversDays);
    result.notes.push({
      rule: "bottleneck",
      text: "Limited history: the loaded pull requests cover " + covers + " days, the rule needs " + limits.baselineDays + ".",
    });
    return result;
  }

  // Split the accepted (merged) PRs into "recent" and "normal" by the day they were accepted.
  // Merge time of one PR = accepted date minus opened date, in hours.
  const recentStart = now.getTime() - limits.recentDays * MS_PER_DAY;
  const baselineStart = now.getTime() - limits.baselineDays * MS_PER_DAY;
  const recent = [];
  const baseline = [];
  for (const pull of data.pulls) {
    if (pull.state !== "merged" || pull.mergedAt === null) {
      continue;
    }
    // Only PRs opened by outsiders count. WHY: this rule measures how long helpers wait for the maintainers.
    // Maintainers often open and accept their own small fixes within minutes. On real data (pydantic) those
    // pulled the "normal" figure down to 1 hour and made the slow-down look 25 times instead of 14.5 times.
    if (limits.maintainerRoles.includes(pull.role)) {
      continue;
    }
    const mergedTime = pull.mergedAt.getTime();
    const hours = (mergedTime - pull.createdAt.getTime()) / MS_PER_HOUR;
    const item = { number: pull.number, url: pull.url, hours: hours };
    if (mergedTime >= recentStart) {
      recent.push(item);
    } else if (mergedTime >= baselineStart) {
      baseline.push(item);
    }
  }

  // Too few numbers make a median unreliable, so we say so instead of guessing.
  if (recent.length < limits.minRecentMerged || baseline.length < limits.minBaselineMerged) {
    result.notes.push({
      rule: "bottleneck",
      text:
        "Not enough accepted pull requests: " + recent.length + " in the last " + limits.recentDays +
        " days (needs " + limits.minRecentMerged + ") and " + baseline.length + " in the period before (needs " +
        limits.minBaselineMerged + ").",
    });
    return result;
  }

  const recentMedian = median(recent.map((item) => item.hours));
  // If normal PRs were accepted almost at once, the median can be close to 0, and dividing by it would give a
  // huge number. We count anything under 1 hour as 1 hour.
  const baselineMedian = Math.max(median(baseline.map((item) => item.hours)), 1);
  const ratio = recentMedian / baselineMedian;

  if (ratio < limits.mergeTimeMultiplier) {
    return result; // the team is not slow enough to be a problem
  }

  // The 3 slowest recent PRs, so the operator can see real examples.
  const slowest = recent.slice().sort((a, b) => b.hours - a.hours).slice(0, 3);
  const links = slowest.map((item) => ({
    text: "PR #" + item.number + " (" + Math.round(item.hours) + " h)",
    url: item.url,
  }));

  result.signals.push({
    id: "bottleneck:" + data.repo,
    type: "bottleneck",
    repo: data.repo,
    title: data.repo + ": accepting code is " + round1(ratio) + " times slower than normal",
    subject: { kind: "repo", url: "https://github.com/" + data.repo + "/pulls?q=is%3Apr+is%3Amerged" },
    metrics: {
      recentMedianHours: round1(recentMedian),
      baselineMedianHours: round1(baselineMedian),
      ratio: round1(ratio),
      recentCount: recent.length,
      baselineCount: baseline.length,
    },
    limits: {
      mergeTimeMultiplier: limits.mergeTimeMultiplier,
      recentDays: limits.recentDays,
      baselineDays: limits.baselineDays,
    },
    links: links,
    reason:
      "PRs accepted in the last " + limits.recentDays + " days took a median of " + round1(recentMedian) +
      " hours, against " + round1(baselineMedian) + " hours in the period before. That is " + round1(ratio) +
      " times slower, and the limit is " + limits.mergeTimeMultiplier + " times.",
  });
  return result;
}

// ---------- Rule 2: Silent Contributor Churn ----------
// WHY: a person who helped before and now gets no reply may stop helping. Losing a repeat helper costs more
// than losing a first-time visitor. The brief says "open pull requests or issues", so both are checked.
function detectChurn(data, limits, now) {
  const result = { signals: [], notes: [] };

  // Count each person's accepted (merged) PRs in the loaded data. Example: { sam: 4, mia: 1 }
  const mergedByAuthor = {};
  for (const pull of data.pulls) {
    if (pull.state === "merged") {
      mergedByAuthor[pull.author] = (mergedByAuthor[pull.author] || 0) + 1;
    }
  }

  // The items to check: open PRs from the pulls list, then open PRs from the issues list that the pulls list
  // does not have (older ones), then open issues. We remember each PR number, so no PR is checked twice.
  const items = [];
  const seenNumbers = {};
  for (const pull of data.pulls) {
    if (pull.state === "open") {
      items.push({ kind: "pr", item: pull });
      seenNumbers[pull.number] = true;
    }
  }
  for (const pull of data.openPullsFromIssues || []) {
    if (!seenNumbers[pull.number]) {
      items.push({ kind: "pr", item: pull });
      seenNumbers[pull.number] = true;
    }
  }
  for (const issue of data.issues) {
    items.push({ kind: "issue", item: issue });
  }

  let unknownCount = 0;
  let tooOldCount = 0;

  for (const entry of items) {
    const item = entry.item;
    if (item.author === "unknown") {
      continue; // a deleted account: there is nobody to check in with
    }

    // Question 1: is the author a repeat contributor? Only accepted PRs we can see count (see config.js for why).
    const mergedBefore = mergedByAuthor[item.author] || 0;
    const isRepeat = mergedBefore >= limits.minMergedBefore;
    // Question 2: is the author an outsider, not a maintainer?
    const isMaintainer = limits.maintainerRoles.includes(item.role);
    // Question 3 (still open) is already true: we only collected open items above.
    // Question 5: has it waited MORE than the limit? We count whole days, so "10 days" means 10 full days.
    const daysWaiting = Math.floor((now.getTime() - item.createdAt.getTime()) / MS_PER_DAY);

    if (!isRepeat || isMaintainer || daysWaiting <= limits.slaDays) {
      continue;
    }
    // Too old: already abandoned. We count these and say so in a note, instead of hiding them silently.
    if (daysWaiting > limits.maxDays) {
      tooOldCount++;
      continue;
    }

    // Question 4: has nobody replied? "null" means the count is unknown. We never guess, so we skip it and count it.
    if (item.comments === null) {
      unknownCount++;
      continue;
    }
    if (item.comments !== 0) {
      continue;
    }

    // All five answers are yes: this is a problem.
    const label = entry.kind === "pr" ? "PR" : "issue";
    const repeatText = mergedBefore + " accepted PRs before";
    result.signals.push({
      id: "churn:" + data.repo + ":" + entry.kind + ":" + item.number,
      type: "churn",
      repo: data.repo,
      title: item.author + " has waited " + daysWaiting + " days for a reply on " + label + " #" + item.number,
      subject: { kind: entry.kind, number: item.number, url: item.url, author: item.author, title: item.title },
      metrics: {
        daysWaiting: daysWaiting,
        mergedBefore: mergedBefore,
        comments: 0,
        role: item.role,
        openedAt: dayText(item.createdAt),
      },
      limits: { slaDays: limits.slaDays, maxDays: limits.maxDays, minMergedBefore: limits.minMergedBefore },
      links: [],
      reason:
        "Repeat contributor (" + repeatText + "), not a maintainer, " + label + " still open, 0 comments, waited " +
        daysWaiting + " days. The limit is " + limits.slaDays + " days.",
    });
  }

  if (tooOldCount > 0) {
    result.notes.push({
      rule: "churn",
      text: tooOldCount + " item(s) from repeat contributors skipped: they have waited more than " + limits.maxDays +
        " days with no reply, so they are treated as already abandoned.",
    });
  }
  if (unknownCount > 0) {
    result.notes.push({
      rule: "churn",
      text: unknownCount + " item(s) skipped: they would qualify, but their comment count is unknown.",
    });
  }
  return result;
}

// ---------- Rule 3: Post-Release Regression ----------
// WHY: when a new version breaks something, many bug reports arrive within a few days. Catching this early
// lets the team fix it fast.

// The first number in a tag, e.g. 8 for "v8.3.5" and 1 for "langchain==1.4.7".
function majorVersion(tag) {
  const match = tag.match(/\d+/);
  return match ? Number(match[0]) : 0;
}

// Picks the release that counts as "the new version" (Phase 2 plan, choice 1).
// It must be: not a pre-release (test version), with a tag that matches the repo's main-release pattern
// (so add-ons like "create-vite@9.3.3" are skipped), and from the newest main line.
// WHY the last part: some projects still fix old lines, e.g. vite published v6.4.5 next to v8.3.5, and pydantic
// published v1.10.27 next to v2.14.3. The bug reports are about the current line, so we keep only releases
// with the highest first number, and take the newest of those.
function findMainRelease(releases, pattern) {
  const matching = releases.filter((release) => !release.prerelease && pattern.test(release.tag));
  if (matching.length === 0) {
    return null;
  }
  let highest = 0;
  for (const release of matching) {
    highest = Math.max(highest, majorVersion(release.tag));
  }
  const current = matching.filter((release) => majorVersion(release.tag) === highest);
  current.sort((a, b) => b.publishedAt - a.publishedAt);
  return current[0];
}

function detectRegression(data, limits, now) {
  const result = { signals: [], notes: [] };

  const patternText = limits.mainReleaseTag[data.repo] || limits.defaultReleaseTag;
  const release = findMainRelease(data.releases, new RegExp(patternText));
  if (release === null) {
    result.notes.push({
      rule: "regression",
      text: "No main release found in the newest " + data.releases.length + " releases (tag pattern: " + patternText + ").",
    });
    return result;
  }

  // We need at least 1 full day after the release, otherwise there is nothing to count yet.
  const releaseTime = release.publishedAt.getTime();
  const daysSinceRelease = (now.getTime() - releaseTime) / MS_PER_DAY;
  if (daysSinceRelease < 1) {
    result.notes.push({ rule: "regression", text: "Release " + release.tag + " is less than 1 day old, too new to judge." });
    return result;
  }

  // Limited history: if we hit the page limit and the loaded issues do not reach back to the start of the
  // "before" period, the "before" count would be too low.
  const beforeStart = releaseTime - limits.beforeDays * MS_PER_DAY;
  const history = data.history.issues;
  if (history.hitPageLimit && (history.oldest === null || history.oldest.getTime() > beforeStart)) {
    result.notes.push({
      rule: "regression",
      text: "Limited history: the loaded issues do not reach " + limits.beforeDays + " days before release " + release.tag + ".",
    });
    return result;
  }

  // The "after" period ends 7 days after the release, or now if the release is newer than that.
  const afterEnd = Math.min(releaseTime + limits.afterDays * MS_PER_DAY, now.getTime());
  const afterDays = (afterEnd - releaseTime) / MS_PER_DAY;

  // A bug report is an open issue with a label that contains the bug word, ignoring capitals.
  const word = limits.bugLabelWord.toLowerCase();
  let beforeCount = 0;
  const afterBugs = [];
  for (const issue of data.issues) {
    const isBug = issue.labels.some((label) => label.toLowerCase().includes(word));
    if (!isBug) {
      continue;
    }
    const created = issue.createdAt.getTime();
    if (created >= beforeStart && created < releaseTime) {
      beforeCount++;
    } else if (created >= releaseTime && created <= afterEnd) {
      afterBugs.push(issue);
    }
  }

  // Bug reports per day. If there were 0 before, we count it as 1, so we can still divide (the text says so).
  const beforeRate = Math.max(beforeCount, 1) / limits.beforeDays;
  const afterRate = afterBugs.length / afterDays;
  const limitRate = limits.bugSpikeMultiplier * beforeRate;

  if (afterBugs.length < limits.minBugsAfter || afterRate < limitRate) {
    return result;
  }

  const zeroNote = beforeCount === 0 ? " (0 before, counted as 1 so we can divide)" : "";
  result.signals.push({
    id: "regression:" + data.repo + ":" + release.tag,
    type: "regression",
    repo: data.repo,
    title: data.repo + ": " + afterBugs.length + " new bug reports after " + release.tag,
    subject: { kind: "release", tag: release.tag, url: release.url },
    metrics: {
      release: release.tag,
      releasedAt: dayText(release.publishedAt),
      beforeCount: beforeCount,
      afterCount: afterBugs.length,
      afterDays: round1(afterDays),
      beforeRate: Math.round(beforeRate * 100) / 100,
      afterRate: Math.round(afterRate * 100) / 100,
    },
    limits: {
      bugSpikeMultiplier: limits.bugSpikeMultiplier,
      minBugsAfter: limits.minBugsAfter,
      beforeDays: limits.beforeDays,
      afterDays: limits.afterDays,
    },
    links: afterBugs.map((issue) => ({ text: "issue #" + issue.number, url: issue.url })),
    reason:
      afterBugs.length + " bug reports in the " + round1(afterDays) + " days after " + release.tag + " (" +
      round1(afterRate) + " a day), against " + beforeCount + " in the " + limits.beforeDays + " days before" + zeroNote +
      " (" + Math.round(beforeRate * 100) / 100 + " a day). The limit is " + limits.bugSpikeMultiplier + " times.",
  });
  return result;
}

// ---------- The one function the pipeline calls ----------

// Runs the three rules on one repo's clean data and joins their results.
// "now" is passed in (instead of reading the clock inside) so a test can use a fixed date and always get the
// same answer.
export function detectSignals(data, rules, now) {
  const results = [
    detectBottleneck(data, rules.bottleneck, now),
    detectChurn(data, rules.churn, now),
    detectRegression(data, rules.regression, now),
  ];
  let signals = [];
  let notes = [];
  for (const one of results) {
    signals = signals.concat(one.signals);
    notes = notes.concat(one.notes);
  }
  return { signals: signals, notes: notes };
}
