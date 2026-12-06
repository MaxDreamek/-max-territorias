import { CONFIG } from "./config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2";
const H = 3600e3;
const MSK = 3 * H; // Москва: UTC+3 круглый год
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------------- Время (всё в МСК) ----------------
const pad = (n) => String(n).padStart(2, "0");
function msk(ms) {
  const d = new Date(ms + MSK);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
}
const fDM = (ms) => { const p = msk(ms); return `${pad(p.d)}.${pad(p.mo)}`; };
const fHM = (ms) => { const p = msk(ms); return `${pad(p.h)}:${pad(p.mi)}`; };
const fHMS = (ms) => { const p = msk(ms); return `${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`; };
const fDur = (ms) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
};
function fromMskInputs(dateStr, timeStr) {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const [h, mi, s = 0] = timeStr.split(":").map(Number);
  if ([y, mo, d, h, mi, s].some(Number.isNaN)) return NaN;
  return Date.UTC(y, mo - 1, d, h, mi, s) - MSK;
}

function calc(pit, now) {
  if (!pit.lastKill) return { state: "none" };
  const k = pit.lastKill;
  const start = k + pit.respMin * H;
  const end = k + pit.respMax * H;
  const next1 = k + pit.respMax * 2 * H;
  const next2 = k + pit.respMax * 3 * H;
  let state, label, timer;
  if (now < start - CONFIG.soonMinutes * 60e3) { state = "wait"; label = "До начала окна"; timer = fDur(start - now); }
  else if (now < start) { state = "soon"; label = "Скоро респ"; timer = fDur(start - now); }
  else if (now < end) { state = "open"; label = "Окно открыто · до закрытия"; timer = fDur(end - now); }
  else { state = "passed"; label = "Окно респа прошло"; timer = "+" + fDur(now - end); }
  const pct = (x) => Math.min(100, Math.max(0, ((x - k) / (end - k)) * 100));
  return { state, label, timer, start, end, next1, next2, pos: pct(now), winFrom: pct(start) };
}
const STATE_NAME = { wait: "Ожидание", soon: "Скоро респ", open: "Окно открыто", passed: "Время прошло", none: "Нет данных" };

