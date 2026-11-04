import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

const projectRoot = new URL("..", import.meta.url);
const projectPath = fileURLToPath(projectRoot);
const temporaryDirectory = mkdtempSync(join(tmpdir(), "handleliste-test-"));
let processHandle;
let database;
let baseUrl;
let ownerCookie;
let guestCookie;

async function availablePort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function request(path, { cookie, method = "GET", body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { response, body: await response.json() };
}

before(async () => {
  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const databasePath = join(temporaryDirectory, "test.sqlite");
  processHandle = spawn(process.execPath, ["server.js"], {
    cwd: projectPath,
    env: { ...process.env, HANDLELISTE_DB_PATH: databasePath, PORT: String(port) },
    stdio: "ignore",
  });

  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (processHandle.exitCode !== null) throw new Error("The application server exited before starting.");
    try {
      const response = await fetch(baseUrl);
      if (response.ok) break;
    } catch {
      await delay(50);
    }
  }
  const response = await fetch(baseUrl);
  assert.equal(response.status, 200);
  database = new DatabaseSync(databasePath);
});

after(async () => {
  database?.close();
  if (processHandle && processHandle.exitCode === null) {
    const exited = once(processHandle, "exit");
    processHandle.kill();
    await exited;
  }
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("users can share lists, cycle item states, and apply daily cleanup", async () => {
  const ownerLogin = await request("/api/auth/login", {
    method: "POST",
    body: { name: "Nora", provider: "google" },
  });
  ownerCookie = ownerLogin.response.headers.get("set-cookie").split(";")[0];
  assert.equal(ownerLogin.response.status, 200);

  const ownLists = await request("/api/me", { cookie: ownerCookie });
  assert.equal(ownLists.body.lists.length, 1);
  const listResponse = await request("/api/lists", {
    cookie: ownerCookie,
    method: "POST",
    body: { title: "Ukens handel" },
  });
  const listId = listResponse.body.list_id;
  assert.equal(listResponse.body.title, "Ukens handel");

  const recurringResponse = await request(`/api/lists/${listId}/items`, {
    cookie: ownerCookie,
    method: "POST",
    body: { item_name: "Havremelk", notes: "Usøtet", type: "recurring" },
  });
  const oneTimeResponse = await request(`/api/lists/${listId}/items`, {
    cookie: ownerCookie,
    method: "POST",
    body: { item_name: "Bursdagslys", type: "one-time" },
  });
  assert.equal(recurringResponse.body.notes, "Usøtet");

  const shareResponse = await request(`/api/lists/${listId}/share-link`, {
    cookie: ownerCookie,
    method: "POST",
    body: {},
  });
  const token = new URL(shareResponse.body.url).pathname.split("/").pop();
  const guestLogin = await request("/api/auth/login", {
    method: "POST",
    body: { name: "Emil", provider: "apple" },
  });
  guestCookie = guestLogin.response.headers.get("set-cookie").split(";")[0];

  const denied = await request(`/api/lists?id=${listId}`, { cookie: guestCookie });
  assert.equal(denied.response.status, 404);
  const accepted = await request(`/api/share/${token}/accept`, {
    cookie: guestCookie,
    method: "POST",
    body: {},
  });
  assert.equal(accepted.body.list.title, "Ukens handel");
  assert.equal((await request("/api/me", { cookie: guestCookie })).body.lists[1].is_shared, 1);

  const statuses = ["bought", "buy"];
  for (const status of statuses) {
    const changed = await request(`/api/lists/${listId}/items/${recurringResponse.body.item_id}`, {
      cookie: guestCookie,
      method: "PATCH",
      body: { status },
    });
    assert.equal(changed.body.status, status);
  }
  const invalidRecurringStatus = await request(`/api/lists/${listId}/items/${recurringResponse.body.item_id}`, {
    cookie: guestCookie,
    method: "PATCH",
    body: { status: "undecided" },
  });
  assert.equal(invalidRecurringStatus.response.status, 400);
  const invalidOneTimeStatus = await request(`/api/lists/${listId}/items/${oneTimeResponse.body.item_id}`, {
    cookie: guestCookie,
    method: "PATCH",
    body: { status: "undecided" },
  });
  assert.equal(invalidOneTimeStatus.response.status, 400);

  database.prepare("UPDATE items SET status = 'bought', last_bought = datetime('now', '-1 day') WHERE item_id IN (?, ?)")
    .run(recurringResponse.body.item_id, oneTimeResponse.body.item_id);
  const cleaned = await request(`/api/lists?id=${listId}`, { cookie: guestCookie });
  assert.deepEqual(
    cleaned.body.items.map((item) => [item.item_name, item.status]),
    [["Havremelk", "undecided"]],
  );
});
