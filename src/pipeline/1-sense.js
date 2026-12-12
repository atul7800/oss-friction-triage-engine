// Stage 1: Sense. Loads the pull requests, issues and releases of one repo from our /api/github function.
// This step only collects the raw data. Cleaning it (PR/issue split, bots, dates) is added in the next step.

import { config } from "../config.js";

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

// Loads everything we need for one repo. fullName looks like "vitejs/vite".
export async function senseRepo(fullName) {
  const parts = fullName.trim().split("/");
  if (parts.length !== 2 || parts[0] === "" || parts[1] === "") {
    throw new Error("Please type the repo as owner/name, for example vitejs/vite.");
  }
  const owner = parts[0];
  const repo = parts[1];

  const pulls = await getAllPages(owner, repo, "pulls");
  const issues = await getAllPages(owner, repo, "issues");

  // Releases: we only need the newest few, so one page is enough.
  const releases = await getPage(owner, repo, "releases", 1, config.github.releasesToFetch);

  return {
    repo: fullName,
    pulls: pulls.items,
    pullsHitPageLimit: pulls.hitPageLimit,
    issues: issues.items, // this list still has pull requests in it. The next step separates them.
    issuesHitPageLimit: issues.hitPageLimit,
    releases: releases,
  };
}
