// The top of the screen: the box to analyse any public repo, and the field for the webhook address.
// WHY both are here: the brief asks for both on the first screen, and the operator needs them before anything else.

import { useState } from "react";

export default function TopBar({ onAnalyze, isLoading, webhookUrl, onWebhookUrl }) {
  // The text in the repo box. It lives here because nothing else needs it until Analyze is clicked.
  const [typed, setTyped] = useState("");

  function analyze(event) {
    event.preventDefault(); // stop the browser from reloading the page when the form is sent
    const name = typed.trim();
    if (name !== "") {
      onAnalyze(name);
      setTyped("");
    }
  }

  return (
    <div className="topbar">
      {/* A form, so pressing Enter in the box also clicks Analyze. */}
      <form className="row" onSubmit={analyze}>
        <label htmlFor="repo-box">Repo</label>
        <input
          id="repo-box"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="owner/repo, for example ClickHouse/ClickHouse"
        />
        <button type="submit" disabled={isLoading}>
          {isLoading ? "Loading..." : "Analyze"}
        </button>
      </form>
      <div className="row">
        <label htmlFor="webhook-box">Webhook</label>
        <input
          id="webhook-box"
          value={webhookUrl}
          onChange={(event) => onWebhookUrl(event.target.value)}
          placeholder="https://webhook.site/... or a Slack webhook address"
        />
      </div>
    </div>
  );
}
