import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import cookieParser from "cookie-parser";
import express from "express";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const publicRoot = join(root, "public");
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

function requireText(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    const error = new Error(`${label} må være mellom 1 og ${maxLength} tegn.`);
    error.status = 400;
    throw error;
  }
  return value.trim();
}

function getUser(request) {
  const sessionId = request.cookies.handleliste_session;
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

function cookieOptions(maxAge) {
  return { httpOnly: true, sameSite: "lax", path: "/", maxAge: maxAge * 1000 };
}

const app = express();
const api = express.Router();

app.disable("x-powered-by");
app.use(express.json({ limit: 1_000_000 }));
app.use(cookieParser());
app.use("/api", (request, response, next) => {
  response.set({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  next();
}, api);

api.post("/auth/login", (request, response) => {
    const body = request.body || {};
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
    response.cookie("handleliste_session", sessionId, cookieOptions(60 * 60 * 24 * 30));
    response.json({ user: sessionUser });
});

api.post("/auth/logout", (request, response) => {
    const sessionId = request.cookies.handleliste_session;
    if (sessionId) db.prepare("DELETE FROM sessions WHERE session_id = ?").run(sessionId);
    response.cookie("handleliste_session", "", cookieOptions(0));
    response.json({ ok: true });
});

api.use((request, response, next) => {
  try {
    request.user = getUser(request);
    next();
  } catch (error) {
    next(error);
  }
});

api.get("/me", (request, response) => {
  response.json({
    user: request.user,
    lists: statements.listsForUser.all(request.user.user_id, request.user.user_id, request.user.user_id, request.user.user_id),
  });
});

api.post("/lists", (request, response) => {
    const body = request.body || {};
    const title = body.title === undefined ? "Min liste" : requireText(body.title, "Listenavnet", 80);
    const result = db.prepare("INSERT INTO lists (user_id, title) VALUES (?, ?)").run(request.user.user_id, title);
    response.status(201).json(getList(Number(result.lastInsertRowid)));
});

api.get("/lists", (request, response) => {
    const listId = Number(Array.isArray(request.query.id) ? request.query.id[0] : request.query.id);
    if (!Number.isSafeInteger(listId) || listId < 1) {
      response.status(400).json({ error: "Velg en gyldig liste." });
      return;
    }
    requireListAccess(listId, request.user.user_id);
    response.json(getList(listId));
});

api.post("/share/:token/accept", (request, response, next) => {
    if (!/^[a-f0-9]{48}$/.test(request.params.token)) return next();
    const share = db.prepare("SELECT list_id FROM share_links WHERE token = ?").get(request.params.token);
    if (!share) {
      response.status(404).json({ error: "Delingslenken er ugyldig eller utløpt." });
      return;
    }
    db.prepare("INSERT OR IGNORE INTO list_access (list_id, user_id) VALUES (?, ?)").run(share.list_id, request.user.user_id);
    response.json({ list: getList(share.list_id) });
});

api.patch("/lists/:listId", (request, response) => {
    const listId = Number(request.params.listId);
    requireListAccess(listId, request.user.user_id);
    const body = request.body || {};
    const title = requireText(body.title, "Listenavnet", 80);
    db.prepare("UPDATE lists SET title = ? WHERE list_id = ?").run(title, listId);
    response.json(getList(listId));
});

api.post("/lists/:listId/share-link", (request, response) => {
    const listId = Number(request.params.listId);
    requireListAccess(listId, request.user.user_id);
    const token = randomBytes(24).toString("hex");
    db.prepare("INSERT INTO share_links (token, list_id, created_by) VALUES (?, ?, ?)").run(token, listId, request.user.user_id);
    response.status(201).json({ url: `${request.protocol}://${request.get("host")}/share/${token}` });
});

api.post("/lists/:listId/items", (request, response) => {
    const listId = Number(request.params.listId);
    requireListAccess(listId, request.user.user_id);
    const body = request.body || {};
    const itemName = requireText(body.item_name, "Varenavnet", 120);
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";
    if (!["recurring", "one-time"].includes(body.type)) {
      response.status(400).json({ error: "Velg en gyldig varetype." });
      return;
    }
    const result = db.prepare(`
      INSERT INTO items (list_id, item_name, notes, type)
      VALUES (?, ?, ?, ?)
    `).run(listId, itemName, notes, body.type);
    response.status(201).json(db.prepare("SELECT * FROM items WHERE item_id = ?").get(Number(result.lastInsertRowid)));
});

api.route("/lists/:listId/items/:itemId")
  .patch((request, response) => {
    const { listId, itemId } = request.params;
    requireListAccess(Number(listId), request.user.user_id);
    const item = db.prepare("SELECT * FROM items WHERE item_id = ? AND list_id = ?").get(itemId, listId);
    if (!item) {
      response.status(404).json({ error: "Fant ikke varen." });
      return;
    }
    const body = request.body || {};
    if (!["buy", "bought"].includes(body.status)) {
      response.status(400).json({ error: "Velg en gyldig status." });
      return;
    }
    const lastBought = body.status === "bought" ? new Date().toISOString() : item.last_bought;
    db.prepare("UPDATE items SET status = ?, last_bought = ? WHERE item_id = ?")
      .run(body.status, lastBought, itemId);
    response.json(db.prepare("SELECT * FROM items WHERE item_id = ?").get(itemId));
  })
  .delete((request, response) => {
    const { listId, itemId } = request.params;
    requireListAccess(Number(listId), request.user.user_id);
    const item = db.prepare("SELECT item_id FROM items WHERE item_id = ? AND list_id = ?").get(itemId, listId);
    if (!item) {
      response.status(404).json({ error: "Fant ikke varen." });
      return;
    }
    db.prepare("DELETE FROM items WHERE item_id = ?").run(itemId);
    response.json({ ok: true });
  });

api.use((request, response, next) => {
  const unsupportedItemPath = request.path.match(/^\/lists\/(\d+)\/items\/(\d+)$/);
  if (unsupportedItemPath) {
    const [, listId, itemId] = unsupportedItemPath;
    requireListAccess(Number(listId), request.user.user_id);
    const item = db.prepare("SELECT item_id FROM items WHERE item_id = ? AND list_id = ?").get(itemId, listId);
    if (!item) {
      response.status(404).json({ error: "Fant ikke varen." });
      return;
    }
    response.status(405).json({ error: "Handlingen støttes ikke." });
    return;
  }
  const unsupportedListPath = request.path.match(/^\/lists\/(\d+)(?:\/(?:items|share-link))?$/);
  if (unsupportedListPath) {
    requireListAccess(Number(unsupportedListPath[1]), request.user.user_id);
    response.status(405).json({ error: "Handlingen støttes ikke." });
    return;
  }
  response.status(404).json({ error: "Fant ikke API-adressen." });
});

app.get("/share/:token", (request, response, next) => {
  response.set({
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  response.sendFile(join(publicRoot, "index.html"), (error) => {
    if (error) next(error);
  });
});
app.use(express.static(publicRoot, {
  setHeaders(response) {
    response.set({
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
  },
}));
app.use((request, response) => {
  response.status(404).json({ error: "Fant ikke siden." });
});

app.use((error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error.status === 413) {
    response.status(413).json({ error: "Forespørselen er for stor." });
    return;
  }
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    response.status(400).json({ error: "Ugyldig JSON." });
    return;
  }
  if (error.status) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  console.error(error);
  response.status(500).json({ error: "Noe gikk galt. Prøv igjen." });
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, "0.0.0.0", () => {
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
