/* =========================================================
   ВМЕДИА — общая база на Firebase Firestore.
   Всё, что публикует админ, сразу видно всем посетителям.
   Демо-админ:  логин admin   пароль admin123
   ========================================================= */

const DB = { session: "vm_session" }; // в localStorage храним только текущую сессию

const get = (key, def) => JSON.parse(localStorage.getItem(key) || "null") ?? def;
const set = (key, val) => localStorage.setItem(key, JSON.stringify(val));

/* ---------- Firebase ---------- */
const firebaseConfig = {
  apiKey: "AIzaSyDC6M9RWNklRYGFZfC3Qy3Vy7_QDHZkK54",
  authDomain: "my-vmedia.firebaseapp.com",
  projectId: "my-vmedia",
  storageBucket: "my-vmedia.firebasestorage.app",
  messagingSenderId: "975059286440",
  appId: "1:975059286440:web:aeaff814a453de908f459d",
  measurementId: "G-XXDCED8D6H",
};

firebase.initializeApp(firebaseConfig);
const fdb = firebase.firestore();

// Живые данные: синхронизируются между всеми устройствами автоматически
const state = { users: [], news: [], services: [], gallery: [] };

const colRef = (name) => fdb.collection(name);
const docRef = (name, id) => fdb.collection(name).doc(String(id));
const fbReady = () => !!fdb.app;

// Дата в формате «Сегодня в 14:32» / «12 ноября»
function formatDate(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return "Сегодня в " + d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) {
    return "Вчера в " + d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

// ---------- Анимации появления при скролле ----------
// Регистрируется САМЫМ ПЕРВЫМ, чтобы блоки .reveal в любом случае проявились
const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.08 }
);

document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));

// ---------- Первичное наполнение базы (один раз) ----------
async function seedFirebase() {
  const meta = fdb.collection("config").doc("seeded");
  if ((await meta.get()).exists) return;

  const now = Date.now();
  const batch = fdb.batch();

  // Пользователи: админ + те, что успели завестись в старой локальной версии
  const users = get("vm_users", null) || [
    { name: "admin", email: "admin@vmedia.ru", pass: "admin123", role: "admin" },
  ];
  users.forEach((u) => batch.set(colRef("users").doc(), u));

  // Услуги
  const services = get("vm4_services", null) || [
    { title: "ИИ-ЛАБ", price: 2000, age: "13-16 лет", desc: "Нейросети, промпт-инжиниринг, генерация изображений и музыки.", img: "img/srv-ii.jpg" },
    { title: "МЕДИА", price: 3000, age: "8-16 лет", desc: "Медиажурналистика: съёмка, монтаж, репортажи и свой канал студии.", img: "img/srv-media.jpg" },
    { title: "3D-ЛАБ", price: 3000, age: "8-16 лет", desc: "3D-моделирование и печать работ на 3D-принтерах студии.", img: "img/srv-3d.jpg" },
  ];
  services.forEach((s, i) => batch.set(colRef("services").doc(), { ...s, created: now - (services.length - i) * 1000 }));

  // Новости
  const news = get("vm_news", null) || [
    {
      text: "Открыт набор в МЕДИА-ЛАБ! 🎬\nПриглашаем ребят 13–18 лет на медиажурналистику: съёмка, монтаж, репортажи и свой канал студии. Первое занятие — бесплатно!",
      img: "img/srv-media.jpg",
      ts: now - 86400000,
    },
    {
      text: "3D-ЛАБ напечатал первую партию моделей 🖨\nНаши ученики освоили 3D-моделирование и уже печатают первые фигурки на принтерах студии. Скоро покажем фотогалерею работ!",
      img: "",
      ts: now - 86400000 * 3,
    },
  ];
  news.forEach((n) => batch.set(colRef("news").doc(), n));

  // Галерея
  const gallery = get("vm4_gallery", null) || [
    { img: "img/srv-media.jpg", caption: "Занятие в МЕДИА-ЛАБ" },
    { img: "img/srv-ii.jpg", caption: "Работа в ИИ-ЛАБ" },
    { img: "img/srv-3d.jpg", caption: "Работа в 3D-ЛАБ" },
    { img: "img/banner.jpg", caption: "Творческая студия ВМЕДИА" },
  ];
  gallery.forEach((p, i) => batch.set(colRef("gallery").doc(), { ...p, created: now - (gallery.length - i) * 1000 }));

  await batch.commit();
  await meta.set({ at: Date.now() });
}

// ---------- Сессия ----------
const currentUser = () => {
  const s = get(DB.session, null);
  if (!s) return null;
  return state.users.find((u) => u.name === s.name) || null;
};

// ==================== ТОСТЫ (вместо alert) ====================
const toastEl = document.createElement("div");
toastEl.className = "toast";
document.body.appendChild(toastEl);
let toastTimer = null;

