// Stage 1: Sense. Loads the pull requests, issues and releases of one repo from our /api/github function
// and the project facts from /api/depsdev, then cleans them (PR/issue split, bots, missing dates).
// The screen calls senseRepo, and the rules in 2-detect.js only ever read the clean data it returns.

import { config } from "../config.js";

// One day in milliseconds. This is a unit of time, not a setting, so it does not belong in config.js.
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Asks our server function for ONE page of one list (pulls, issues or releases).
async function getPage(owner, repo, kind, page, perPage) {
  const address =
    "/api/github?owner=" + encodeURIComponent(owner) +
    "&repo=" + encodeURIComponent(repo) +
    "&kind=" + kind +
    "&page=" + page +
    "&perPage=" + perPage;

  const response = await fetch(address);

  // If the server is not running, the answer is a web page, not JSON, and reading it fails.
  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error("The /api/github function did not answer. Start the app with: npx vercel dev");
  }

  // Our function sends back { error: "..." } when something goes wrong, for example "Repo not found".
  if (!response.ok) {
    throw new Error(data.error);
  }
  return data;
}

// Loads page 1, then page 2, and so on, and joins them into one list.
// We stop when a page comes back with fewer items than a full page (there is no more data),
// or when we reach maxPages. In that case "hitPageLimit" is true: the repo may have older items we did not load.
async function getAllPages(owner, repo, kind) {
  const perPage = config.github.perPage;
  let items = [];

  for (let page = 1; page <= config.github.maxPages; page++) {
    const pageItems = await getPage(owner, repo, kind, page, perPage);
    items = items.concat(pageItems);

    if (pageItems.length < perPage) {
      return { items: items, hitPageLimit: false };
    }
  }
  return { items: items, hitPageLimit: true };
}

// ---------- deps.dev ----------

// Gives back the number, or null if the value is missing or is not a number. (Zero stays zero.)
function numberOrNull(value) {
  if (typeof value === "number") {
    return value;
  }
  return null;
}

// Asks our /api/depsdev function for the project facts: stars, forks and the OpenSSF Scorecard score.
// These facts are extra context for the operator. No rule needs them, so if deps.dev has nothing or fails,
// we return null ("not available") and the repo still loads. A repo can also exist on deps.dev without
// a Scorecard (fastapi), and then "scorecard" is null.
async function getProject(owner, repo) {
  try {
    const address = "/api/depsdev?owner=" + encodeURIComponent(owner) + "&repo=" + encodeURIComponent(repo);
    const response = await fetch(address);
    if (!response.ok) {
      return null;
    }
    const data = await response.json();

    let scorecard = null;
    if (data.scorecard) {
      scorecard = numberOrNull(data.scorecard.overallScore);
    }
    return {
      stars: numberOrNull(data.starsCount),
      forks: numberOrNull(data.forksCount),
      scorecard: scorecard,
    };
  } catch (error) {
    return null;
  }
}

// ---------- Cleaning ----------

// Is this account a bot? Bots are not real people, so we remove them. The brief asks for this.
// Not every bot has the type "Bot" (ClickHouse's robot-clickhouse does not), so we also check the name.
// A missing account (user = null, for example a deleted user) is not treated as a bot.
function isBot(user) {
  if (!user) {
    return false;
  }
  if (user.type === "Bot") {
    return true;
  }
  const login = user.login.toLowerCase();
  for (const suffix of config.bots.suffixes) {
    if (login.endsWith(suffix.toLowerCase())) {
      return true;
    }
  }
  for (const prefix of config.bots.prefixes) {
    if (login.startsWith(prefix.toLowerCase())) {
      return true;
    }
  }
  for (const name of config.bots.names) {
    if (login === name.toLowerCase()) {
      return true;
    }
  }
  return false;
}

// GitHub writes dates as text, for example "2026-12-01T10:00:00Z". We turn the text into a real Date,
// so the rules can calculate with it. If the date is missing or broken, we return null.
function toDate(text) {
  if (!text) {
    return null;
  }
  const date = new Date(text);
  if (isNaN(date.getTime())) {
    return null;
  }
  return date;
}

