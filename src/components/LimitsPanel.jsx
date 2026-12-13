// The limits panel. The operator changes a limit here, and the app runs the rules again on the data it already
// loaded (it does not ask GitHub again), so the queues update at once.
// WHY: the brief says the operator can change the limits and see what happens.
// Changes last until the page is reloaded (choice 4A). To change a limit for good, edit config.js.

// The limits shown on the screen: [group in config.rules, name, plain label].
const FIELDS = [
  ["churn", "slaDays", "Waiting rule: limit in days"],
  ["churn", "maxDays", "Waiting rule: skip items older than (days)"],
  ["churn", "minMergedBefore", "Waiting rule: accepted PRs to count as a repeat contributor"],
  ["bottleneck", "mergeTimeMultiplier", "Slow-team rule: times slower than normal"],
  ["bottleneck", "recentDays", "Slow-team rule: recent period (days)"],
  ["bottleneck", "baselineDays", "Slow-team rule: normal period reaches back (days)"],
  ["bottleneck", "minRecentMerged", "Slow-team rule: fewest recent accepted PRs"],
  ["bottleneck", "minBaselineMerged", "Slow-team rule: fewest accepted PRs in the normal period"],
  ["regression", "bugSpikeMultiplier", "Release rule: times more bug reports"],
  ["regression", "minBugsAfter", "Release rule: fewest bug reports after"],
  ["regression", "afterDays", "Release rule: days after the release"],
  ["regression", "beforeDays", "Release rule: days before the release"],
  ["queues", "high", "Queue: High from score"],
  ["queues", "medium", "Queue: Medium from score"],
];

export default function LimitsPanel({ rules, onChange, onReset, resetCount }) {
  // When a box holds a number above 0, we pass it on. An empty box or 0 is ignored, so the rules never run
  // with a broken limit while the operator is still typing.
  function change(group, name, text) {
    const value = Number(text);
    if (text !== "" && Number.isFinite(value) && value > 0) {
      onChange(group, name, value);
    }
  }

  return (
    // <details> is a box the operator can open and close. It starts closed, so the queues stay on top.
    <details className="limits">
      <summary>Limits (change them to see the queues update)</summary>
      {/* key={resetCount}: after "Reset to defaults" React builds fresh boxes that show the default values. */}
      <div className="limits-grid" key={resetCount}>
        {FIELDS.map(([group, name, label]) => (
          <label key={group + "." + name}>
            <span>{label}</span>
            <input
              type="number"
              min="0"
              step="any"
              defaultValue={rules[group][name]}
              onChange={(event) => change(group, name, event.target.value)}
            />
          </label>
        ))}
      </div>
      <button onClick={onReset}>Reset to defaults</button>
    </details>
  );
}