function showToast(message, type = "success") {
  toastEl.textContent = message;
  toastEl.className = "toast show " + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = "toast"; }, 3200);
}

// ==================== ПРЕВЬЮ ВЫБРАННЫХ ФОТО ====================
function bindImgPreview(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const row = input.closest(".form-row");
  let box = null;

  input.addEventListener("change", () => {
    const file = input.files[0];
    if (!file) { if (box) { box.remove(); box = null; } return; }
    if (!box) {
      box = document.createElement("div");
      box.className = "img-preview";
      row.appendChild(box);
    }
    box.innerHTML = "";
    const img = document.createElement("img");
    img.src = URL.createObjectURL(file);
    box.appendChild(img);
  });
}

["newsImg", "galImg", "srvImg"].forEach(bindImgPreview);

// ---------- Модальное окно ----------
const authModal = document.getElementById("authModal");
const authBtn = document.getElementById("authBtn");
const modalClose = document.getElementById("modalClose");
const tabs = document.querySelectorAll(".modal-tab");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");

authBtn.addEventListener("click", () => {
  const user = currentUser();
  if (user) { logout(); } else { openModal("login"); }
});

modalClose.addEventListener("click", closeModal);

authModal.addEventListener("click", (e) => {
  if (e.target === authModal) closeModal();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeModal(); closeCabinet(); }
});

function openModal(tab) { authModal.hidden = false; switchTab(tab); }
function closeModal() { authModal.hidden = true; }

tabs.forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));

function switchTab(tab) {
  tabs.forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
  loginForm.hidden = tab !== "login";
  registerForm.hidden = tab !== "register";
  document.getElementById("loginMsg").textContent = "";
  document.getElementById("registerMsg").textContent = "";
}

// ---------- Вход ----------
loginForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("loginName").value.trim().toLowerCase();
  const pass = document.getElementById("loginPass").value;
  const msg = document.getElementById("loginMsg");

  const user = state.users.find(
    (u) => (u.name.toLowerCase() === name || (u.email || "").toLowerCase() === name) && u.pass === pass
  );

  if (!user) return showMsg(msg, "Неверный логин или пароль.", "error");

  set(DB.session, { name: user.name });
  loginForm.reset();
  closeModal();
  renderAuthState();
});

// ---------- Регистрация ----------
registerForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("regName").value.trim();
  const email = document.getElementById("regEmail").value.trim();
  const pass = document.getElementById("regPass").value;
  const pass2 = document.getElementById("regPass2").value;
  const msg = document.getElementById("registerMsg");

  if (name.length < 2) return showMsg(msg, "Имя — минимум 2 символа.", "error");
  if (!/^\S+@\S+\.\S+$/.test(email)) return showMsg(msg, "Введите корректный e-mail.", "error");
  if (pass.length < 6) return showMsg(msg, "Пароль — минимум 6 символов.", "error");
  if (pass !== pass2) return showMsg(msg, "Пароли не совпадают.", "error");

  if (state.users.some((u) => u.name.toLowerCase() === name.toLowerCase()))
    return showMsg(msg, "Такое имя уже занято.", "error");
  if (state.users.some((u) => (u.email || "").toLowerCase() === email.toLowerCase()))
    return showMsg(msg, "Этот e-mail уже зарегистрирован.", "error");

  // Аккаунт сохраняется в общей базе — будет доступен с любого устройства
  colRef("users").add({ name, email, pass, role: "user" });
  set(DB.session, { name });

  registerForm.reset();
  closeModal();
  renderAuthState();
});

function showMsg(el, text, type) {
  el.textContent = text;
  el.className = "form-msg " + type;
}

// ---------- Выход / шапка ----------
function logout() {
  localStorage.removeItem(DB.session);
  renderAuthState();
}

function renderAuthState() {
  const user = currentUser();
  const topbar = document.querySelector(".topbar-inner");
  const oldChip = document.getElementById("userChip");
  if (oldChip) oldChip.remove();
  document.getElementById("cabBtn").hidden = !user;
  if (user && !document.getElementById("cabModal").hidden) openCabinetLive(); // обновляем кабинет под текущего пользователя

  if (user) {
    authBtn.textContent = "Выйти";

    const chip = document.createElement("div");
    chip.className = "user-chip";
    chip.id = "userChip";
    chip.innerHTML = user.role === "admin"
      ? `<span>${esc(user.name)}</span><span class="role-tag">админ</span>`
      : `<span>${esc(user.name)}</span>`;

    const exit = document.createElement("button");
    exit.className = "btn-exit";
    exit.textContent = "✕";
    exit.onclick = logout;
    chip.appendChild(exit);

    topbar.appendChild(chip);
  } else {
    authBtn.textContent = "Войти";
  }

  document.getElementById("adminPanel").hidden = !(user && user.role === "admin");

  try { renderServices(); } catch (e) { console.error("services:", e); }
  try { renderNews(); }    catch (e) { console.error("news:", e); }
  try { renderGallery(); } catch (e) { console.error("gallery:", e); }
  try {
    document.getElementById("statServices").textContent = state.services.length;
    document.getElementById("statNews").textContent = state.news.length;
    document.getElementById("statPhotos").textContent = state.gallery.length;
  } catch (e) { /* статистика не критична */ }
}

