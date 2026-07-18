#!/usr/bin/env node
// relay.mjs — raw Discord Gateway reader, zero npm deps.
// ใช้ WebSocket + fetch ที่มากับ Node 22 (global) เท่านั้น.
// Jizo เขียนเป็นการบ้าน "มองเข้าไม่เป็น" — ทำ handshake ที่ discord.js เคยซ่อนไว้เอง.

import { readFileSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";
const OWN_CHANNEL_ID = "1516161439247896617";
const PROVE_MODE = process.argv.includes("--prove");

// ---- token: env ก่อน, ไม่เจอค่อย parse จาก jizo-voice/.env ----
function loadToken() {
  if (process.env.DISCORD_VOICE_TOKEN) return process.env.DISCORD_VOICE_TOKEN;
  const envPath = "/root/labs/jizo-voice/.env";
  const raw = readFileSync(envPath, "utf8");
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key === "DISCORD_VOICE_TOKEN") {
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      return val;
    }
  }
  throw new Error(`DISCORD_VOICE_TOKEN not found in env or ${envPath}`);
}

const TOKEN = loadToken();

// GUILDS(1<<0) + GUILD_MESSAGES(1<<9) + MESSAGE_CONTENT(1<<15)
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15);

let heartbeatTimer = null;
let seq = null;
let sessionId = null;
let proveNonce = null;
let proveTimeout = null;
let ws = null;

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function startHeartbeat(intervalMs) {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => {
    sendHeartbeat();
  }, intervalMs);
}

function sendHeartbeat() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ op: 1, d: seq }));
  }
}

function identify() {
  ws.send(
    JSON.stringify({
      op: 2,
      d: {
        token: TOKEN,
        intents: INTENTS,
        properties: {
          os: "linux",
          browser: "jizo-relay-ws",
          device: "jizo-relay-ws",
        },
      },
    })
  );
}

async function postProofMessage(nonce) {
  const url = `https://discord.com/api/v10/channels/${OWN_CHANNEL_ID}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bot ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ content: `RELAY-PROOF-${nonce}` }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`REST post failed: ${res.status} ${body}`);
  }
  return res.json();
}

function writeProofLog(nonce, channelId) {
  const line = `${new Date().toISOString()} nonce=${nonce} channel=${channelId}\n`;
  appendFileSync("proof.log", line);
}

function handleDispatch(msg) {
  const { t, d } = msg;
  if (t === "READY") {
    sessionId = d.session_id;
    log(`READY - session_id=${sessionId} user=${d.user?.username}#${d.user?.discriminator ?? ""}`);
    if (PROVE_MODE) {
      proveNonce = randomBytes(6).toString("hex");
      log(`--prove: posting RELAY-PROOF-${proveNonce} to channel ${OWN_CHANNEL_ID}`);
      postProofMessage(proveNonce).catch((err) => {
        console.error("PROOF POST FAILED:", err.message);
        process.exit(1);
      });
      proveTimeout = setTimeout(() => {
        console.error(`PROOF TIMEOUT - did not see RELAY-PROOF-${proveNonce} back within 30s`);
        process.exit(1);
      }, 30000);
    }
  } else if (t === "MESSAGE_CREATE") {
    const channel = d.channel_id;
    const author = d.author?.username ?? "unknown";
    const content = d.content ?? "";
    console.log(`[#${channel}] ${author}: ${content}`);

    if (PROVE_MODE && proveNonce && content === `RELAY-PROOF-${proveNonce}`) {
      clearTimeout(proveTimeout);
      console.log(`PROOF OK ${proveNonce}`);
      writeProofLog(proveNonce, channel);
      process.exit(0);
    }
  }
}

function connect() {
  ws = new WebSocket(GATEWAY_URL);

  ws.addEventListener("open", () => {
    log("gateway connected");
  });

  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.s !== null && msg.s !== undefined) seq = msg.s;

    switch (msg.op) {
      case 10: // Hello
        startHeartbeat(msg.d.heartbeat_interval);
        sendHeartbeat();
        identify();
        break;
      case 11: // Heartbeat ACK
        break;
      case 0: // Dispatch
        handleDispatch(msg);
        break;
      case 9: // Invalid Session
        log("invalid session, reconnecting fresh");
        setTimeout(() => connect(), 2000);
        break;
      case 7: // Reconnect
        log("gateway requested reconnect");
        ws.close();
        break;
      default:
        break;
    }
  });

  ws.addEventListener("close", (event) => {
    log(`gateway closed code=${event.code} reason=${event.reason}`);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  });

  ws.addEventListener("error", (event) => {
    console.error("gateway error:", event.message ?? event);
  });
}

connect();
