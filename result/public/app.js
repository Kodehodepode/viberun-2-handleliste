const app = document.querySelector("#app");
const icons = {
  basket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 9 2 11h10l2-11H5Z"/><path d="m9 9 3-6 3 6M9 13v3m6-3v3"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.7 6.6-4.4m-6.6 7 6.6 4"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg>',
  cart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3 4 2 2 2.5 10h10L21 8H6"/><circle cx="9" cy="20" r="1"/><circle cx="17" cy="20" r="1"/></svg>',
};

let state = { user: null, lists: [], activeList: null, isMobileNavOpen: false };
let toastTimer;

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const body = response.status === 204 ? {} : await response.json();
  if (!response.ok) throw new Error(body.error || "Noe gikk galt. Prøv igjen.");
  return body;
}

function toast(message, error = false) {
  document.querySelector(".toast")?.remove();
  const element = document.createElement("div");
  element.className = `toast${error ? " error" : ""}`;
  element.setAttribute("role", "status");
  element.textContent = message;
  document.body.append(element);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.remove(), 2800);
}

async function refreshLists(keepActive = true) {
  const currentId = keepActive ? state.activeList?.list_id : null;
  const data = await api("/api/me");
  state.user = data.user;
  state.lists = data.lists;
  const preferredId = currentId || Number(localStorage.getItem("handleliste_active_list"));
  const selected = state.lists.find((list) => list.list_id === preferredId) || state.lists[0];
  state.activeList = selected ? await api(`/api/lists?id=${selected.list_id}`) : null;
  if (state.activeList) localStorage.setItem("handleliste_active_list", state.activeList.list_id);
}

function brand() {
  return `<div class="brand"><span class="brand-mark">${icons.basket}</span><span>handleliste</span></div>`;
}

function sidebarMarkup(mobile = false) {
  const ownLists = state.lists.filter((list) => !list.is_shared);
  const sharedLists = state.lists.filter((list) => list.is_shared);
  const navSection = (label, lists, section) => `
    <div class="nav-label">${label}</div>
    <div class="nav-list">
      ${lists.map((list) => `<button class="nav-button${state.activeList?.list_id === list.list_id ? " active" : ""}" data-action="select-list" data-id="${list.list_id}" aria-current="${state.activeList?.list_id === list.list_id ? "page" : "false"}">
        ${icons.list}<span class="list-name">${escapeHtml(list.title)}</span>${list.is_shared ? "" : ""}
      </button>`).join("")}
      ${section === "own" ? `<button class="create-list" data-action="new-list">${icons.plus}<span>Opprett ny liste</span></button>` : ""}
      ${lists.length === 0 && section === "shared" ? `<span class="nav-button" style="font-size:11px;color:#9aa39c;cursor:default">Ingen delte lister ennå</span>` : ""}
    </div>`;
  const content = `
    ${navSection("Dine lister", ownLists, "own")}
    ${navSection("Delt med deg", sharedLists, "shared")}
    <div class="sidebar-bottom">
      <button class="logout" data-action="logout">${icons.edit}<span>Logg ut</span></button>
      <div class="user-card"><div class="avatar">${escapeHtml(initials(state.user.display_name))}</div><div class="user-meta"><strong>${escapeHtml(state.user.display_name)}</strong><span>Handleliste-bruker</span></div></div>
    </div>`;
  return mobile
    ? `<div class="mobile-menu">${brand()}<button class="mobile-nav-toggle" data-action="mobile-nav" aria-label="Åpne meny">${state.isMobileNavOpen ? "×" : "☰"}</button></div><div class="mobile-sidebar${state.isMobileNavOpen ? " open" : ""}">${content}</div>`
    : `<aside class="sidebar">${brand()}${content}</aside>`;
}