// ==================== ЛИЧНЫЙ КАБИНЕТ: заметки и фото ====================
const cabModal = document.getElementById("cabModal");
const cabBtn = document.getElementById("cabBtn");
const cabClose = document.getElementById("cabClose");
const cabNotesEl = document.getElementById("cabNotes");
const cabPhotosEl = document.getElementById("cabPhotos");
const cabNoteForm = document.getElementById("cabNoteForm");
const cabPhotoForm = document.getElementById("cabPhotoForm");
const cabTabs = cabModal.querySelectorAll(".cab-tab");
let cabUnsubs = [];

// Коллекции конкретного пользователя: users/{id}/notes и users/{id}/photos
const userCol = (sub) =>
  currentUser() ? fdb.collection("users").doc(currentUser().id).collection(sub) : null;

function closeCabinet() {
  if (cabModal.hidden) return;
  cabModal.hidden = true;
  cabUnsubs.forEach((un) => un());
  cabUnsubs = [];
}

function openCabinet() {
  if (!currentUser()) { openModal("login"); return; }
  cabModal.hidden = false;
  openCabinetLive();
}

// Подписки на свои заметки/фото (живое обновление)
function openCabinetLive() {
  const user = currentUser();
  if (!user) { closeCabinet(); return; }
  cabUnsubs.forEach((un) => un());
  cabUnsubs = [];
  document.getElementById("cabName").textContent = user.name;

  const notesCol = userCol("notes");
  const photosCol = userCol("photos");
  if (!notesCol) return;

  cabUnsubs.push(notesCol.onSnapshot((snap) => {
    const notes = snap.docs.map((d) => ({ ...d.data(), id: d.id })).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    cabNotesEl.innerHTML = notes.length ? "" : "<div class='cab-empty'>Заметок пока нет — добавь первую ниже 📝</div>";
    notes.forEach((n) => {
      const div = document.createElement("div");
      div.className = "cab-note";
      div.innerHTML = `<span class="cab-note-text">${esc(n.text)}</span>` +
        `<span class="cab-note-date">${formatDate(n.ts)}</span>` +
        `<button class="cab-del" title="Удалить">✕</button>`;
      div.querySelector(".cab-del").onclick = () => notesCol.doc(n.id).delete();
      cabNotesEl.appendChild(div);
    });
  }));

  cabUnsubs.push(photosCol.onSnapshot((snap) => {
    const photos = snap.docs.map((d) => ({ ...d.data(), id: d.id })).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    cabPhotosEl.innerHTML = photos.length ? "" : "<div class='cab-empty'>Фото пока нет — добавь первое ниже 🖼</div>";
    photos.forEach((p) => {
      const div = document.createElement("div");
      div.className = "cab-photo-card";
      div.innerHTML = `<img src="${p.img}" alt="">` +
        (p.caption ? `<div class="cab-photo-cap">${esc(p.caption)}</div>` : "") +
        `<button class="cab-del" title="Удалить">✕</button>`;
      div.querySelector(".cab-del").onclick = () => photosCol.doc(p.id).delete();
      cabPhotosEl.appendChild(div);
    });
  }));
}

cabBtn.addEventListener("click", openCabinet);
cabClose.addEventListener("click", closeCabinet);
cabModal.addEventListener("click", (e) => { if (e.target === cabModal) closeCabinet(); });

// Вкладки заметки/фото
cabTabs.forEach((t) => t.addEventListener("click", () => {
  cabTabs.forEach((o) => o.classList.toggle("active", o === t));
  const photos = t.dataset.tab === "photos";
  cabNotesEl.hidden = photos;
  cabPhotosEl.hidden = !photos;
  cabNoteForm.hidden = photos;
  cabPhotoForm.hidden = !photos;
}));

// Добавить заметку
let cabNoteBusy = false;
cabNoteForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (cabNoteBusy) return;
  const col = userCol("notes");
  if (!col) return;
  const text = document.getElementById("cabNoteText").value.trim();
  if (!text) return;
  cabNoteBusy = true;
  try {
    await col.add({ text, ts: Date.now() });
    document.getElementById("cabNoteText").value = "";
    showToast("Заметка сохранена!");
  } catch (err) {
    showToast("Не получилось сохранить заметку", "error");
  } finally { cabNoteBusy = false; }
});

