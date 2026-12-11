// Thin server function (Vercel). GitHub proxy. Will forward GET requests to api.github.com and add GITHUB_TOKEN.
// Used by Stage 1 (Sense). Not implemented yet.

export default function handler(req, res) {
  res.status(501).json({ error: "Not implemented yet" });
}
