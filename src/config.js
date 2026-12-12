// All tunable values live here. Nothing else in the code should contain magic numbers.
// Not a pipeline stage. Used by every stage. Thresholds are added as each rule is built.

export const config = {
  // Repos loaded on start. Any public owner/repo can also be typed into the input box.
  repos: ["langchain-ai/langchain", "pydantic/pydantic", "vitejs/vite"],

  // How much data Stage 1 asks GitHub for.
  github: {
    perPage: 100, // items on one page. 100 is the most GitHub allows.
    maxPages: 5, // most pages we load for pulls and for issues. This stops a very busy repo from using up our requests.
    releasesToFetch: 10, // how many of the newest releases we read.
  },

  // A login is treated as a bot if it matches any of these (checked in Stage 1).
  bots: {
    suffixes: ["[bot]"],
    prefixes: ["robot-"],
    names: ["dependabot", "renovate", "github-actions", "Copilot"],
  },
};
