// A small server function (Vercel), like api/github.js. It asks deps.dev for one repo's facts:
// stars, forks and the OpenSSF Scorecard. deps.dev is a free service from Google and needs no token.
// Used by Stage 1 (Sense). Only the project address is used, as the brief asks and nothing more.

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Only GET is allowed." });
    return;
  }

  // Same safety check as in api/github.js: only normal characters in owner and repo.
  // (Each file does its own check, so each one is safe even if used alone.)
  const { owner, repo } = req.query;
  const safeName = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
  if (!safeName.test(owner || "") || !safeName.test(repo || "")) {
    res.status(400).json({ error: "Bad request: need owner and repo." });
    return;
  }

  // deps.dev wants the project written as "github.com/owner/repo", with the slashes turned into %2F.
  const projectId = encodeURIComponent("github.com/" + owner + "/" + repo);
  const url = "https://api.deps.dev/v3alpha/projects/" + projectId;

  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    res.status(502).json({ error: "Could not reach deps.dev." });
    return;
  }

  if (response.ok) {
    const data = await response.json();
    res.status(200).json(data);
    return;
  }

  // deps.dev does not know every repo. 404 means it has nothing about this one.
  if (response.status === 404) {
    res.status(404).json({ error: "deps.dev has no data for " + owner + "/" + repo });
    return;
  }

  res.status(502).json({ error: "deps.dev returned an error (status " + response.status + ")." });
}
