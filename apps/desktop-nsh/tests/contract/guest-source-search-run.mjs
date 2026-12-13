import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const manifest = resolve(process.argv[2]);
const cargo = process.env.CARGO_BIN || "cargo.exe";
let scenario;
const requests = [];
const work = (id, title, desc = "", source = "source-a") => ({
  id,
  title,
  desc,
  source,
  source_name: source,
  episodes: ["https://media.invalid/private/playback-address"],
  episodes_titles: ["Episode One"],
});

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const op = url.searchParams.get("op");
  requests.push({ path: url.pathname, op, source: url.searchParams.get("source"), query: url.searchParams.has("q") || url.searchParams.has("keyword") });
  let payload;
  if (scenario === "failed" && op === "categories") {
    res.statusCode = 503;
    payload = { error: "fixture category upstream failed" };
  } else if (op === "categories") {
    payload = {
      categories: scenario === "partial"
        ? [
            { id: "good", name: "Good", pid: "0" },
            { id: "bad", name: "Broken", pid: "0" },
          ]
        : [{ id: "one", name: "One", pid: "0" }],
    };
  } else if (op === "videos" && url.searchParams.get("source") === "source-a") {
    const category = url.searchParams.get("categoryId");
    const page = Number(url.searchParams.get("page"));
    if (category === "bad") {
      res.statusCode = 502;
      payload = { error: "fixture upstream category failed" };
    } else if (scenario === "empty") {
      payload = { results: [], page, pageCount: 1, total: 0 };
    } else if (page === 1) {
      const rows = scenario === "partial"
        ? Array.from({ length: 30 }, (_, i) => work(`a-${i}`, `Needle Title ${i}`))
        : [];
      payload = { results: rows, page: 1, pageCount: 2, total: 35 };
    } else {
      const rows = scenario === "partial"
        ? Array.from({ length: 5 }, (_, i) => work(`a-next-${i}`, `Needle Next ${i}`))
        : [];
      payload = { results: rows, page, pageCount: 2, total: 35 };
    }
  } else if (url.pathname === "/api/source-search/search") {
    assert.equal(req.headers.authorization, "Bearer fixture-token-only");
    payload = {
      results: [work("auth-1", "Needle Authenticated")],
      page: Number(url.searchParams.get("page")),
      pageCount: 1,
      total: 1,
    };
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
  for (scenario of ["partial", "empty", "failed", "authenticated"]) {
    requests.length = 0;
    const profile = await mkdtemp(join(tmpdir(), "moontv-guest-source-search-"));
    try {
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
      const child = spawn(cargo, [
        "test", "--offline", "--manifest-path", manifest, "--test", "guest_source_search",
        "--", "--ignored", "--nocapture",
      ], { env, stdio: "inherit" });
      const exit = await new Promise((done, failed) => {
        child.once("error", failed);
        child.once("exit", done);
      });
      assert.equal(exit, 0, scenario);
      assert.ok(requests.length > 0, scenario);
      assert.ok(requests.every((request) => request.source === "source-a"), `request escaped current source: ${scenario}`);
      if (scenario !== "authenticated") {
        assert.ok(requests.every((request) => !request.query), `search terms were sent upstream: ${scenario}`);
        assert.ok(requests.every((request) => request.path !== "/api/source-search/search"));
      } else {
        assert.equal(requests.filter((request) => request.path === "/api/source-search/search").length, 1);
        assert.ok(requests[0].query, "authenticated search should retain its original query route");
        assert.equal(requests.filter((request) => request.op === "categories").length, 0);
      }
      console.log(`${scenario}: ${requests.length} scoped requests`);
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  }
} finally {
  server.close();
}