// Добавить своё фото
let cabPhotoBusy = false;
cabPhotoForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (cabPhotoBusy) return;
  const col = userCol("photos");
  if (!col) return;
  const file = document.getElementById("cabPhotoFile").files[0];
  if (!file) return;
  const caption = document.getElementById("cabPhotoCap").value.trim();
  cabPhotoBusy = true;
  readFile(file, async (img) => {
    try {
      await col.add({ img, caption, ts: Date.now() });
      cabPhotoForm.reset();
      showToast("Фото добавлено!");
    } catch (err) {
      showToast("Не получилось загрузить фото", "error");
    } finally { cabPhotoBusy = false; }
  });
});

// ==================== УСЛУГИ ====================
const servicesGrid = document.getElementById("servicesGrid");
const serviceSearch = document.getElementById("serviceSearch");
const priceFrom = document.getElementById("priceFrom");
const priceTo = document.getElementById("priceTo");

function renderServices() {
  const user = currentUser();
  const q = (serviceSearch.value || "").trim().toLowerCase();
  const from = parseFloat(priceFrom.value) || 0;
  const to = parseFloat(priceTo.value) || Infinity;

  const services = state.services.filter((s) => {
    const matchQ = !q || s.title.toLowerCase().includes(q) || (s.desc || "").toLowerCase().includes(q);
    const matchP = s.price >= from && s.price <= to;
    return matchQ && matchP;
  });

  servicesGrid.innerHTML = "";

  if (!services.length) {
    servicesGrid.innerHTML = "<p class='empty-note'>Ничего не найдено — попробуйте изменить фильтры 🤷</p>";
    return;
  }

  services.forEach((s, i) => {
    const card = document.createElement("article");
    card.className = "srv-card";
    card.style.animationDelay = (i * 0.06) + "s";
    card.innerHTML = `
      <div class="srv-img-wrap">
        ${s.img ? `<img src="${s.img}" alt="${esc(s.title)}" class="srv-photo">` : `<div class="srv-poster"></div>`}
        ${s.age && !s.img ? `<span class="srv-age">${esc(s.age)}</span>` : ""}
        ${user?.role === "admin" ? `<button class="srv-delete" data-id="${s.id}" title="Удалить услугу">✕</button>` : ""}
      </div>
      <div class="srv-body">
        <div class="srv-title"><span>${esc(s.title)}</span><span class="srv-price">${Number(s.price).toLocaleString("ru-RU")} ₽<small>/мес</small></span></div>
        <p class="srv-desc">${esc(s.desc || "")}</p>
        <button class="btn btn-green srv-signup" data-title="${esc(s.title)}">Записаться</button>
      </div>`;
    servicesGrid.appendChild(card);
  });

  // Фолбэк: если картинка услуги не загрузилась — фирменный постер вместо дыры
  servicesGrid.querySelectorAll(".srv-img-wrap img").forEach((imgEl) =>
    imgEl.addEventListener("error", () => {
      const wrap = imgEl.parentElement;
      const title = imgEl.alt || "";
      imgEl.remove();
      if (wrap && !wrap.querySelector(".srv-poster")) {
        const poster = document.createElement("div");
        poster.className = "srv-poster";
        const age = wrap.querySelector(".srv-age");
        if (!age && title) {
          const name = document.createElement("span");
          name.className = "srv-name";
          name.textContent = title;
          wrap.appendChild(name);
        }
        wrap.prepend(poster);
      }
    })
  );

  servicesGrid.querySelectorAll(".srv-delete").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (!confirm("Удалить эту услугу?")) return;
      docRef("services", btn.dataset.id).delete(); // пропадёт у всех автоматически
    })
  );

  servicesGrid.querySelectorAll(".srv-signup").forEach((btn) =>
    btn.addEventListener("click", () => {
      document.getElementById("cMessage").value =
        `Здравствуйте! Хочу записаться на «${btn.dataset.title}». Подскажите, пожалуйста, свободные места и расписание.`;
      document.getElementById("contact").scrollIntoView({ behavior: "smooth" });
      setTimeout(() => document.getElementById("cName").focus({ preventScroll: true }), 600);
    })
  );
}

serviceSearch.addEventListener("input", renderServices);
priceFrom.addEventListener("input", renderServices);
priceTo.addEventListener("input", renderServices);

// Добавление услуги (админ)
document.getElementById("addServiceBtn").addEventListener("click", () => {
  const title = document.getElementById("srvTitle").value.trim();
  const price = parseInt(document.getElementById("srvPrice").value, 10);
  const age = document.getElementById("srvAge").value.trim();
  const desc = document.getElementById("srvDesc").value.trim();
  const file = document.getElementById("srvImg").files[0];

  if (!title || isNaN(price) || price < 0) return showToast("Заполните название и цену услуги.", "error");

  const finish = (img) => {
    colRef("services").add({
      title, price,
      age: age || "",
      desc: desc || "",
      img: img || "",
      created: Date.now(),
    });
    ["srvTitle", "srvPrice", "srvAge", "srvDesc"].forEach((id) => (document.getElementById(id).value = ""));
    document.getElementById("srvImg").value = "";
    showToast("Услуга добавлена — уже видна всем!");
  };

  if (file) readFile(file, finish);
  else finish("");
});

