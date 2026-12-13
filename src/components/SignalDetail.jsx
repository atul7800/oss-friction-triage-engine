// The detail box of one signal. It shows why the rule fired, the numbers, the score's maths, the message box,
// and the three buttons.
// WHY: the brief says the operator must be able to check a problem and its maths before anything is sent.
// Nothing new is worked out here. This box only shows what Stages 2, 3 and 4 made.

// Plain names for the measured numbers (signal.metrics), so the operator does not read code names.
const METRIC_NAMES = {
  recentMedianHours: "Recent median merge time (hours)",
  baselineMedianHours: "Normal median merge time (hours)",
  ratio: "Times slower",
  recentCount: "Recent accepted PRs",
  baselineCount: "Accepted PRs in the period before",
  daysWaiting: "Days waited",
  mergedBefore: "Accepted PRs before",
  comments: "Comments",
  role: "GitHub role",
  openedAt: "Opened on",
  release: "Release",
  releasedAt: "Released on",
  beforeCount: "Bug reports before",
  afterCount: "Bug reports after",
  afterDays: "Days after the release so far",
  beforeRate: "Bug reports a day, before",
  afterRate: "Bug reports a day, after",
};

// Writes a saved status as one line, e.g. "Sent on 2026-12-13 10:00".
function statusText(status, record) {
  const when = record && record.at ? record.at.slice(0, 16).replace("T", " ") + " UTC" : "";
  if (status === "sent") {
    return "Sent on " + when + ".";
  }
  if (status === "snoozed") {
    return "Snoozed until " + record.snoozedUntil.slice(0, 10) + ".";
  }
  if (status === "overridden") {
    return "Overridden (dismissed) on " + when + ".";
  }
  return "";
}

export default function SignalDetail({
  signal,
  status,
  record,
  message,
  onEdit,
  onResetMessage,
  onApprove,
  onSnooze,
  onOverride,
  isSending,
  sendError,
  hasWebhook,
  snoozeDays,
}) {
  if (!signal) {
    return (
      <div className="detail empty">
        <p>Click a problem on the left to see why it was found, its maths and its message.</p>
      </div>
    );
  }

  const isNew = status === "new";
  const isEdited = record && typeof record.editedDraft === "string";

  return (
    <div className="detail">
      <h2>{signal.title}</h2>
      <p>
        <b>
          {signal.queue}, score {signal.score}
        </b>{" "}
        · {signal.repo} · <a href={signal.subject.url} target="_blank" rel="noreferrer">open on GitHub</a>
      </p>

      <h3>Why it was found</h3>
      <p>{signal.reason}</p>

      <h3>The numbers</h3>
      <table>
        <tbody>
          {Object.keys(signal.metrics).map((key) => (
            <tr key={key}>
              <td>{METRIC_NAMES[key] || key}</td>
              <td>{String(signal.metrics[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {signal.links.length > 0 && (
        <ul>
          {signal.links.map((link) => (
            <li key={link.url}>
              <a href={link.url} target="_blank" rel="noreferrer">
                {link.text}
              </a>
            </li>
          ))}
        </ul>
      )}

      <h3>How the score was worked out</h3>
      <p className="math">{signal.math}</p>

      <h3>Message</h3>
      {/* The operator can type here. Every change is saved at once (see App.jsx), so it survives a reload. */}
      <textarea value={message} onChange={(event) => onEdit(event.target.value)} rows={8} disabled={!isNew} />
      {isEdited && isNew && (
        <button className="link-button" onClick={onResetMessage}>
          Reset message
        </button>
      )}

      {isNew ? (
        <div className="actions">
          {/* Approve is disabled without a webhook address, and while a send is running (no double send). */}
          <button className="approve" onClick={onApprove} disabled={!hasWebhook || isSending}>
            {isSending ? "Sending..." : "Approve and send"}
          </button>
          <button onClick={onSnooze} disabled={isSending}>
            Snooze {snoozeDays} days
          </button>
          <button onClick={onOverride} disabled={isSending}>
            Override
          </button>
          {!hasWebhook && <p className="hint">Paste a webhook address at the top to enable Approve.</p>}
          {sendError && <p className="error">Not sent: {sendError}</p>}
        </div>
      ) : (
        <p className="status-line">{statusText(status, record)}</p>
      )}
    </div>
  );
}