function itemMarkup(item) {
  const statusText = item.status === "buy" ? "Kjøp" : "Kjøpt";
  const done = item.status === "bought" || item.status === "undecided";
  const noteText = [item.notes, item.type === "recurring" ? "Løpende" : "Engangshandel"]
    .filter(Boolean).join(" · ");
  return `<li class="item${done ? " done" : ""}" data-item-id="${item.item_id}">
    <div class="item-copy" data-action="cycle-item" data-id="${item.item_id}" role="button" tabindex="0" aria-label="Endre status for ${escapeHtml(item.item_name)}">
      <span class="item-name">${escapeHtml(item.item_name)}</span>${noteText ? `<span class="item-notes">${escapeHtml(noteText)}</span>` : ""}
    </div>
    <button class="status ${item.status}" data-action="cycle-item" data-id="${item.item_id}" aria-label="Status: ${item.status === "buy" ? "Kjøp" : item.status === "undecided" ? "Kjøpt, tidligere" : "Kjøpt"}; trykk for å endre">${statusText}</button>
    <button class="delete-item" data-action="delete-item" data-id="${item.item_id}" aria-label="Slett ${escapeHtml(item.item_name)}">${icons.trash}</button>
  </li>`;
}

function listMarkup() {
  if (!state.activeList) {
    return `<section class="empty-list"><div class="empty-icon">${icons.list}</div><strong>Ingen lister ennå</strong><p>Lag din første handleliste for å komme i gang.</p><button class="primary-button" data-action="new-list">Opprett liste</button></section>`;
  }
  const list = state.activeList;
  const itemsToBuy = list.items.filter((item) => item.status === "buy").length;
  const completed = list.items.length - itemsToBuy;
  return `<div class="topline">
    <div><div class="eyebrow">${list.user_id === state.user.user_id ? "Handlelisten din" : `Delt av ${escapeHtml(list.owner_name)}`}</div>
      <h1>${escapeHtml(list.title)}</h1><p class="list-subtitle">Små ting på plass, en enklere hverdag.</p></div>
    <div class="header-actions">
      ${list.user_id === state.user.user_id ? `<button class="icon-button" data-action="rename-list" aria-label="Endre listenavn" title="Endre listenavn">${icons.edit}</button>` : ""}
      <button class="icon-button" data-action="share-list" aria-label="Del listen" title="Del listen">${icons.share}</button>
    </div>
  </div>
  <div class="summary"><span><i class="summary-dot"></i><b>${itemsToBuy}</b> ${itemsToBuy === 1 ? "ting å handle" : "ting å handle"}</span><span>${completed} kjøpt</span></div>
  <section class="shopping-card" aria-label="Varer i ${escapeHtml(list.title)}">
    ${list.items.length ? `<ul class="items">${list.items.map(itemMarkup).join("")}</ul>` : `<div class="empty-list"><div class="empty-icon">${icons.cart}</div><strong>Handlelisten er tom</strong><p>Legg til det du trenger, så er det lett å huske.</p></div>`}
    <form class="add-form" id="add-item-form">
      <input class="add-name" name="item_name" placeholder="Legg til en vare..." maxlength="120" autocomplete="off" aria-label="Varenavn" required>
      <select class="type-select" name="type" aria-label="Varetype"><option value="recurring">Løpende</option><option value="one-time">Engangshandel</option></select>
      <button class="add-submit" aria-label="Legg til vare">${icons.plus}</button>
      <details class="notes-toggle"><summary>+ Legg til notat</summary><input name="notes" placeholder="F.eks. grovt brød" maxlength="500" aria-label="Notat til varen"></details>
    </form>
  </section>
  <div class="card-footnote"><span>Trykk på en vare for å endre status</span><span>Løpende varer nullstilles hver dag</span></div>`;
}

function renderApp() {
  app.innerHTML = `<div class="shell">
    ${sidebarMarkup(true)}${sidebarMarkup(false)}
    <main class="main"><div class="main-inner">${listMarkup()}</div></main>
  </div>`;
}

