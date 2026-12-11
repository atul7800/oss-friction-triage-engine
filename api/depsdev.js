// Thin server function (Vercel). deps.dev proxy. Will forward GET requests to api.deps.dev.
// Used by Stage 1 (Sense). Not implemented yet.

export default function handler(req, res) {
  res.status(501).json({ error: "Not implemented yet" });
}
