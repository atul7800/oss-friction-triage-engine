// Stage 3: Decide. Gives each signal a score from 0 to 100, writes the score's working as text, and puts the
// signal in a queue: High, Medium or Low.
// WHY: the operator cannot read every signal. The score puts the worst ones first, and the queues group them.
//
// The score says how far the signal is on the way from its limit (0 points) to "fullScoreAt" times its limit
// (100 points). With fullScoreAt = 5:
//     (measured - limit) / (limit * (5 - 1)) * 100
// WHY this way: the three rules measure different things (times slower, days, bug reports per day). They cannot
// be compared directly, but "11% of the way" can be compared with "40% of the way".
// Exactly at the limit gives 0. Five times the limit gives 100. The score never goes above 100.
// For the Churn rule only, we add extra points for each earlier accepted PR, because losing a proven helper
// costs more. Those points stop at a maximum, so the waiting time always counts more.

// Rounds to 2 numbers after the dot, e.g. 1.4286 -> 1.43. Two, not one, because bug reports per day can be
// small numbers like 0.07, and rounding those to 0.1 would make the written working look wrong.
function round2(number) {
  return Math.round(number * 100) / 100;
}

// For each type of signal: what was measured, what the limit was, and the words to describe them.
function measuredAndLimit(signal, rules) {
  const m = signal.metrics;
  if (signal.type === "bottleneck") {
    return {
      measured: m.ratio,
      limit: rules.bottleneck.mergeTimeMultiplier,
      intro:
        "Recent median " + m.recentMedianHours + " h ÷ normal median " + m.baselineMedianHours + " h = " + m.ratio +
        " times slower. The limit is " + rules.bottleneck.mergeTimeMultiplier + " times.",
    };
  }
  if (signal.type === "churn") {
    return {
      measured: m.daysWaiting,
      limit: rules.churn.slaDays,
      intro: "Waited " + m.daysWaiting + " days. The limit is " + rules.churn.slaDays + " days.",
    };
  }
  // regression: the limit is "2 times the rate before", so the limit itself is a number of bug reports per day.
  const limitRate = rules.regression.bugSpikeMultiplier * m.beforeRate;
  return {
    measured: m.afterRate,
    limit: limitRate,
    intro:
      "After the release: " + m.afterRate + " bug reports a day. Before: " + m.beforeRate + " a day, so the limit is " +
      rules.regression.bugSpikeMultiplier + " × " + m.beforeRate + " = " + round2(limitRate) + " a day.",
  };
}

// Works out the score, the working as text, and the queue for one signal. Returns a new signal with those
// three fields added (the old fields stay as they are).
export function decideSignal(signal, rules) {
  const { measured, limit, intro } = measuredAndLimit(signal, rules);

  // Part 1: how far on the way from the limit (0) to fullScoreAt times the limit (100).
  // The "room" is the distance between those two points. With a 7-day limit: 7 × (5 − 1) = 28 days.
  // The waiting rule has its own "full score at" (see config.js), the other two rules share rules.score.fullScoreAt.
  const fullScoreAt = signal.type === "churn" ? rules.churn.fullScoreAt : rules.score.fullScoreAt;
  const steps = fullScoreAt - 1;
  const room = limit * steps;
  const percentPast = Math.round(((measured - limit) / room) * 100);
  let math =
    intro + " Room from the limit to " + fullScoreAt + " times the limit: " + round2(limit) + " × " + steps +
    " = " + round2(room) + ". Past the limit: (" + round2(measured) + " − " + round2(limit) + ") ÷ " + round2(room) +
    " × 100 = " + percentPast + ".";

  // Part 2 (Churn only): extra points for a proven helper.
  let bonus = 0;
  if (signal.type === "churn") {
    const merged = signal.metrics.mergedBefore;
    bonus = Math.min(merged * rules.churn.bonusPerMerged, rules.churn.maxBonus);
    math +=
      " Extra points: " + merged + " accepted PRs × " + rules.churn.bonusPerMerged + " = " +
      merged * rules.churn.bonusPerMerged;
    if (bonus < merged * rules.churn.bonusPerMerged) {
      math += ", capped at " + rules.churn.maxBonus;
    }
    math += ".";
  }

  // Total, capped at 100.
  const total = percentPast + bonus;
  const score = Math.min(total, 100);
  if (bonus > 0) {
    math += " Total " + percentPast + " + " + bonus + " = " + total + ".";
  }
  if (total > 100) {
    math += " Capped at 100.";
  }

  // The queue depends only on the score.
  let queue = "Low";
  if (score >= rules.queues.high) {
    queue = "High";
    math += " Score " + score + " is " + rules.queues.high + " or more, so High.";
  } else if (score >= rules.queues.medium) {
    queue = "Medium";
    math += " Score " + score + " is " + rules.queues.medium + " to " + (rules.queues.high - 1) + ", so Medium.";
  } else {
    math += " Score " + score + " is below " + rules.queues.medium + ", so Low.";
  }

  // overLimit: how far past the limit, as a plain number with no rounding and no cap of 100. It is only used to
  // order signals that have the same score: the one further past its limit comes first (for example, the longer wait).
  const overLimit = (measured - limit) / limit;

  return { ...signal, score: score, math: math, queue: queue, overLimit: overLimit };
}

// Highest score first. When two scores are the same, the one further past its limit comes first.
export function byScore(a, b) {
  return b.score - a.score || b.overLimit - a.overLimit;
}

// Decides every signal, and sorts them so the highest score comes first.
export function decideAll(signals, rules) {
  const decided = signals.map((signal) => decideSignal(signal, rules));
  decided.sort(byScore);
  return decided;
}