// ==================== НОВОСТИ ====================
const newsList = document.getElementById("newsList");

function renderNews() {
  const user = currentUser();
  const news = state.news;
  newsList.innerHTML = "";

  if (!news.length) {
    newsList.innerHTML = "<p class='empty-note'>Новостей пока нет.</p>";
    return;
  }

  news.forEach((n, i) => {
    const card = document.createElement("article");
    card.className = "news-card";
    card.style.animationDelay = (i * 0.06) + "s";
    card.innerHTML = `
      <div class="news-head">
        <span class="news-ava">В</span>
        <div class="news-author">
          <b>ВМЕДИА</b><br>
          <span class="news-date">${formatDate(n.ts || Date.now())}</span>
        </div>
        ${user?.role === "admin" ? `<button class="news-del" data-id="${n.id}" title="Удалить">🗑</button>` : ""}
      </div>
      <div class="news-text">${esc(n.text)}</div>
      ${n.img ? `<div class="news-img"><img src="${n.img}" alt=""></div>` : ""}`;
    newsList.appendChild(card);
  });

  newsList.querySelectorAll(".news-del").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (!confirm("Удалить эту новость?")) return;
      docRef("news", btn.dataset.id).delete(); // пропадёт у всех автоматически
    })
  );
}

// Добавление новости
document.getElementById("addNewsBtn").addEventListener("click", () => {
  const text = document.getElementById("newsText").value.trim();
  const file = document.getElementById("newsImg").files[0];

  if (!text) return showToast("Напишите текст новости.", "error");

  const finish = (img) => {
    colRef("news").add({
      text,
      img,
      ts: Date.now(),
    });
    document.getElementById("newsText").value = "";
    document.getElementById("newsImg").value = "";
    showToast("Новость опубликована — уже видна всем!");
  };

  if (file) readFile(file, finish);
  else finish("");
});

// ==================== ГАЛЕРЕЯ ====================
const galleryGrid = document.getElementById("galleryGrid");
const photoCount = document.getElementById("photoCount");
let lbItems = [];

function renderGallery() {
  const user = currentUser();
  const photos = state.gallery;
  lbItems = photos;
  photoCount.textContent = photos.length + " фото";
  galleryGrid.innerHTML = "";

  photos.forEach((p) => {
    const card = document.createElement("figure");
    card.className = "g-card";
    card.title = p.caption;
    card.innerHTML = `
      <img src="${p.img}" alt="${esc(p.caption)}">
      <figcaption class="g-caption">${esc(p.caption)}</figcaption>
      ${user?.role === "admin" ? `<button class="g-delete" data-id="${p.id}" title="Удалить фото">✕</button>` : ""}`;
    galleryGrid.appendChild(card);
  });

  // Фолбэк для битых картинок
  galleryGrid.querySelectorAll(".g-card img").forEach((imgEl) =>
    imgEl.addEventListener("error", () => {
      imgEl.closest(".g-card").classList.add("no-img");
      imgEl.remove();
    })
  );

  galleryGrid.querySelectorAll(".g-delete").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!confirm("Удалить это фото?")) return;
      docRef("gallery", btn.dataset.id).delete(); // пропадёт у всех автоматически
    })
  );
}

// Добавление фото
document.getElementById("addPhotoBtn").addEventListener("click", () => {
  const caption = document.getElementById("galCaption").value.trim();
  const file = document.getElementById("galImg").files[0];

  if (!file) return showToast("Выберите файл фото.", "error");
  if (!caption) return showToast("Введите подпись к фото.", "error");

  readFile(file, (img) => {
    colRef("gallery").add({ img, caption, created: Date.now() });
    document.getElementById("galCaption").value = "";
    document.getElementById("galImg").value = "";
    showToast("Фото добавлено — уже видно всем!");
  });
});

// Чтение файла в dataURL со сжатием (лимит Firestore — 1 МБ на документ)
function readFile(file, cb) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const MAX = 1100;
      const scale = Math.min(1, MAX / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      cb(c.toDataURL("image/jpeg", 0.75));
    };
    img.onerror = () => cb(reader.result);
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

// ==================== ЛАЙТБОКС ГАЛЕРЕИ ====================
const lightbox = document.getElementById("lightbox");
const lbImg = document.getElementById("lbImg");
const lbCaption = document.getElementById("lbCaption");
const lbCounter = document.getElementById("lbCounter");
let lbIndex = 0;

function lbShow() {
  const item = lbItems[lbIndex];
  if (!item) return;
  lbImg.src = item.img;
  lbImg.alt = item.caption;
  lbCaption.textContent = item.caption;
  lbCounter.textContent = (lbIndex + 1) + " / " + lbItems.length;
  // перезапуск анимации появления
  lbImg.style.animation = "none";
  void lbImg.offsetWidth;
  lbImg.style.animation = "";
}

