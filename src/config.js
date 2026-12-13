// This is the settings file. Every value we may want to change (repo names, bot names, page limits, rule limits, and
// the Approve settings) lives here.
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
      maintainerRoles: ["OWNER", "MEMBER", "COLLABORATOR"], // PRs opened by these people are not counted: we measure
      // how long OUTSIDERS wait for the maintainers, not how fast maintainers accept their own work
    },

    // Rule 2, Silent Contributor Churn: "a helper who has helped before is being ignored".
    churn: {
      slaDays: 7, // a problem when an item has waited MORE than 7 full days with 0 comments
      maxDays: 60, // items that waited more than 60 days are skipped: they are already abandoned, too late for a
      // friendly check-in (the real-data run found PRs waiting 900 days that crowded out the useful ones)
      minMergedBefore: 2, // a "repeat contributor" has at least this many accepted PRs that we can SEE in the loaded
      // data. GitHub's CONTRIBUTOR label alone is not enough: it is also given to current and former staff.
      maintainerRoles: ["OWNER", "MEMBER", "COLLABORATOR"], // people with these roles run the project, so we skip them
      bonusPerMerged: 5, // extra score points for each earlier accepted PR (Stage 3)
      maxBonus: 25, // the extra points stop here, so the waiting time always counts more
      fullScoreAt: 2, // the waiting part of the score reaches 100 at 2 times the limit (14 days for a 7-day limit).
      // WHY not the shared 5 below: the brief's own example (4 accepted PRs, 10 days with no reply) must be High.
      // With 5 it scored 31 (Medium); with 2 it scores 63 (High). The 60-day skip above keeps very old waits out,
      // so they no longer pile up at 100.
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
      // A repo that is not listed uses the default: a version number such as "v7.3.0" or "0.115.2", with any
      // count of numbers and an optional word after a dash, such as ClickHouse's "v26.11.18.10-stable".
      // Add-ons like "create-vite@9.3.3" still do not match. Test versions are skipped by GitHub's pre-release mark.
      // Patterns are written as text, so they are easy to edit.
      defaultReleaseTag: "^v?\\d+(\\.\\d+)+(-[a-z]+)?$",
      mainReleaseTag: {
        "langchain-ai/langchain": "^langchain==\\d", // langchain's main tags look like "langchain==1.2.0"
      },
    },

    // Stage 3, the score. It says how far a signal is on the way from its limit (0 points) to this many times its
    // limit (100 points). With 5 and the slow-team limit of 2 times: 2 times slower = 0 points, 10 times slower =
    // 100 points. It was 2 at first, but on real data almost every signal then scored 100, so the queues could not
    // tell them apart. The waiting rule uses its own value (rules.churn.fullScoreAt = 2), see above.
    score: {
      fullScoreAt: 5, // used by the slow-team and release rules. The waiting rule has its own (churn.fullScoreAt).
    },

    // Stage 3, the queues. The score goes from 0 to 100.
    queues: {
      high: 60, // a score of 60 or more goes to High
      medium: 30, // 30 to 59 goes to Medium. Below 30 goes to Low (the brief's "Noise").
    },
  },

  // Stage 5, Approve: the operator's buttons (Approve, Snooze, Override) and the send function.
  approve: {
    snoozeDays: 7, // Snooze hides a signal for this many days. After that it comes back by itself, if the rule
    // still finds it. WHY not forever: "snooze" means "remind me later". Hiding forever is what Override is for.
    maxMessageLength: 4000, // the longest message we send. Slack cuts very long messages, and this also stops
    // someone from using our server to send huge texts.
    sendTimeoutSeconds: 10, // how long the server waits for the webhook address to answer before it gives up
    storageKey: "oss-triage-engine:saved", // the name under which the browser keeps the saved status (localStorage)
  },
};