function renderLogin() {
  app.innerHTML = `<div class="login-screen">
    <section class="login-art">${brand()}
      <div class="login-copy"><div class="eyebrow">Handle litt enklere</div><h1>Alt dere trenger.<br>På én liste.</h1><p>Hold styr på det som mangler, del med dem du bor sammen med, og bruk mindre tid på å huske.</p></div>
      <div class="login-note">En liten hjelp til en litt enklere hverdag.</div>
    </section>
    <section class="login-panel"><form class="login-form" id="login-form">
      <h2>Velkommen!</h2><p>Logg inn for å åpne handlelistene dine.</p>
      <label for="display-name">Hva skal vi kalle deg?</label>
      <input id="display-name" name="name" placeholder="F.eks. Nora" maxlength="60" autocomplete="name" required>
      <div class="provider-buttons">
        <button class="provider-button" type="submit" data-provider="google"><span>G</span>Fortsett med Google</button>
        <button class="provider-button" type="submit" data-provider="apple"><span>●</span>Fortsett med Apple</button>
      </div>
      <div class="login-disclaimer">Dette er en demonstrasjon med en enkel innloggingsløsning. Skriv inn navnet ditt for å komme i gang.</div>
    </form></section>
  </div>`;
}

function openDialog(markup) {
  document.querySelector(".overlay")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML = markup;
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay || event.target.closest("[data-action='close-dialog']")) overlay.remove();
  });
  document.body.append(overlay);
  overlay.querySelector("input")?.focus();
}

async function handleLogin(form, provider) {
  const name = new FormData(form).get("name");
  const result = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ name, provider }) });
  state.user = result.user;
  await refreshLists(false);
  await acceptPendingShare();
  renderApp();
}

async function acceptPendingShare() {
  const token = sessionStorage.getItem("handleliste_share_token");
  if (!token) return;
  try {
    const result = await api(`/api/share/${token}/accept`, { method: "POST" });
    sessionStorage.removeItem("handleliste_share_token");
    await refreshLists(false);
    state.activeList = state.lists.find((list) => list.list_id === result.list.list_id)
      ? result.list
      : state.activeList;
    localStorage.setItem("handleliste_active_list", state.activeList.list_id);
    toast("Listen er lagt til under delte lister.");
  } catch (error) {
    sessionStorage.removeItem("handleliste_share_token");
    toast(error.message, true);
  }
}

function nextStatus(item) {
  return item.status === "buy" ? "bought" : "buy";
}

async function runAction(action, id, element) {
  if (action === "mobile-nav") {
    state.isMobileNavOpen = !state.isMobileNavOpen;
    renderApp();
    return;
  }
  if (action === "select-list") {
    const list = await api(`/api/lists?id=${Number(id)}`);
    state.activeList = list;
    state.isMobileNavOpen = false;
    localStorage.setItem("handleliste_active_list", list.list_id);
    renderApp();
    return;
  }
  if (action === "new-list") {
    openDialog(`<section class="dialog"><div class="dialog-head"><div><h2>Opprett en liste</h2><p>Hva skal dere handle inn til?</p></div><button class="dialog-close" data-action="close-dialog" aria-label="Lukk">×</button></div><form id="new-list-form"><label for="new-list-title">Listenavn</label><input id="new-list-title" name="title" value="Min liste" maxlength="80" required><button class="primary-button full">Opprett liste</button></form></section>`);
    return;
  }
  if (action === "rename-list") {
    openDialog(`<section class="dialog"><div class="dialog-head"><div><h2>Endre listenavn</h2><p>Gi listen et navn som er lett å kjenne igjen.</p></div><button class="dialog-close" data-action="close-dialog" aria-label="Lukk">×</button></div><form id="rename-list-form"><label for="list-title">Listenavn</label><input id="list-title" name="title" value="${escapeHtml(state.activeList.title)}" maxlength="80" required><button class="primary-button full">Lagre</button></form></section>`);
    return;
  }
  if (action === "share-list") {
    openDialog(`<section class="dialog"><div class="dialog-head"><div><h2>Del handlelisten</h2><p>Alle med lenken får tilgang til å se og endre denne listen.</p></div><button class="dialog-close" data-action="close-dialog" aria-label="Lukk">×</button></div><button class="primary-button full" data-action="generate-link">Lag en delingslenke</button><div id="share-result"></div></section>`);
    return;
  }
  if (action === "generate-link") {
    const result = await api(`/api/lists/${state.activeList.list_id}/share-link`, { method: "POST", body: "{}" });
    const host = document.querySelector("#share-result");
    host.innerHTML = `<div class="share-link"><input id="share-url" aria-label="Delingslenke" readonly value="${escapeHtml(result.url)}"><button class="primary-button" data-action="copy-link">Kopier</button></div>`;
    document.querySelector("#share-url").focus();
    document.querySelector("#share-url").select();
    return;
  }
  if (action === "copy-link") {
    const input = document.querySelector("#share-url");
    await navigator.clipboard.writeText(input.value);
    toast("Delingslenken er kopiert.");
    return;
  }
  if (action === "cycle-item") {
    const item = state.activeList.items.find((entry) => entry.item_id === Number(id));
    if (!item) return;
    await api(`/api/lists/${state.activeList.list_id}/items/${id}`, {
      method: "PATCH", body: JSON.stringify({ status: nextStatus(item) }),
    });
    await refreshLists();
    renderApp();
    return;
  }
  if (action === "delete-item") {
    await api(`/api/lists/${state.activeList.list_id}/items/${id}`, { method: "DELETE" });
    await refreshLists();
    renderApp();
    toast("Varen er slettet.");
    return;
  }
  if (action === "logout") {
    await api("/api/auth/logout", { method: "POST", body: "{}" });
    state = { user: null, lists: [], activeList: null, isMobileNavOpen: false };
    renderLogin();
    return;
  }
  if (action === "close-dialog") document.querySelector(".overlay")?.remove();
  if (element) element.disabled = true;
}