// The /pulls list has no comment count, but the /issues list has one for each pull request.
// This builds a lookup: PR number -> number of comments. Example: { 123: 0, 130: 4 }.
function getCommentsByNumber(rawIssues) {
  const commentsByNumber = {};
  for (const item of rawIssues) {
    if (item.pull_request) {
      commentsByNumber[item.number] = item.comments;
    }
  }
  return commentsByNumber;
}

// Cleans the raw pull requests. Returns the clean list, and counts of what we removed or skipped.
function cleanPulls(rawPulls, commentsByNumber) {
  const list = [];
  let botsRemoved = 0;
  let skipped = 0;

  for (const raw of rawPulls) {
    const createdAt = toDate(raw.created_at);
    if (createdAt === null) {
      skipped++; // no created date, so we cannot measure how old it is
      continue;
    }
    if (isBot(raw.user)) {
      botsRemoved++;
      continue;
    }

    // A pull request is "merged" when it has a merge date. Otherwise GitHub says "open" or "closed".
    let state = raw.state;
    if (raw.merged_at) {
      state = "merged";
    }

    // If the count is not in the pages we loaded, we do not know it. "null" means unknown. It does NOT mean 0.
    let comments = commentsByNumber[raw.number];
    if (comments === undefined) {
      comments = null;
    }

    list.push({
      number: raw.number,
      title: raw.title,
      url: raw.html_url,
      author: raw.user ? raw.user.login : "unknown",
      role: raw.author_association || "NONE", // OWNER, MEMBER, COLLABORATOR, CONTRIBUTOR, NONE ...
      createdAt: createdAt,
      mergedAt: toDate(raw.merged_at),
      state: state,
      comments: comments,
    });
  }
  return { list: list, botsRemoved: botsRemoved, skipped: skipped };
}

// Cleans the raw issues. The /issues list also holds pull requests, so we leave those out here.
function cleanIssues(rawIssues) {
  const list = [];
  let botsRemoved = 0;
  let skipped = 0;

  for (const raw of rawIssues) {
    if (raw.pull_request) {
      continue; // this is a pull request, not a real issue
    }
    const createdAt = toDate(raw.created_at);
    if (createdAt === null) {
      skipped++;
      continue;
    }
    if (isBot(raw.user)) {
      botsRemoved++;
      continue;
    }

    // We keep only the label names, for example ["bug", "documentation"].
    const labels = [];
    for (const label of raw.labels || []) {
      labels.push(label.name);
    }

    list.push({
      number: raw.number,
      title: raw.title,
      url: raw.html_url,
      author: raw.user ? raw.user.login : "unknown",
      role: raw.author_association || "NONE",
      createdAt: createdAt,
      comments: raw.comments,
      labels: labels,
    });
  }
  return { list: list, botsRemoved: botsRemoved, skipped: skipped };
}

// The issues list also holds the OPEN pull requests. Many of them are older than the newest 500 pull requests
// we load from the pulls list. WHY we keep them: the PRs that have waited longest are exactly the ones the
// Churn rule must see (Phase 2 plan, choice 2). The issues list gives us the same facts we need
// (number, author, role, date, comments), so this costs no extra request.
// The Churn rule later joins this list with the pulls list by number, so the same PR is never counted twice.
function cleanOpenPullsFromIssues(rawIssues) {
  const list = [];
  for (const raw of rawIssues) {
    if (!raw.pull_request) {
      continue; // a real issue, not a pull request
    }
    const createdAt = toDate(raw.created_at);
    if (createdAt === null || isBot(raw.user)) {
      continue; // the same cleaning as the pulls list (the counts were already made there)
    }
    list.push({
      number: raw.number,
      title: raw.title,
      url: raw.html_url,
      author: raw.user ? raw.user.login : "unknown",
      role: raw.author_association || "NONE",
      createdAt: createdAt,
      mergedAt: null,
      state: "open", // the issues list we load only has open items
      comments: raw.comments,
    });
  }
  return list;
}