function openLightbox(i) {
  lbIndex = i;
  lbShow();
  lightbox.hidden = false;
  document.body.style.overflow = "hidden";
}

function closeLightbox() {
  lightbox.hidden = true;
  lbImg.src = "";
  document.body.style.overflow = "";
}

function lbStep(dir) {
  if (!lbItems.length) return;
  lbIndex = (lbIndex + dir + lbItems.length) % lbItems.length;
  lbShow();
}

// Клик по карточке галереи (но не по кнопке удаления)
galleryGrid.addEventListener("click", (e) => {
  if (e.target.closest(".g-delete")) return;
  const card = e.target.closest(".g-card");
  if (!card) return;
  const idx = [...galleryGrid.querySelectorAll(".g-card")].indexOf(card);
  if (idx >= 0 && lbItems[idx]) openLightbox(idx);
});

document.getElementById("lbClose").addEventListener("click", closeLightbox);
document.getElementById("lbPrev").addEventListener("click", () => lbStep(-1));
document.getElementById("lbNext").addEventListener("click", () => lbStep(1));

// Любое фото на сайте (карточка услуги, картинка новости) — клик → полный экран
function openAnyPhoto(src, caption) {
  lbItems = [{ img: src, caption: caption || "" }];
  lbIndex = 0;
  lbShow();
  lightbox.hidden = false;
  document.body.style.overflow = "hidden";
}

document.addEventListener("click", (e) => {
  if (e.target.closest(".srv-delete")) return;
  const img = e.target.closest(".srv-img-wrap img, .news-img img");
  if (!img) return;
  openAnyPhoto(img.src, img.alt || "");
});

// Клик по тёмному фону закрывает
lightbox.addEventListener("click", (e) => {
  if (e.target === lightbox) closeLightbox();
});

// Клавиатура: Esc и стрелки
document.addEventListener("keydown", (e) => {
  if (lightbox.hidden) return;
  if (e.key === "Escape") closeLightbox();
  else if (e.key === "ArrowLeft") lbStep(-1);
  else if (e.key === "ArrowRight") lbStep(1);
});

// Свайп на телефоне
let lbTouchX = null;
lightbox.addEventListener("touchstart", (e) => {
  lbTouchX = e.touches[0].clientX;
}, { passive: true });
lightbox.addEventListener("touchend", (e) => {
  if (lbTouchX === null) return;
  const dx = e.changedTouches[0].clientX - lbTouchX;
  if (Math.abs(dx) > 50) lbStep(dx > 0 ? -1 : 1);
  lbTouchX = null;
});

// ==================== ФОРМА «НАПИСАТЬ НАМ» (Formspree) ====================
const contactForm = document.getElementById("contactForm");
const contactMsg = document.getElementById("contactMsg");

contactForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  const btn = contactForm.querySelector('button[type="submit"]');
  btn.disabled = true;
  showMsg(contactMsg, "Отправляем...", "success");

  try {
    const res = await fetch(contactForm.action, {
      method: "POST",
      body: new FormData(contactForm),
      headers: { Accept: "application/json" },
    });

    if (!res.ok) throw new Error("Formspree: " + res.status);

    showMsg(contactMsg, "Сообщение отправлено! Ответим вам на указанную почту ✉️", "success");
    showToast("Сообщение отправлено!");
    contactForm.reset();
  } catch (err) {
    showMsg(
      contactMsg,
      "Не удалось отправить. Проверьте интернет или напишите нам ВКонтакте 💬",
      "error"
    );
  } finally {
    btn.disabled = false;
  }
});

// ==================== FAQ ====================
const faqItems = document.querySelectorAll(".faq-item");
faqItems.forEach((item) =>
  item.addEventListener("toggle", () => {
    if (item.open) faqItems.forEach((o) => { if (o !== item) o.open = false; });
  })
);

