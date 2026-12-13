import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const manifest = resolve(process.argv[2]);
const workId = "d".repeat(64);
let scenario;
let calls;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const key = url.searchParams.get("op") ?? url.pathname;
  calls.set(key, (calls.get(key) ?? 0) + 1);
  let payload;
  if (scenario === "failed" &&
      ((key === "/api/home-hero" && calls.get(key) <= 1) ||
        (key === "sources" && calls.get(key) <= 2))) {
    res.statusCode = 503;
    payload = { error: "fixture unavailable" };
  } else if (key === "/api/home-hero") {
    payload = scenario === "populated" ? [{ title: "夹具首页推荐", work_id: workId }] : [];
  } else if (key === "sources") {
    payload = { sources: scenario === "populated" ? [{ key: "wikidata", name: "公开夹具" }] : [] };
  } else if (key === "categories") {
    payload = { categories: [{ id: "movies", name: "电影", pid: "0" }] };
  } else if (key === "videos") {
    payload = { results: [{ id: workId, work_id: workId, source: "wikidata", title: "夹具目录作品" }], page: 1, pageCount: 1 };
  } else if (scenario === "account" && key === "/api/server-config") {
    payload = { StorageType: "localstorage" };
  } else if (scenario === "account" && key === "/api/login" && req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const login = JSON.parse(body);
    payload = login.username === "guest-fixture" && login.password === "synthetic-fixture"
      ? { ok: true, token: "synthetic-token" }
      : { ok: false };
  } else if (scenario === "account" && key === "/api/source-search/sources") {
    payload = { sources: [] };
  } else {
    res.statusCode = 404;
    payload = { error: "fixture route absent" };
  }
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  for (scenario of ["populated", "empty", "failed", "account"]) {
    calls = new Map();
    const profile = await mkdtemp(join(tmpdir(), "moontv-guest-fixture-"));
    const env = {
      ...process.env,
      MOONTV_DEFAULT_INSTANCE: base,
      MOONTV_DESKTOP_GUEST_BASE: base,
      MOONTV_GUEST_FIXTURE_BASE: base,
      MOONTV_GUEST_FIXTURE_SCENARIO: scenario,
      MOONTV_DATA_DIR: profile,
      APPDATA: profile,
      LOCALAPPDATA: profile,
    };
    const child = spawn("cargo.exe", [
      "test", "--offline", "--manifest-path", manifest, "--test", "guest_startup",
      "--", "--ignored", "--nocapture",
    ], { env, stdio: "inherit" });
    const exit = await new Promise((done, failed) => {
      child.once("error", failed);
      child.once("exit", done);
    });
    assert.equal(exit, 0, scenario);
    assert.ok(calls.get("/api/home-hero") >= (scenario === "failed" ? 2 : 1));
    assert.ok(calls.get("sources") >= (scenario === "failed" ? 3 : 1));
    assert.equal(calls.get("/api/login"), scenario === "account" ? 1 : undefined);
    console.log(scenario, Object.fromEntries(calls), profile);
  }
} finally {
  server.close();
}