// ---------------- Хранилище: Firebase ----------------
async function firebaseStore() {
  const appM = await import(`${FB}/firebase-app.js`);
  const authM = await import(`${FB}/firebase-auth.js`);
  const fs = await import(`${FB}/firebase-firestore.js`);
  const app = appM.initializeApp(CONFIG.firebase);
  const auth = authM.getAuth(app);
  // long polling — стабильнее через блокировщики/прокси/медленные сети
  const db = fs.initializeFirestore(app, { experimentalForceLongPolling: true });
  const toEmail = (l) => `${l.trim().toLowerCase()}@${CONFIG.loginDomain}`;

  return {
    onAuth(cb) {
      authM.onAuthStateChanged(auth, async (u) => {
        if (!u) return cb(null);
        const login = u.email.split("@")[0];
        const isAdmin = login === CONFIG.adminLogin;
        if (!isAdmin) {
          const snap = await fs.getDoc(fs.doc(db, "allowed", u.uid)).catch(() => null);
          if (!snap || !snap.exists() || snap.data().active !== true) {
            await authM.signOut(auth);
            return cb(null, "Доступ закрыт. Обратитесь к администратору.");
          }
        }
        cb({ uid: u.uid, login, isAdmin });
      });
    },
    login: (l, p) => authM.signInWithEmailAndPassword(auth, toEmail(l), p),
    logout: () => authM.signOut(auth),
    subscribePits(cb, onErr) {
      return fs.onSnapshot(fs.collection(db, "pits"), (s) => { const o = {}; s.forEach((d) => (o[d.id] = d.data())); cb(o); }, onErr);
    },
    subscribeLog(cb, onErr) {
      const q = fs.query(fs.collection(db, "log"), fs.orderBy("recordedAt", "desc"), fs.limit(30));
      return fs.onSnapshot(q, (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr);
    },
    async saveKill(pitId, data) {
      const b = fs.writeBatch(db);
      b.set(fs.doc(db, "pits", pitId), data, { merge: true });
      b.set(fs.doc(fs.collection(db, "log")), { ...data, pitId });
      await b.commit();
    },
    subscribeUsers(cb) {
      return fs.onSnapshot(fs.collection(db, "allowed"), (s) => cb(s.docs.map((d) => ({ uid: d.id, ...d.data() }))));
    },
    async createUser(login, pass) {
      // отдельный экземпляр приложения, чтобы админ не разлогинился
      const sec = appM.initializeApp(CONFIG.firebase, "creator-" + Date.now());
      const sa = authM.initializeAuth(sec, { persistence: authM.inMemoryPersistence });
      try {
        const cred = await authM.createUserWithEmailAndPassword(sa, toEmail(login), pass);
        await fs.setDoc(fs.doc(db, "allowed", cred.user.uid), { login: login.toLowerCase(), active: true, createdAt: Date.now() });
      } finally {
        await authM.signOut(sa).catch(() => {});
        await appM.deleteApp(sec).catch(() => {});
      }
    },
    setActive: (uid, active) => fs.updateDoc(fs.doc(db, "allowed", uid), { active }),
  };
}

// ---------------- Хранилище: ДЕМО (localStorage) ----------------
function demoStore() {
  const K = "pits-demo-v1";
  const load = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch { return {}; } };
  let st = Object.assign({ pits: {}, log: [], users: [{ uid: "u1", login: "giorgi", pass: "123456", active: true, createdAt: Date.now() }], session: null }, load());
  const subs = { pits: [], log: [], users: [], auth: [] };
  const save = () => { try { localStorage.setItem(K, JSON.stringify(st)); } catch {} };
  const emit = (k) => subs[k].forEach((cb) => cb(k === "pits" ? st.pits : k === "log" ? st.log.slice(0, 30) : st.users));
  const sessionUser = () => {
    if (!st.session) return null;
    if (st.session === CONFIG.adminLogin) return { uid: "admin", login: st.session, isAdmin: true };
    const u = st.users.find((x) => x.login === st.session && x.active);
    return u ? { uid: u.uid, login: u.login, isAdmin: false } : null;
  };
  return {
    demo: true,
    onAuth(cb) { subs.auth.push(cb); cb(sessionUser()); },
    async login(l, p) {
      l = l.trim().toLowerCase();
      const ok = (l === CONFIG.adminLogin && p === "admin") || st.users.some((u) => u.login === l && u.pass === p && u.active);
      if (!ok) throw { code: "auth/invalid-credential" };
      st.session = l; save(); subs.auth.forEach((cb) => cb(sessionUser()));
    },
    async logout() { st.session = null; save(); subs.auth.forEach((cb) => cb(null)); },
    subscribePits(cb) { subs.pits.push(cb); cb(st.pits); },
    subscribeLog(cb) { subs.log.push(cb); cb(st.log.slice(0, 30)); },
    async saveKill(pitId, data) { st.pits[pitId] = { ...st.pits[pitId], ...data }; st.log.unshift({ id: String(Date.now()), pitId, ...data }); st.log = st.log.slice(0, 100); save(); emit("pits"); emit("log"); },
    subscribeUsers(cb) { subs.users.push(cb); cb(st.users); },
    async createUser(l, p) {
      l = l.toLowerCase();
      if (l === CONFIG.adminLogin || st.users.some((u) => u.login === l)) throw { code: "auth/email-already-in-use" };
      st.users.push({ uid: "u" + Date.now(), login: l, pass: p, active: true, createdAt: Date.now() }); save(); emit("users");
    },
    async setActive(uid, active) { const u = st.users.find((x) => x.uid === uid); if (u) u.active = active; save(); emit("users"); },
  };
}

// ---------------- Приложение ----------------
const PITS = CONFIG.pits.map((p) => ({ ...p }));
let store, user = null, pitData = {}, unsub = [];

