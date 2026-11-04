import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const publicRoot = resolve(root, "public");
const databasePath = process.env.HANDLELISTE_DB_PATH || join(root, "handleliste.sqlite");
mkdirSync(dirname(databasePath), { recursive: true });

const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    user_id INTEGER PRIMARY KEY,
    display_name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    provider TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS lists (
    list_id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'Min liste',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS list_access (
    list_id INTEGER NOT NULL REFERENCES lists(list_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (list_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS share_links (
    token TEXT PRIMARY KEY,
    list_id INTEGER NOT NULL REFERENCES lists(list_id) ON DELETE CASCADE,
    created_by INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS items (
    item_id INTEGER PRIMARY KEY,
    list_id INTEGER NOT NULL REFERENCES lists(list_id) ON DELETE CASCADE,
    item_name TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL CHECK (type IN ('recurring', 'one-time')),
    status TEXT NOT NULL DEFAULT 'buy' CHECK (status IN ('buy', 'bought', 'undecided')),
    last_bought TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS items_by_list ON items(list_id, item_id);
`);

const statements = {
  userBySession: db.prepare(`
    SELECT users.user_id, users.display_name
    FROM sessions JOIN users USING (user_id)
    WHERE sessions.session_id = ?
  `),
  listsForUser: db.prepare(`
    SELECT lists.list_id, lists.title, lists.user_id, users.display_name AS owner_name,
      CASE WHEN lists.user_id = ? THEN 0 ELSE 1 END AS is_shared
    FROM lists
    JOIN users ON users.user_id = lists.user_id
    LEFT JOIN list_access ON list_access.list_id = lists.list_id AND list_access.user_id = ?
    WHERE lists.user_id = ? OR list_access.user_id = ?
    ORDER BY is_shared, lists.list_id
  `),
  hasAccess: db.prepare(`
    SELECT lists.list_id
    FROM lists LEFT JOIN list_access ON list_access.list_id = lists.list_id AND list_access.user_id = ?
    WHERE lists.list_id = ? AND (lists.user_id = ? OR list_access.user_id = ?)
  `),
};

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(response, status, body, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(body));
}

function parseCookies(request) {
  return Object.fromEntries(
    (request.headers.cookie || "")
      .split(";")
      .map((part) => part.trim().split("="))
      .filter(([key, value]) => key && value !== undefined)
      .map(([key, ...value]) => [key, decodeURIComponent(value.join("="))]),
  );
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) {
      const error = new Error("Forespørselen er for stor.");
      error.status = 413;
      throw error;
    }
  }
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Ugyldig JSON.");
    error.status = 400;
    throw error;
  }
}

function requireText(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    const error = new Error(`${label} må være mellom 1 og ${maxLength} tegn.`);
    error.status = 400;
    throw error;
  }
  return value.trim();
}

function getUser(request) {
  const sessionId = parseCookies(request).handleliste_session;
  const user = sessionId ? statements.userBySession.get(sessionId) : null;
  if (!user) {
    const error = new Error("Du må logge inn for å fortsette.");
    error.status = 401;
    throw error;
  }
  return user;
}

function requireListAccess(listId, userId) {
  const list = statements.hasAccess.get(userId, listId, userId, userId);
  if (!list) {
    const error = new Error("Listen finnes ikke, eller du har ikke tilgang.");
    error.status = 404;
    throw error;
  }
}

function cleanListItems(listId) {
  db.prepare(`
    DELETE FROM items
    WHERE list_id = ? AND type = 'one-time' AND status = 'bought'
      AND last_bought IS NOT NULL AND date(last_bought) < date('now')
  `).run(listId);
  db.prepare(`
    UPDATE items SET status = 'undecided'
    WHERE list_id = ? AND type = 'recurring' AND status = 'bought'
      AND last_bought IS NOT NULL AND date(last_bought) < date('now')
  `).run(listId);
}

function getList(listId) {
  const list = db.prepare(`
    SELECT lists.list_id, lists.title, lists.user_id, users.display_name AS owner_name
    FROM lists JOIN users ON users.user_id = lists.user_id
    WHERE lists.list_id = ?
  `).get(listId);
  if (!list) return null;
  cleanListItems(listId);
  list.items = db.prepare(`
    SELECT item_id, item_name, notes, type, status, last_bought, created_at
    FROM items WHERE list_id = ?
    ORDER BY CASE status WHEN 'buy' THEN 0 WHEN 'undecided' THEN 1 ELSE 2 END,
      item_name COLLATE NOCASE, item_id
  `).all(listId);
  return list;
}

function createSession(userId) {
  const sessionId = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions (session_id, user_id) VALUES (?, ?)").run(sessionId, userId);
  return sessionId;
}

function cookieHeader(sessionId, maxAge) {
  return `handleliste_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function serveStatic(pathname, response) {
  const requestedPath = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const filePath = resolve(publicRoot, `.${normalize(requestedPath)}`);
  if (!filePath.startsWith(`${publicRoot}${sep}`) || !existsSync(filePath)) {
    sendJson(response, 404, { error: "Fant ikke siden." });
    return;
  }
  response.writeHead(200, {
    "Content-Type": contentTypes[extname(filePath)] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-cache",
  });
  response.end(readFileSync(filePath));
}

async function handleApi(request, response, url) {
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/auth/login" && method === "POST") {
    const body = await readJson(request);
    const displayName = requireText(body.name, "Navnet", 60);
    const provider = ["google", "apple"].includes(body.provider) ? body.provider : "google";
    let user = db.prepare("SELECT user_id FROM users WHERE display_name = ?").get(displayName);
    if (!user) {
      const result = db.prepare("INSERT INTO users (display_name, provider) VALUES (?, ?)").run(displayName, provider);
      user = { user_id: Number(result.lastInsertRowid) };
      db.prepare("INSERT INTO lists (user_id, title) VALUES (?, 'Min liste')").run(user.user_id);
    }
    const sessionId = createSession(user.user_id);
    const sessionUser = db.prepare("SELECT user_id, display_name FROM users WHERE user_id = ?").get(user.user_id);
    sendJson(response, 200, { user: sessionUser }, { "Set-Cookie": cookieHeader(sessionId, 60 * 60 * 24 * 30) });
    return;
  }

  if (path === "/api/auth/logout" && method === "POST") {
    const sessionId = parseCookies(request).handleliste_session;
    if (sessionId) db.prepare("DELETE FROM sessions WHERE session_id = ?").run(sessionId);
    sendJson(response, 200, { ok: true }, { "Set-Cookie": cookieHeader("", 0) });
    return;
  }

  const user = getUser(request);
  if (path === "/api/me" && method === "GET") {
    sendJson(response, 200, {
      user,
      lists: statements.listsForUser.all(user.user_id, user.user_id, user.user_id, user.user_id),
    });
    return;
  }

  if (path === "/api/lists" && method === "POST") {
    const body = await readJson(request);
    const title = body.title === undefined ? "Min liste" : requireText(body.title, "Listenavnet", 80);
    const result = db.prepare("INSERT INTO lists (user_id, title) VALUES (?, ?)").run(user.user_id, title);
    sendJson(response, 201, getList(Number(result.lastInsertRowid)));
    return;
  }

  if (path === "/api/lists" && method === "GET") {
    const listId = Number(url.searchParams.get("id"));
    if (!Number.isSafeInteger(listId) || listId < 1) {
      sendJson(response, 400, { error: "Velg en gyldig liste." });
      return;
    }
    requireListAccess(listId, user.user_id);
    sendJson(response, 200, getList(listId));
    return;
  }

  const shareAcceptMatch = path.match(/^\/api\/share\/([a-f0-9]{48})\/accept$/);
  if (shareAcceptMatch && method === "POST") {
    const share = db.prepare("SELECT list_id FROM share_links WHERE token = ?").get(shareAcceptMatch[1]);
    if (!share) {
      sendJson(response, 404, { error: "Delingslenken er ugyldig eller utløpt." });
      return;
    }
    db.prepare("INSERT OR IGNORE INTO list_access (list_id, user_id) VALUES (?, ?)").run(share.list_id, user.user_id);
    sendJson(response, 200, { list: getList(share.list_id) });
    return;
  }

  const listMatch = path.match(/^\/api\/lists\/(\d+)(?:\/(items(?:\/\d+)?|share-link))?$/);
  if (!listMatch) {
    sendJson(response, 404, { error: "Fant ikke API-adressen." });
    return;
  }

  const listId = Number(listMatch[1]);
  const resource = listMatch[2];
  requireListAccess(listId, user.user_id);

  if (!resource && method === "PATCH") {
    const body = await readJson(request);
    const title = requireText(body.title, "Listenavnet", 80);
    db.prepare("UPDATE lists SET title = ? WHERE list_id = ?").run(title, listId);
    sendJson(response, 200, getList(listId));
    return;
  }

  if (resource === "share-link" && method === "POST") {
    const token = randomBytes(24).toString("hex");
    db.prepare("INSERT INTO share_links (token, list_id, created_by) VALUES (?, ?, ?)").run(token, listId, user.user_id);
    sendJson(response, 201, { url: `${url.origin}/share/${token}` });
    return;
  }

  if (resource === "items" && method === "POST") {
    const body = await readJson(request);
    const itemName = requireText(body.item_name, "Varenavnet", 120);
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";
    if (!["recurring", "one-time"].includes(body.type)) {
      sendJson(response, 400, { error: "Velg en gyldig varetype." });
      return;
    }
    const result = db.prepare(`
      INSERT INTO items (list_id, item_name, notes, type)
      VALUES (?, ?, ?, ?)
    `).run(listId, itemName, notes, body.type);
    sendJson(response, 201, db.prepare("SELECT * FROM items WHERE item_id = ?").get(Number(result.lastInsertRowid)));
    return;
  }

  const itemMatch = resource?.startsWith("items") && path.match(/^\/api\/lists\/\d+\/items\/(\d+)$/);
  if (itemMatch) {
    const itemId = Number(itemMatch[1]);
    const item = db.prepare("SELECT * FROM items WHERE item_id = ? AND list_id = ?").get(itemId, listId);
    if (!item) {
      sendJson(response, 404, { error: "Fant ikke varen." });
      return;
    }
    if (method === "PATCH") {
      const body = await readJson(request);
      if (!["buy", "bought"].includes(body.status)) {
        sendJson(response, 400, { error: "Velg en gyldig status." });
        return;
      }
      const lastBought = body.status === "bought" ? new Date().toISOString() : item.last_bought;
      db.prepare("UPDATE items SET status = ?, last_bought = ? WHERE item_id = ?")
        .run(body.status, lastBought, itemId);
      sendJson(response, 200, db.prepare("SELECT * FROM items WHERE item_id = ?").get(itemId));
      return;
    }
    if (method === "DELETE") {
      db.prepare("DELETE FROM items WHERE item_id = ?").run(itemId);
      sendJson(response, 200, { ok: true });
      return;
    }
  }

  sendJson(response, 405, { error: "Handlingen støttes ikke." });
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }
    if (url.pathname.startsWith("/share/")) {
      serveStatic("/index.html", response);
      return;
    }
    serveStatic(url.pathname, response);
  } catch (error) {
    if (error.status) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    console.error(error);
    sendJson(response, 500, { error: "Noe gikk galt. Prøv igjen." });
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, "0.0.0.0", () => {
  console.log(`Handleliste er klar på http://localhost:${port}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