// Защита от HTML-инъекций
function esc(s) {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

// ==================== НАСТРОЙКА СЕРВЕРА ====================
// Если сайт открыт через сервер app.py (http://127.0.0.1:5000 или
// https://твой-ник.pythonanywhere.com) — ИИ-бот и ВК-лента работают по-настоящему.
// Если открыт просто как HTML-файл — бот отвечает демо-заготовками.

// Если сайт публикуется на статическом хостинге (HIXO и т.п.), а сервер app.py
// работает на PythonAnywhere — впиши сюда адрес сервера, например:
// const API_OVERRIDE = "https://твой-ник.pythonanywhere.com";
const API_OVERRIDE = "https://ilyatat.pythonanywhere.com";

const API_BASE = API_OVERRIDE || (location.protocol.startsWith("http") ? location.origin : "");

// ==================== ЛЕНТА ВК ====================
const VK_GROUP_URL = "https://vk.com/blogsatka";

function vkNote(html) {
  return `<div class="vk-note">${html}</div>`;
}

function linkify(s) {
  return esc(s)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}

function buildVkCard(p) {
  const card = document.createElement("article");
  card.className = "vk-card";

  const d = new Date(p.date * 1000);
  const dateStr = d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) +
    ", " + d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

  const photosHtml = p.photos && p.photos.length
    ? `<div class="vk-photos n${Math.min(p.photos.length, 4)}">` +
      p.photos.slice(0, 4).map((u) => `<img src="${u}" alt="Фото из группы ВК" loading="lazy">`).join("") +
      `</div>`
    : "";

  const videoHtml = p.video
    ? `<div class="vk-video"><iframe src="https://vk.com/video_ext.php?oid=${p.video.oid}&id=${p.video.id}&hd=2" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen frameborder="0" loading="lazy"></iframe></div>`
    : "";

  card.innerHTML = `
    <div class="vk-head">
      <span class="vk-ava">В</span>
      <div class="vk-name"><b>ВМЕДИА</b><span class="vk-date">${dateStr}</span></div>
    </div>
    ${p.text ? `<div class="vk-text">${linkify(p.text)}</div>` : ""}
    ${photosHtml}${videoHtml}
    <div class="vk-foot">
      <span>❤ ${p.likes || 0}</span>
      <a class="vk-link-out" href="${p.link}" target="_blank" rel="noopener">Открыть в ВК ↗</a>
    </div>`;

  return card;
}

async function loadVkFeed() {
  const list = document.getElementById("vkList");
  if (!list) return;

  if (!API_BASE) {
    list.innerHTML = vkNote(
      `💬 Мы регулярно публикуем новости и фото в нашей группе ВКонтакте.<br>` +
      `<a href="${VK_GROUP_URL}" target="_blank" rel="noopener">Загляните к нам в группу!</a>`
    );
    return;
  }

  list.innerHTML = vkNote("Загружаем ленту…");

  try {
    const res = await fetch(`${API_BASE}/api/vk-feed?count=8`);
    if (!res.ok) throw new Error("server " + res.status);
    const data = await res.json();
    const posts = data.posts || [];
    if (!posts.length) {
      list.innerHTML = vkNote("Постов пока нет — загляните в группу!");
      return;
    }
    list.innerHTML = "";
    posts.forEach((p) => list.appendChild(buildVkCard(p)));
  } catch (e) {
    list.innerHTML = vkNote(
      `Лента временно недоступна, но мы всегда на связи в ВК! ` +
      `<a href="${VK_GROUP_URL}" target="_blank" rel="noopener">Открыть группу ↗</a>`
    );
  }
}

// ==================== ИИ-ПОМОЩНИК ====================
const aiLauncher = document.getElementById("aiLauncher");
const aiPanel = document.getElementById("aiPanel");
const aiBody = document.getElementById("aiBody");
const aiForm = document.getElementById("aiForm");
const aiText = document.getElementById("aiText");
const aiHistory = [];

function aiOpen() {
  aiPanel.hidden = false;
  aiLauncher.classList.add("hidden");
  if (!aiBody.children.length) {
    aiAddMsg("bot", "Привет! Я В-Медиа Бот 🤖 Расскажу о направлениях и ценах, помогу разобраться с сайтом и составлю красивое письмо для записи. Спроси что-нибудь!");
  }
  aiText.focus();
}

function aiClosePanel() {
  aiPanel.hidden = true;
  aiLauncher.classList.remove("hidden");
}

function aiAddMsg(role, text) {
  const div = document.createElement("div");
  div.className = "ai-msg " + role;
  div.innerHTML = esc(text).replace(/\n/g, "<br>");
  aiBody.appendChild(div);
  aiBody.scrollTop = aiBody.scrollHeight;
  return div;
}

function aiTyping(on) {
  let t = aiBody.querySelector(".ai-typing");
  if (on && !t) {
    t = document.createElement("div");
    t.className = "ai-msg bot ai-typing";
    t.innerHTML = "<span></span><span></span><span></span>";
    aiBody.appendChild(t);
    aiBody.scrollTop = aiBody.scrollHeight;
  } else if (!on && t) t.remove();
}

