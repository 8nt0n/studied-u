#!/usr/bin/env node
// Prints the DeepSeek balance (free call, GET /user/balance). Reads .env.local, never prints the key.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const m = /^\s*DEEPSEEK_API_KEY\s*=\s*(.*?)\s*$/m.exec(readFileSync(join(root, ".env.local"), "utf8"));
const key = m?.[1]?.replace(/^["']|["']$/g, "");
if (!key) throw new Error("DEEPSEEK_API_KEY is empty");
const res = await fetch("https://api.deepseek.com/user/balance", { headers: { Authorization: `Bearer ${key}` } });
const json = await res.json();
console.log(res.status, JSON.stringify(json));
