// This is the settings file. Every value we may want to change (repo names, bot names, page limits, and later the rule limits) lives here.
// To change a setting, edit it here and nowhere else. This is not a pipeline stage: the stages only read from it.

export const config = {
  // Repos loaded on start. Any public owner/repo can also be typed into the input box.
  repos: ["langchain-ai/langchain", "pydantic/pydantic", "vitejs/vite"],

  // How much data Stage 1 asks GitHub for.
  github: {
    perPage: 100, // items on one page. 100 is the most GitHub allows.
    maxPages: 5, // most pages we load for pulls and for issues. This stops a very busy repo from using up our requests.
    releasesToFetch: 50, // how many of the newest releases we read. 50, not 10: in a repo that also publishes
    // small add-ons (vite, langchain), the last 10 releases can all be add-ons, and then the main release is missing.
    // 50 still fits in one request (GitHub allows up to 100 per page).
  },

  // A login is treated as a bot if it matches any of these (checked in Stage 1).
  bots: {
    suffixes: ["[bot]"],
    prefixes: ["robot-"],
    names: ["dependabot", "renovate", "github-actions", "Copilot"],
  },

  // The limits of the three rules (Stage 2) and the queue cutoffs (Stage 3).
  // WHY they are all here: the brief asks that limits are easy to change, and in Phase 3 the operator will change
  // these same values on the screen. One place means one place to look.
  rules: {
    // Rule 1, Maintainer Bottleneck: "the team got slow at accepting code".
    bottleneck: {
      recentDays: 14, // "recent" = PRs accepted (merged) in the last 14 days
      baselineDays: 56, // "normal" = PRs accepted 15 to 56 days ago
      mergeTimeMultiplier: 2, // a problem when recent is 2 times slower than normal, or more
      minRecentMerged: 5, // fewer recent accepted PRs than this: too few to trust, so a note, not a problem
      minBaselineMerged: 10, // the same for the "normal" period
    },

    // Rule 2, Silent Contributor Churn: "a helper who has helped before is being ignored".
    churn: {
      slaDays: 7, // a problem when an item has waited MORE than 7 full days with 0 comments
      minMergedBefore: 2, // a "repeat contributor" has at least this many accepted PRs in the loaded data...
      // ...or has the GitHub role CONTRIBUTOR (GitHub's own label for "has had code accepted here before").
      maintainerRoles: ["OWNER", "MEMBER", "COLLABORATOR"], // people with these roles run the project, so we skip them
      bonusPerMerged: 5, // extra score points for each earlier accepted PR (Stage 3)
      maxBonus: 25, // the extra points stop here, so the waiting time always counts more
    },

    // Rule 3, Post-Release Regression: "a new version broke something".
    regression: {
      afterDays: 7, // count bug reports in the 7 days after the release
      beforeDays: 28, // and compare with the 28 days before it
      bugSpikeMultiplier: 2, // a problem when bug reports per day are 2 times higher after, or more
      minBugsAfter: 3, // and at least 3 bug reports came after the release
      bugLabelWord: "bug", // an issue is a bug report when one of its labels contains this word (capitals ignored)

      // Which release counts as "the new version". Some repos also publish small add-ons, and we must not blame
      // all new bugs on an add-on. A release counts only if its tag matches the repo's pattern below.
      // A repo that is not listed uses the default: a plain version number such as "v7.3.0" or "0.115.2".
      // Patterns are written as text, so they are easy to edit.
      defaultReleaseTag: "^v?\\d+\\.\\d+(\\.\\d+)?$",
      mainReleaseTag: {
        "langchain-ai/langchain": "^langchain==\\d", // langchain's main tags look like "langchain==1.2.0"
      },
    },

    // Stage 3, the queues. The score goes from 0 to 100.
    queues: {
      high: 60, // a score of 60 or more goes to High
      medium: 30, // 30 to 59 goes to Medium. Below 30 goes to Low (the brief's "Noise").
    },
  },
};