// Демо-ответы, пока сервер не подключён
function aiDemoAnswer(q) {
  const s = q.toLowerCase();
  if (/цена|стоит|стоимость|₽|рубл/.test(s)) {
    return "Наши направления:\n• ИИ-ЛАБ — 2 000 ₽/мес (13–16 лет)\n• МЕДИА — 3 000 ₽/мес (8–16 лет)\n• 3D-ЛАБ — 3 000 ₽/мес (8–16 лет)\n• 🐍 Программирование — 2 200 ₽/мес (10–16 лет)\n\nПервое занятие — бесплатно! 😊";
  }
  if (/запис|занять|придти|прийти|начать/.test(s)) {
    return "Записаться очень просто:\n1. Напиши нам ВКонтакте (кнопка 💬 внизу справа)\n2. Или отправь сообщение через форму в разделе «Контакты»\n3. Или позвони/подойди в студию — адрес в контактах\n\nПервое занятие бесплатное — приходи пробовать! ✨";
  }
  if (/письмо|почт|mail/.test(s)) {
    return "Вот готовое письмо — можно скопировать и отправить:\n\nЗдравствуйте! Хочу записать своего ребёнка в творческую студию «ВМЕДИА» в Сатке. Нас интересует направление МЕДИА-ЛАБ. Подскажите, пожалуйста, как записаться на первое бесплатное занятие и когда удобно подъехать.\nЗаранее спасибо!\n\nХочешь, я изменю направление или добавлю что-то в письмо? 😊";
  }
  if (/сайт|раздел|страниц|где/.test(s)) {
    return "На сайте есть:\n• «Услуги» — направления и цены\n• «Новости» — что у нас нового\n• «ВК-лента» — посты из нашей группы ВК\n• «Фото» — как проходят занятия\n• «FAQ» — частые вопросы\n• «Контакты» — форма связи и кнопки почты/ВК 💌";
  }
  if (/пайтон|python|программ/.test(s)) {
    return "У нас есть направление 🐍 Программирование (10–16 лет, 2 200 ₽/мес): Python, алгоритмы и свои мини-игры. Записаться можно через ВК или форму в контактах!";
  }
  return "Я демо-версия, пока работаю без нейросети 🙈 Но могу рассказать о ценах, направлениях и помочь составить письмо — попробуй кнопки ниже или спроси об этом!";
}

async function aiSend() {
  aiTyping(true);
  try {
    if (!API_BASE) {
      await new Promise((r) => setTimeout(r, 700));
      const last = [...aiHistory].reverse().find((m) => m.role === "user");
      const reply = aiDemoAnswer(last ? last.content : "");
      aiAddMsg("bot", reply);
      aiHistory.push({ role: "assistant", content: reply });
    } else {
      const res = await fetch(`${API_BASE}/api/ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: aiHistory.slice(-12) }),
      });
      if (!res.ok) throw new Error("server " + res.status);
      const data = await res.json();
      const reply = data.reply || "Что-то я задумалась… спроси ещё раз 🙂";
      aiAddMsg("bot", reply);
      aiHistory.push({ role: "assistant", content: reply });
    }
  } catch (e) {
    // Сервер недоступен — отвечаем демо-ответами, чтобы бот не молчал
    const last = [...aiHistory].reverse().find((m) => m.role === "user");
    const reply = aiDemoAnswer(last ? last.content : "");
    aiAddMsg("bot", reply);
    aiHistory.push({ role: "assistant", content: reply });
  } finally {
    aiTyping(false);
  }
}

aiLauncher.addEventListener("click", aiOpen);
document.getElementById("aiClose").addEventListener("click", aiClosePanel);

// Клик мимо панели — закрыть
document.addEventListener("click", (e) => {
  if (aiPanel.hidden) return;
  if (!aiPanel.contains(e.target) && !aiLauncher.contains(e.target)) aiClosePanel();
});

aiForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = aiText.value.trim();
  if (!q) return;
  aiText.value = "";
  aiAddMsg("user", q);
  aiHistory.push({ role: "user", content: q });
  aiSend();
});

// Быстрые кнопки-подсказки
aiPanel.querySelectorAll(".ai-chips button").forEach((btn) =>
  btn.addEventListener("click", () => {
    const q = btn.dataset.q;
    aiAddMsg("user", q);
    aiHistory.push({ role: "user", content: q });
    aiSend();
  })
);

// ---------- Старт: подключаемся к общей базе Firebase ----------
// Живая подписка: любые изменения сразу прилетают всем посетителям
function listen(name, key, sortFn) {
  colRef(name).onSnapshot(
    (snap) => {
      state[key] = snap.docs
        .map((d) => ({ ...d.data(), id: d.id }))
        .sort(sortFn);
      try { renderAuthState(); } catch (e) { console.error(key + ":", e); }
    },
    (err) => {
      console.error("Firestore " + name + ":", err);
      showToast("Нет связи с общей базой. Проверьте правила Firestore в консоли Firebase.", "error");
    }
  );
}

listen("users",    "users",    () => 0);
listen("news",     "news",     (a, b) => (b.ts || 0) - (a.ts || 0));
listen("services", "services", (a, b) => (a.created || 0) - (b.created || 0));
listen("gallery",  "gallery",  (a, b) => (a.created || 0) - (b.created || 0));

seedFirebase().catch((e) => console.error("seed:", e));
try { loadVkFeed(); } catch (e) { console.error("vk-feed:", e); }
