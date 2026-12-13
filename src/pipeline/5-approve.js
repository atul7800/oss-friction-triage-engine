// Stage 5: Approve. The person in the loop. Nothing leaves the app until the operator clicks Approve.
// The operator has three buttons for each signal:
//   Approve   send the message to the webhook address. Only if the send works does the status become "sent".
//   Snooze    hide the signal for a few days (config.approve.snoozeDays). Then it comes back by itself.
//   Override  dismiss the signal: "this is not a real problem".
// Restore puts a snoozed or overridden signal back in its queue. A sent message cannot be taken back, so a sent
// signal cannot be restored.
//
// ---------- What we save, and where ----------
// WHY save: after a reload the data loads again and the rules find the same signals again. Without a saved
// status, Sam's signal would come back as "new" and could be sent twice.
// WHERE: in localStorage, a small storage box inside the browser. It keeps data after a reload, but only on this
// computer and this browser (a known limit, written in the README).
// WHAT: one record per signal id. The id never changes for the same problem (see 2-detect.js), so we always find
// the record again. Example:
//   "churn:vitejs/vite:pr:123": { status: "sent", at: "2026-12-13T10:00:00.000Z", editedDraft: "Sam (4 ..." }
// A record can have:
//   status         "sent", "snoozed" or "overridden". No status means "new".
//   at             when the status was set (an ISO date text)
//   snoozedUntil   for "snoozed" only: when it comes back
//   editedDraft    the operator's own version of the message, if they changed it
//
// The functions below that change the saved records never change the old object. They return a new one.
// WHY: React only notices a change when it gets a new object, so the screen updates.

import { config } from "../config.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// ---------- Reading and writing localStorage ----------

// Reads all saved records. If nothing is saved yet, or the saved text is broken, we start empty instead of
// crashing the page.
export function loadSaved() {
  try {
    const text = window.localStorage.getItem(config.approve.storageKey);
    if (!text) {
      return {};
    }
    const saved = JSON.parse(text);
    if (saved && typeof saved === "object") {
      return saved;
    }
    return {};
  } catch (error) {
    return {};
  }
}

// Writes all records. localStorage can refuse (for example, it is full or blocked in a private window).
// Then we keep working; the status simply will not survive a reload.
export function writeSaved(saved) {
  try {
    window.localStorage.setItem(config.approve.storageKey, JSON.stringify(saved));
  } catch (error) {
    // Nothing else to do: the screen still works for this visit.
  }
}

// ---------- Reading one signal's status ----------

// Returns "new", "sent", "snoozed" or "overridden".
// A snooze that has ended counts as "new" again, so the signal returns to its queue by itself.
export function currentStatus(record, now) {
  if (!record || !record.status) {
    return "new";
  }
  if (record.status === "snoozed" && new Date(record.snoozedUntil).getTime() <= now.getTime()) {
    return "new";
  }
  return record.status;
}

// The message to show and send: the operator's edited version if there is one, otherwise the drafted one.
export function messageFor(signal, record) {
  if (record && typeof record.editedDraft === "string") {
    return record.editedDraft;
  }
  return signal.draft;
}

// ---------- Changing the saved records ----------

// Copies the records and changes only the one record with this id.
// "change" gets the old record (or an empty one) and returns the new one.
function updateRecord(saved, id, change) {
  const old = saved[id] || {};
  return { ...saved, [id]: change(old) };
}

// The operator typed in the message box.
export function saveEdit(saved, id, text) {
  return updateRecord(saved, id, (old) => ({ ...old, editedDraft: text }));
}

// The operator clicked "Reset message": forget the edit, so the drafted message shows again.
export function resetEdit(saved, id) {
  return updateRecord(saved, id, (old) => {
    const copy = { ...old };
    delete copy.editedDraft;
    return copy;
  });
}

// After a send that worked.
export function markSent(saved, id, now) {
  return updateRecord(saved, id, (old) => ({ ...old, status: "sent", at: now.toISOString() }));
}

// Snooze: hidden until now + snoozeDays.
export function markSnoozed(saved, id, now, snoozeDays) {
  const until = new Date(now.getTime() + snoozeDays * MS_PER_DAY);
  return updateRecord(saved, id, (old) => ({
    ...old,
    status: "snoozed",
    at: now.toISOString(),
    snoozedUntil: until.toISOString(),
  }));
}

export function markOverridden(saved, id, now) {
  return updateRecord(saved, id, (old) => ({ ...old, status: "overridden", at: now.toISOString() }));
}

// Restore: back to "new". The edited message is kept. A sent signal is never restored (it was really sent).
export function markRestored(saved, id) {
  return updateRecord(saved, id, (old) => {
    if (old.status === "sent") {
      return old;
    }
    const copy = { ...old };
    delete copy.status;
    delete copy.at;
    delete copy.snoozedUntil;
    return copy;
  });
}

// ---------- Sending (Approve) ----------

// What the webhook address receives (choice 3A): the message in "text", plus a few facts about the signal.
// WHY "text": Slack posts the field called "text" and ignores the rest. webhook.site shows everything, so a
// reviewer can see which signal the message came from.
export function buildPayload(signal, text) {
  return {
    text: text,
    signal: {
      id: signal.id,
      type: signal.type,
      repo: signal.repo,
      title: signal.title,
      score: signal.score,
      queue: signal.queue,
      link: signal.subject.url,
    },
  };
}

// Asks our server function to send the message. The browser does not send it to the webhook itself.
// WHY: Slack and many other services refuse messages that come straight from a web page (the CORS rule).
// Returns nothing when it worked. Throws an Error with a clear message when it did not, so the screen can show it
// and the status stays as it was.
export async function sendToWebhook(webhookUrl, signal, text) {
  let response;
  try {
    response = await fetch("/api/send-webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: webhookUrl, payload: buildPayload(signal, text) }),
    });
  } catch (error) {
    throw new Error("Could not reach our server. Is the app still running?");
  }

  let answer = {};
  try {
    answer = await response.json();
  } catch (error) {
    // The answer was not JSON. We still use the status number below.
  }
  if (!response.ok) {
    throw new Error(answer.error || "Sending failed (status " + response.status + ").");
  }
}