// Cleans the raw releases. Draft releases are not public yet, so we leave them out.
function cleanReleases(rawReleases) {
  const list = [];
  let skipped = 0;

  for (const raw of rawReleases) {
    if (raw.draft) {
      continue;
    }
    const publishedAt = toDate(raw.published_at || raw.created_at);
    if (publishedAt === null) {
      skipped++;
      continue;
    }
    list.push({
      name: raw.name || raw.tag_name,
      tag: raw.tag_name,
      url: raw.html_url,
      publishedAt: publishedAt,
      // A pre-release is a test version (for example v2.14.0b1). The Regression rule must never treat it as
      // "the new version", so we keep this mark.
      prerelease: raw.prerelease === true,
    });
  }
  return { list: list, skipped: skipped };
}

// How far back does the data we loaded reach? A very busy repo fills 5 pages in a few hours, so we only
// see a short time. The rules in Phase 2 use this to show "limited history" instead of a wrong answer.
// hitPageLimit = true means the repo has older items that we did not load.
function getHistory(rawItems, hitPageLimit) {
  let oldest = null;
  for (const item of rawItems) {
    const createdAt = toDate(item.created_at);
    if (createdAt !== null && (oldest === null || createdAt < oldest)) {
      oldest = createdAt;
    }
  }

  let coversDays = null;
  if (oldest !== null) {
    coversDays = (Date.now() - oldest.getTime()) / MS_PER_DAY;
  }
  return { oldest: oldest, coversDays: coversDays, hitPageLimit: hitPageLimit };
}

// ---------- The one function the screen calls ----------

// Loads and cleans everything for one repo. fullName looks like "vitejs/vite".
// It returns:
//   repo      the name, e.g. "vitejs/vite"
//   pulls     clean pull requests: number, title, url, author, role, createdAt, mergedAt, state, comments
//             (state is "open", "closed" or "merged". comments is null when unknown)
//   issues    clean real issues: number, title, url, author, role, createdAt, comments, labels
//   releases  clean releases, newest first: name, tag, url, publishedAt, prerelease (true or false)
//   openPullsFromIssues  the open pull requests found in the issues list, in the same shape as "pulls"
//             (they reach further back than the pulls list; the Churn rule uses them)
//   history   how far back the loaded data reaches, for pulls and for issues: oldest, coversDays, hitPageLimit
//   project   facts from deps.dev: stars, forks, scorecard (a number from 0 to 10, or null). The whole thing
//             is null when deps.dev has nothing about the repo. The screen then shows "not available".
//   botsRemoved, skipped   how many items we removed as bots, and how many we skipped for a missing date
export async function senseRepo(fullName) {
  const parts = fullName.trim().split("/");
  if (parts.length !== 2 || parts[0] === "" || parts[1] === "") {
    throw new Error("Please type the repo as owner/name, for example vitejs/vite.");
  }
  const owner = parts[0];
  const repo = parts[1];

  // Step 2 of this stage: load the raw data.
  const rawPulls = await getAllPages(owner, repo, "pulls");
  const rawIssues = await getAllPages(owner, repo, "issues");

  // Releases: we only need the newest few, so one page is enough.
  const rawReleases = await getPage(owner, repo, "releases", 1, config.github.releasesToFetch);

  // The deps.dev facts. This call never fails the repo: at worst, project is null.
  const project = await getProject(owner, repo);

  // Step 3 of this stage: clean it.
  const commentsByNumber = getCommentsByNumber(rawIssues.items);
  const pulls = cleanPulls(rawPulls.items, commentsByNumber);
  const issues = cleanIssues(rawIssues.items);
  const releases = cleanReleases(rawReleases);

  return {
    repo: fullName,
    pulls: pulls.list,
    issues: issues.list,
    releases: releases.list,
    openPullsFromIssues: cleanOpenPullsFromIssues(rawIssues.items),
    history: {
      pulls: getHistory(rawPulls.items, rawPulls.hitPageLimit),
      issues: getHistory(rawIssues.items, rawIssues.hitPageLimit),
    },
    project: project,
    botsRemoved: pulls.botsRemoved + issues.botsRemoved,
    skipped: pulls.skipped + issues.skipped + releases.skipped,
  };
}
