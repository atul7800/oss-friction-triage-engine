// The Done list: signals the operator already handled (sent, snoozed or overridden).
// WHY: so the operator can see what was done, and undo a Snooze or an Override with Restore.
// A sent signal has no Restore, because a sent message cannot be taken back.

export default function DoneList({ items, onSelect, onRestore }) {
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="done">
      <h2>Done ({items.length})</h2>
      {items.map(({ signal, status }) => (
        <div key={signal.id} className="done-line">
          <span className={"badge badge-" + status}>{status}</span>
          <button className="link-button" onClick={() => onSelect(signal.id)}>
            {signal.repo}: {signal.title}
          </button>
          {status !== "sent" && <button onClick={() => onRestore(signal.id)}>Restore</button>}
        </div>
      ))}
    </section>
  );
}