document.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  event.preventDefault();
  try {
    await runAction(target.dataset.action, target.dataset.id, target);
  } catch (error) {
    target.disabled = false;
    toast(error.message, true);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") document.querySelector(".overlay")?.remove();
  if ((event.key === "Enter" || event.key === " ") && event.target.matches(".item-copy")) {
    event.preventDefault();
    event.target.click();
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  try {
    if (form.id === "login-form") {
      event.preventDefault();
      await handleLogin(form, event.submitter?.dataset.provider || "google");
    } else if (form.id === "add-item-form") {
      event.preventDefault();
      const data = new FormData(form);
      const name = String(data.get("item_name")).trim();
      if (!name) return;
      await api(`/api/lists/${state.activeList.list_id}/items`, {
        method: "POST",
        body: JSON.stringify({ item_name: name, notes: data.get("notes"), type: data.get("type") }),
      });
      await refreshLists();
      renderApp();
      document.querySelector(".add-name")?.focus();
    } else if (form.id === "new-list-form") {
      event.preventDefault();
      const title = String(new FormData(form).get("title")).trim();
      const list = await api("/api/lists", { method: "POST", body: JSON.stringify({ title }) });
      document.querySelector(".overlay")?.remove();
      await refreshLists(false);
      state.activeList = list;
      renderApp();
      toast("Listen er opprettet.");
    } else if (form.id === "rename-list-form") {
      event.preventDefault();
      const title = String(new FormData(form).get("title")).trim();
      await api(`/api/lists/${state.activeList.list_id}`, { method: "PATCH", body: JSON.stringify({ title }) });
      document.querySelector(".overlay")?.remove();
      await refreshLists();
      renderApp();
      toast("Listenavnet er oppdatert.");
    }
  } catch (error) {
    toast(error.message, true);
  }
});

async function start() {
  const shareMatch = location.pathname.match(/^\/share\/([a-f0-9]{48})\/?$/);
  if (shareMatch) {
    sessionStorage.setItem("handleliste_share_token", shareMatch[1]);
    history.replaceState(null, "", "/");
  }
  try {
    await refreshLists(false);
    await acceptPendingShare();
    renderApp();
  } catch (error) {
    if (error.message !== "Du må logge inn for å fortsette.") {
      toast(error.message, true);
    }
    renderLogin();
  }
}

start();
