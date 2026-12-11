// Thin server function (Vercel). Webhook sender. Will POST the approved message to the operator's webhook URL.
// Used by Stage 5 (Approve). Not implemented yet.

export default function handler(req, res) {
  res.status(501).json({ error: "Not implemented yet" });
}