function errText(e) {
  const c = e?.code || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found") || c.includes("invalid-email")) return "Неверный логин или пароль";
  if (c.includes("too-many-requests")) return "Слишком много попыток. Подождите немного.";
  if (c.includes("email-already-in-use")) return "Такой логин уже существует";
  if (c.includes("weak-password")) return "Пароль слишком простой (минимум 6 символов)";
  if (c.includes("permission-denied")) return "Нет доступа";
  if (c.includes("network")) return "Нет соединения с сервером";
  return e?.message || "Ошибка";
}

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2200);
}

function merged(p) { return { ...p, ...(pitData[p.id] || {}) }; }

function renderPits() {
  const now = Date.now();
  $("pits").innerHTML = PITS.map((p0) => {
    const p = merged(p0);
    const c = calc(p, now);
    const has = c.state !== "none";
    return `
    <article class="pit" data-id="${p.id}" data-state="${c.state}">
      <div class="pit-head">
        <div>
          <div class="pit-name">${esc(p.name)}</div>
          <div class="pit-resp">Респ: ${p.respMin} ч — ${p.respMax} ч</div>
        </div>
        <span class="pill" data-pill>${STATE_NAME[c.state]}</span>
      </div>
      ${has ? `
      <div class="timer-block">
        <div class="timer-label" data-label>${c.label}</div>
        <div class="timer" data-timer>${c.timer}</div>
        <div class="window-range">Окно: ${fDM(c.start)} ${fHM(c.start)} — ${fDM(c.end)} ${fHM(c.end)} МСК</div>
        <div class="bar">
          <div class="bar-window" style="left:${c.winFrom}%;right:0"></div>
          <div class="bar-fill" data-fill style="width:${c.pos}%"></div>
          <div class="bar-marker" data-marker style="left:${c.pos}%"></div>
        </div>
        <div class="bar-scale"><span>килл ${fHM(p.lastKill)}</span><span>${fHM(c.start)}</span><span>${fHM(c.end)}</span></div>
      </div>
      <div class="facts">
        <div class="fact"><div class="fact-k">Последний килл</div><div class="fact-v">${fHMS(p.lastKill)} <small>${fDM(p.lastKill)}</small></div></div>
        <div class="fact"><div class="fact-k">Следующий +1</div><div class="fact-v">${fHMS(c.next1)} <small>${fDM(c.next1)}</small></div></div>
        <div class="fact"><div class="fact-k">Следующий +2</div><div class="fact-v">${fHMS(c.next2)} <small>${fDM(c.next2)}</small></div></div>
        <div class="fact"><div class="fact-k">Кто записал</div><div class="fact-v">${esc(p.killedBy || "—")} <small>${p.recordedAt ? fDM(p.recordedAt) + " " + fHM(p.recordedAt) : ""}</small></div></div>
      </div>
      ${p.comment ? `<div class="comment">${esc(p.comment)}</div>` : ""}
      ` : `<div class="timer-block"><div class="timer-label">Килл ещё не записан</div><div class="timer" style="color:var(--muted)">--:--:--</div></div>`}
      <div class="pit-actions">
        <button class="btn btn-primary" data-kill="${p.id}">Записать килл</button>
        ${has ? `<button class="btn btn-ghost" data-copy="${p.id}">Скопировать</button>` : ""}
      </div>
    </article>`;
  }).join("");
}

function tick() {
  const now = Date.now();
  $("clock").textContent = fHMS(now);
  document.querySelectorAll(".pit").forEach((el) => {
    const p0 = PITS.find((x) => x.id === el.dataset.id);
    const c = calc(merged(p0), now);
    if (c.state === "none") return;
    if (el.dataset.state !== c.state) return renderPits(); // смена статуса — перерисовать
    el.querySelector("[data-timer]").textContent = c.timer;
    el.querySelector("[data-fill]").style.width = c.pos + "%";
    el.querySelector("[data-marker]").style.left = c.pos + "%";
  });
  if (!$("kill-modal").classList.contains("hidden")) updatePreview();
}

