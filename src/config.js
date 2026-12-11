// All tunable values live here. Nothing else in the code should contain magic numbers.
// Not a pipeline stage. Used by every stage. Thresholds are added as each rule is built.

export const config = {
  // Repos loaded on start. Any public owner/repo can also be typed into the input box.
  repos: ["langchain-ai/langchain", "pydantic/pydantic", "vitejs/vite"],

  // A login is treated as a bot if it matches any of these (checked in Stage 1).
  bots: {
    suffixes: ["[bot]"],
    prefixes: ["robot-"],
    names: ["dependabot", "renovate", "github-actions", "Copilot"],
  },
};
