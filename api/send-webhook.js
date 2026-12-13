// This file is a small SERVER function. It runs on Vercel's computers, not inside the user's browser.
// It is used by Stage 5 (Approve): when the operator clicks Approve, the browser asks this function to send the
// message, and this function sends it to the operator's webhook address.
//
// WHY the server sends it, not the browser: Slack and many other services refuse messages that come straight from
// a web page. This browser safety rule is called CORS. Our server is not a web page, so it can send.
//
// WHY so many checks: anyone on the internet can open our live link and call this function with any address.
// Without the checks, someone could use our server to reach addresses that should stay private (our own
// computer, or a private network), or to send huge messages.

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { config } from "../src/config.js";

// Is this IP address private, meaning "inside" a computer or a home or company network, not the public internet?
// Examples: 127.0.0.1 (this computer), 192.168.1.5 (a home network), 169.254.169.254 (a cloud server's own
// secret settings address). We refuse all of these.
function isPrivateAddress(ip) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || // "this network"
      a === 10 || // private network
      a === 127 || // this computer
      (a === 100 && b >= 64 && b <= 127) || // shared network inside an internet provider
      (a === 169 && b === 254) || // link-local, includes cloud settings addresses
      (a === 172 && b >= 16 && b <= 31) || // private network
      (a === 192 && b === 168) || // private network
      a >= 224 // multicast and reserved
    );
  }
  // IPv6, the newer, longer kind of address.
  const lower = ip.toLowerCase();
  if (lower.startsWith("::ffff:")) {
    // An IPv4 address written in IPv6 form, e.g. "::ffff:127.0.0.1". Check the IPv4 part.
    // The browser's URL reader may rewrite it as two hex groups, "::ffff:7f00:1", so we turn that back first.
    const rest = lower.slice(7);
    if (isIP(rest) === 4) {
      return isPrivateAddress(rest);
    }
    const groups = rest.split(":").map((group) => parseInt(group, 16));
    if (groups.length === 2 && groups.every((n) => n >= 0 && n <= 0xffff)) {
      return isPrivateAddress([groups[0] >> 8, groups[0] & 255, groups[1] >> 8, groups[1] & 255].join("."));
    }
    return true; // a form we do not understand: refuse it, to be safe
  }
  return (
    lower === "::" ||
    lower === "::1" || // this computer
    lower.startsWith("fc") ||
    lower.startsWith("fd") || // private network
    lower.startsWith("fe80") // link-local
  );
}

// Checks the webhook address. Returns an error text, or null when the address is fine.
async function checkAddress(text) {
  let url;
  try {
    url = new URL(text);
  } catch (error) {
    return "The webhook address is not a valid web address.";
  }
  if (url.protocol !== "https:") {
    return "The webhook address must start with https://";
  }
  // A web address cannot carry a user name or password here. It is never needed for a webhook.
  if (url.username || url.password) {
    return "The webhook address must not contain a user name or password.";
  }

  // The host is the part after https://, e.g. "webhook.site". Square brackets are taken off IPv6 hosts.
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    return "The webhook address must be a public address, not this computer or a private network.";
  }

  // A name like "webhook.site" is turned into IP addresses by DNS (the internet's phone book). We check every
  // address it points to, so a name that points to a private address is refused too.
  let addresses = [];
  if (isIP(host)) {
    addresses = [host];
  } else {
    try {
      const found = await lookup(host, { all: true });
      addresses = found.map((entry) => entry.address);
    } catch (error) {
      return "The webhook address could not be found. Please check it.";
    }
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    return "The webhook address must be a public address, not this computer or a private network.";
  }
  return null;
}

// Checks the message and builds exactly what we send. Returns { error } or { body }.
// We copy only the fields we know, so the browser cannot make our server send anything else.
function buildBody(payload) {
  if (!payload || typeof payload.text !== "string" || payload.text.trim() === "") {
    return { error: "The message is empty." };
  }
  if (payload.text.length > config.approve.maxMessageLength) {
    return { error: "The message is too long: the most is " + config.approve.maxMessageLength + " characters." };
  }
  const body = { text: payload.text };
  const signal = payload.signal;
  if (signal && typeof signal === "object") {
    body.signal = {};
    for (const key of ["id", "type", "repo", "title", "score", "queue", "link"]) {
      const value = signal[key];
      if (typeof value === "string" || typeof value === "number") {
        body.signal[key] = value;
      }
    }
  }
  return { body: body };
}

export default async function handler(req, res) {
  // POST means "please do something", here "please send this". Reading data (GET) makes no sense here.
  if (req.method !== "POST") {
    res.status(405).json({ error: "Only POST is allowed." });
    return;
  }

  // The browser sends { url, payload }. Vercel usually turns the JSON text into an object for us. If it did not,
  // we do it ourselves.
  let input = req.body;
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch (error) {
      input = null;
    }
  }
  if (!input || typeof input.url !== "string") {
    res.status(400).json({ error: "Please paste a webhook address first." });
    return;
  }

  const built = buildBody(input.payload);
  if (built.error) {
    res.status(400).json({ error: built.error });
    return;
  }
  const addressError = await checkAddress(input.url.trim());
  if (addressError) {
    res.status(400).json({ error: addressError });
    return;
  }

  // Send it. We wait at most sendTimeoutSeconds. AbortController is the standard way to stop a fetch that takes
  // too long. redirect: "manual" means we do not follow a "go to another address" answer, because that other
  // address was never checked.
  const seconds = config.approve.sendTimeoutSeconds;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), seconds * 1000);
  let response;
  try {
    response = await fetch(input.url.trim(), {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "oss-friction-triage-engine" },
      body: JSON.stringify(built.body),
      signal: controller.signal,
      redirect: "manual",
    });
  } catch (error) {
    if (error.name === "AbortError") {
      res.status(504).json({ error: "The webhook address did not answer within " + seconds + " seconds." });
    } else {
      res.status(502).json({ error: "Could not reach the webhook address." });
    }
    return;
  } finally {
    clearTimeout(timer);
  }

  // Any status from 200 to 299 means the receiver accepted the message.
  if (response.ok) {
    res.status(200).json({ ok: true, status: response.status });
    return;
  }
  if (response.status >= 300 && response.status < 400) {
    res.status(502).json({ error: "The webhook address tried to send us to another address. Please use the final address." });
    return;
  }
  res.status(502).json({ error: "The webhook address answered with error " + response.status + "." });
}