function renderLog(items) {
  if (!items.length) { $("log").innerHTML = `<div class="log-empty">Пока нет записей</div>`; return; }
  $("log").innerHTML = items.map((r) => {
    const pit = PITS.find((p) => p.id === r.pitId);
    return `<div class="log-row">
      <span class="mono">${fDM(r.recordedAt)} ${fHM(r.recordedAt)}</span>
      <span><b>${esc(pit?.name || r.pitId)}</b></span>
      <span>килл <span class="mono">${fDM(r.lastKill)} ${fHMS(r.lastKill)}</span></span>
      <span class="muted">${esc(r.killedBy)}${r.comment ? " · " + esc(r.comment) : ""}</span>
    </div>`;
  }).join("");
}

// ----- Попап записи килла -----
let killPit = null;
function setNowInputs() {
  const p = msk(Date.now());
  $("kill-date").value = `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
  $("kill-time").value = `${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
}
function updatePreview() {
  const t = fromMskInputs($("kill-date").value, $("kill-time").value);
  if (!killPit || Number.isNaN(t)) { $("kill-preview").innerHTML = ""; return; }
  const s = t + killPit.respMin * H, e = t + killPit.respMax * H;
  $("kill-preview").innerHTML = `Новое окно респа: <b>${fDM(s)} ${fHM(s)} — ${fDM(e)} ${fHM(e)}</b> МСК`;
}
function openKill(id) {
  killPit = PITS.find((p) => p.id === id);
  $("kill-title").textContent = killPit.name;
  $("kill-comment").value = "";
  $("kill-error").textContent = "";
  setNowInputs();
  updatePreview();
  $("kill-modal").classList.remove("hidden");
  setTimeout(() => $("kill-time").focus(), 30);
}
function closeModals() { document.querySelectorAll(".modal").forEach((m) => m.classList.add("hidden")); }

// ----- Админ -----
function renderUsers(list) {
  const rows = [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  $("users").innerHTML = rows.length ? rows.map((u) => `
    <div class="user-row ${u.active ? "" : "off"}">
      <div><div class="u-name">${esc(u.login)}</div><div class="u-meta">${u.active ? "доступ открыт" : "доступ закрыт"} · добавлен ${u.createdAt ? fDM(u.createdAt) : ""}</div></div>
      ${u.active
        ? `<button class="btn btn-sm btn-danger" data-off="${u.uid}">Закрыть доступ</button>`
        : `<button class="btn btn-sm btn-ghost" data-on="${u.uid}">Вернуть доступ</button>`}
    </div>`).join("") : `<div class="log-empty">Пока никого нет</div>`;
}
function genPass() {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint32Array(10));
  return Array.from(r, (x) => a[x % a.length]).join("");
}

// ----- Сессия -----
function onSignedIn(u) {
  user = u;
  $("login-view").classList.add("hidden");
  $("app-view").classList.remove("hidden");
  $("user-name").textContent = u.login;
  $("admin-btn").classList.toggle("hidden", !u.isAdmin);
  renderPits();
  $("log").innerHTML = `<div class="log-empty">Загрузка…</div>`;
  const onErr = (e) => {
    console.error(e);
    $("log").innerHTML = `<div class="log-empty" style="color:var(--passed)">Ошибка базы: ${esc(e?.code || e?.message)}</div>`;
    toast(errText(e));
  };
  unsub.push(store.subscribePits((d) => { pitData = d; renderPits(); }, onErr));
  unsub.push(store.subscribeLog(renderLog, onErr));
  if (u.isAdmin) unsub.push(store.subscribeUsers(renderUsers));
}
function onSignedOut(msg) {
  user = null;
  unsub.forEach((f) => typeof f === "function" && f());
  unsub = [];
  closeModals();
  $("app-view").classList.add("hidden");
  $("login-view").classList.remove("hidden");
  $("login-error").textContent = msg || "";
}

async function main() {
  store = CONFIG.firebase.apiKey ? await firebaseStore() : demoStore();
  if (store.demo) $("demo-hint").classList.remove("hidden");

  store.onAuth((u, msg) => (u ? onSignedIn(u) : onSignedOut(msg)));

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true;
    $("login-error").textContent = "";
    try { await store.login($("login-name").value, $("login-pass").value); $("login-pass").value = ""; }
    catch (err) { $("login-error").textContent = errText(err); }
    finally { btn.disabled = false; }
  });
  $("logout-btn").onclick = () => store.logout();

  $("pits").addEventListener("click", async (e) => {
    const k = e.target.closest("[data-kill]");
    if (k) return openKill(k.dataset.kill);
    const cp = e.target.closest("[data-copy]");
    if (cp) {
      const p = merged(PITS.find((x) => x.id === cp.dataset.copy));
      const c = calc(p, Date.now());
      const txt = `${p.name}: килл ${fDM(p.lastKill)} ${fHMS(p.lastKill)} МСК · респ ${fDM(c.start)} ${fHM(c.start)} — ${fDM(c.end)} ${fHM(c.end)} МСК`;
      try { await navigator.clipboard.writeText(txt); toast("Скопировано"); } catch { toast(txt); }
    }
  });

  $("kill-now").onclick = () => { setNowInputs(); updatePreview(); };
  $("kill-date").addEventListener("input", updatePreview);
  $("kill-time").addEventListener("input", updatePreview);
  $("kill-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const t = fromMskInputs($("kill-date").value, $("kill-time").value);
    if (Number.isNaN(t)) return ($("kill-error").textContent = "Укажите дату и время");
    if (t > Date.now() + 60e3) return ($("kill-error").textContent = "Время килла не может быть в будущем");
    // Не ждём ответа сервера: Firestore сразу применяет запись локально и досылает её сам
    const name = killPit.name;
    store.saveKill(killPit.id, { lastKill: t, killedBy: user.login, recordedAt: Date.now(), comment: $("kill-comment").value.trim() })
      .then(() => toast(`Килл ${name} сохранён на сервере`))
      .catch((err) => toast(`Ошибка записи ${name}: ${errText(err)}`));
    closeModals();
    toast(`Килл ${name} записан`);
  });

  document.querySelectorAll(".modal").forEach((m) => m.addEventListener("click", (e) => {
    if (e.target === m || e.target.closest("[data-close]")) closeModals();
  }));
  document.addEventListener("keydown", (e) => e.key === "Escape" && closeModals());

  $("admin-btn").onclick = () => { $("user-error").textContent = ""; $("admin-modal").classList.remove("hidden"); };
  $("gen-pass").onclick = () => ($("new-pass").value = genPass());
  $("user-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const login = $("new-login").value.trim(), pass = $("new-pass").value;
    const btn = e.submitter; btn.disabled = true;
    $("user-error").textContent = "";
    try {
      await store.createUser(login, pass);
      try { await navigator.clipboard.writeText(`Сайт: ${location.href}\nЛогин: ${login}\nПароль: ${pass}`); } catch {}
      toast(`Доступ для ${login} выдан · данные скопированы`);
      $("new-login").value = ""; $("new-pass").value = "";
    } catch (err) { $("user-error").textContent = errText(err); }
    finally { btn.disabled = false; }
  });
  $("users").addEventListener("click", async (e) => {
    const off = e.target.closest("[data-off]"), on = e.target.closest("[data-on]");
    try {
      if (off) await store.setActive(off.dataset.off, false);
      if (on) await store.setActive(on.dataset.on, true);
    } catch (err) { $("user-error").textContent = errText(err); }
  });

  setInterval(tick, 1000);
  tick();
}

main().catch((e) => { console.error(e); document.body.insertAdjacentHTML("beforeend", `<p style="color:#fb7185;padding:20px;position:relative">Ошибка запуска: ${esc(e.message)}</p>`); });
