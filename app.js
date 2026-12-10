const dbName = "KinonVideoLibrary";
let db;
let videos = [];
let currentView = "all";
let layout = "grid";
let isAdmin = localStorage.getItem("kinonAdminSession") === "active";
let currentAdminId = localStorage.getItem("kinonCurrentAdminId") || "";
let admins = loadAdmins();

if (isAdmin && !currentAdminId) {
  const owner = admins.find((admin) => admin.owner);
  if (owner) {
    currentAdminId = owner.id;
    localStorage.setItem("kinonCurrentAdminId", owner.id);
  }
}

function isOwner() {
  return isAdmin && admins.some((admin) => admin.id === currentAdminId && admin.owner);
}

function loadAdmins() {
  const saved = localStorage.getItem("kinonAdmins");
  if (saved) {
    const existing = JSON.parse(saved);
    const owner = existing.find((admin) => admin.owner);
    if (owner) {
      owner.name = "stenli2024";
      owner.pin = "stenli2024";
      localStorage.setItem("kinonAdmins", JSON.stringify(existing));
    }
    return existing;
  }
  const defaults = [{ id: "owner", name: "stenli2024", pin: "stenli2024", owner: true, blocked: false }];
  localStorage.setItem("kinonAdmins", JSON.stringify(defaults));
  return defaults;
}

function saveAdmins() {
  localStorage.setItem("kinonAdmins", JSON.stringify(admins));
}

const grid = document.querySelector("#videoGrid");
const emptyState = document.querySelector("#emptyState");
const fileInput = document.querySelector("#fileInput");
const searchInput = document.querySelector("#searchInput");
const sortSelect = document.querySelector("#sortSelect");
const dropOverlay = document.querySelector("#dropOverlay");
const playerDialog = document.querySelector("#playerDialog");
const mainPlayer = document.querySelector("#mainPlayer");

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("videos")) {
        const store = request.result.createObjectStore("videos", { keyPath: "id" });
        store.createIndex("name", "name", { unique: false });
      }
      if (!request.result.objectStoreNames.contains("media")) {
        const store = request.result.createObjectStore("media", { keyPath: "id" });
        store.createIndex("name", "name", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function getAllVideos() {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["videos", "media"], "readonly");
    const legacyRequest = transaction.objectStore("videos").getAll();
    const mediaRequest = transaction.objectStore("media").getAll();
    transaction.oncomplete = () => {
      const legacy = legacyRequest.result.map((item) => ({ ...item, mediaType: item.mediaType || "video" }));
      resolve([...legacy, ...mediaRequest.result]);
    };
    transaction.onerror = () => reject(transaction.error);
  });
}

function saveVideo(record) {
  return new Promise((resolve, reject) => {
    const storeName = record.mediaType === "video" && !record.migrated ? "videos" : "media";
    const request = db.transaction(storeName, "readwrite").objectStore(storeName).put(record);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function deleteVideo(id, record) {
  return new Promise((resolve, reject) => {
    const storeName = record.mediaType === "video" && !record.migrated ? "videos" : "media";
    const request = db.transaction(storeName, "readwrite").objectStore(storeName).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** unit)).toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "--:--";
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}

function getFilteredVideos() {
  const query = searchInput.value.trim().toLowerCase();
  let result = videos.filter((video) => {
    const matchesQuery = video.name.toLowerCase().includes(query);
    const matchesCategory = currentView === "all" || currentView === "favorites" ? (currentView === "favorites" ? video.favorite : true) : video.mediaType === currentView;
    return matchesQuery && matchesCategory;
  });

  const sort = sortSelect.value;
  result.sort((a, b) => {
    if (sort === "oldest") return a.addedAt - b.addedAt;
    if (sort === "name") return a.name.localeCompare(b.name);
    if (sort === "size") return b.size - a.size;
    return b.addedAt - a.addedAt;
  });
  return result;
}

function updateStorage() {
  const total = videos.reduce((sum, video) => sum + video.size, 0);
  document.querySelector("#storageSize").textContent = formatBytes(total);
  document.querySelector("#storageBar").style.width = `${Math.min(total / (1024 ** 3) * 100, 100)}%`;
}

function render() {
  const filtered = getFilteredVideos();
  grid.className = `video-grid ${layout === "list" ? "list" : ""}`;
  grid.innerHTML = "";
  emptyState.classList.toggle("visible", filtered.length === 0);

  filtered.forEach((video) => {
    const card = document.createElement("article");
    card.className = "video-card";

    const url = URL.createObjectURL(video.blob);
    const preview = video.mediaType === "image"
      ? `<img src="${url}" alt="${escapeHtml(video.name)}" />`
      : video.mediaType === "comics"
        ? `<div class="comic-preview">CBZ</div>`
        : `<video preload="metadata" muted src="${url}"></video><span class="duration">${formatDuration(video.duration)}</span>`;
    card.innerHTML = `
      <div class="thumbnail" role="button" tabindex="0" aria-label="${escapeHtml(video.name)} ni ochish">
        ${preview}
        ${video.mediaType === "video" ? '<button class="play-button" tabindex="-1" aria-label="Pley">▶</button>' : '<button class="open-button" tabindex="-1" aria-label="Ochish">↗</button>'}
      </div>
      <div class="card-row">
        <div class="card-copy">
          <h3 class="card-title" title="${escapeHtml(video.name)}">${escapeHtml(video.name)}</h3>
          <p class="card-meta">${formatBytes(video.size)} · ${new Date(video.addedAt).toLocaleDateString("uz-UZ")}</p>
        </div>
        <button class="icon-button favorite ${video.favorite ? "active" : ""}" aria-label="Sevimlilar">${video.favorite ? "♥" : "♡"}</button>
        <button class="icon-button delete" aria-label="O‘chirish">×</button>
      </div>`;

    const thumbnail = card.querySelector(".thumbnail");
    thumbnail.addEventListener("click", () => openPlayer(video));
    thumbnail.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") openPlayer(video);
    });
    card.querySelector(".favorite").addEventListener("click", async (event) => {
      event.stopPropagation();
      video.favorite = !video.favorite;
      await saveVideo(video);
      render();
    });
    card.querySelector(".delete").addEventListener("click", async (event) => {
      event.stopPropagation();
      if (!confirm(`“${video.name}” o‘chirilsinmi?`)) return;
      await deleteVideo(video.id, video);
      videos = videos.filter((item) => item.id !== video.id);
      render();
      updateStorage();
    });

    grid.appendChild(card);
  });
  updateStorage();
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = value;
  return element.innerHTML;
}

function openPlayer(video) {
  const playerUrl = URL.createObjectURL(video.blob);
  const mainImage = document.querySelector("#mainImage");
  const comicViewer = document.querySelector("#comicViewer");
  mainPlayer.hidden = video.mediaType !== "video";
  mainImage.hidden = video.mediaType !== "image";
  comicViewer.hidden = video.mediaType !== "comics";
  if (video.mediaType === "video") {
    if (mainPlayer.src) URL.revokeObjectURL(mainPlayer.src);
    mainPlayer.src = playerUrl;
    mainPlayer.play().catch(() => {});
  } else if (video.mediaType === "image") {
    mainImage.src = playerUrl;
  } else {
    comicViewer.src = playerUrl;
  }
  document.querySelector("#playerTitle").textContent = video.name;
  document.querySelector("#playerMeta").textContent = `${formatBytes(video.size)} · ${video.mediaType === "video" ? formatDuration(video.duration) : video.mediaType === "comics" ? "Komiks" : "Rasm"}`;
  playerDialog.showModal();
}

async function addFiles(fileList) {
  if (!isAdmin) {
    document.querySelector("#loginDialog").showModal();
    return;
  }
  const files = Array.from(fileList).filter((file) => file.type.startsWith("video/") || file.type.startsWith("image/") || /\.(mp4|webm|mov|m4v|avi|mkv|jpg|jpeg|png|gif|webp|pdf|cbz|cbr|epub)$/i.test(file.name));
  for (const file of files) {
    const existing = videos.find((video) => video.name === file.name && video.size === file.size);
    if (existing) continue;

    const mediaType = file.type.startsWith("image/") || /\.(jpg|jpeg|png|gif|webp)$/i.test(file.name)
      ? "image"
      : /\.(pdf|cbz|cbr|epub)$/i.test(file.name) ? "comics" : "video";
    const duration = mediaType === "video" ? await readDuration(file) : 0;
    const record = {
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      name: file.name,
      size: file.size,
      type: file.type,
      blob: file,
      mediaType,
      duration,
      favorite: false,
      addedAt: Date.now()
    };
    await saveVideo(record);
    videos.push(record);
  }
  render();
}

function readDuration(file) {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    video.preload = "metadata";
    video.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(video.duration); };
    video.onerror = () => { URL.revokeObjectURL(url); resolve(0); };
    video.src = url;
  });
}

document.querySelector("#addButton").addEventListener("click", () => fileInput.click());
document.querySelector("#emptyAddButton").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (event) => { addFiles(event.target.files); event.target.value = ""; });
searchInput.addEventListener("input", render);
sortSelect.addEventListener("change", render);

document.querySelectorAll(".nav-item[data-category]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    currentView = button.dataset.category;
    const labels = {
      all: ["Kutubxona", "Barcha media"],
      video: ["Videolar", "Videolar"],
      comics: ["Komikslar", "Komikslar"],
      image: ["Rasmlar", "Rasmlar"],
      favorites: ["Sevimlilar", "Sevimli media"]
    };
    document.querySelector("#viewLabel").textContent = labels[currentView][0];
    document.querySelector("#pageTitle").textContent = labels[currentView][1];
    searchInput.placeholder = currentView === "image" ? "Rasmlarni izlash" : currentView === "comics" ? "Komikslarni izlash" : currentView === "video" ? "Videolarni izlash" : "Media izlash";
    updateAdminUi();
    render();
  });
});

document.querySelector("#gridView").addEventListener("click", () => {
  layout = "grid";
  document.querySelector("#gridView").classList.add("active");
  document.querySelector("#listView").classList.remove("active");
  render();
});
document.querySelector("#listView").addEventListener("click", () => {
  layout = "list";
  document.querySelector("#listView").classList.add("active");
  document.querySelector("#gridView").classList.remove("active");
  render();
});

document.querySelector("#closePlayer").addEventListener("click", () => playerDialog.close());
playerDialog.addEventListener("close", () => mainPlayer.pause());

window.addEventListener("dragenter", (event) => { event.preventDefault(); dropOverlay.classList.add("visible"); });
window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("dragleave", (event) => {
  if (event.relatedTarget === null) dropOverlay.classList.remove("visible");
});
window.addEventListener("drop", (event) => {
  event.preventDefault();
  dropOverlay.classList.remove("visible");
  addFiles(event.dataTransfer.files);
});

function updateAdminUi() {
  const addButton = document.querySelector("#addButton");
  const emptyAddButton = document.querySelector("#emptyAddButton");
  const addLabel = currentView === "image" ? "Rasm qo‘shish" : currentView === "comics" ? "Komiks qo‘shish" : currentView === "video" ? "Video qo‘shish" : "Media qo‘shish";
  addButton.hidden = !isAdmin;
  addButton.querySelector("span:last-child").textContent = addLabel;
  emptyAddButton.hidden = !isAdmin;
  emptyAddButton.querySelector("span:last-child").textContent = addLabel;
  document.querySelector("#emptyLoginButton").hidden = true;
  document.querySelector("#accountButton").hidden = !isAdmin;
  document.querySelector("#accountButton").textContent = isAdmin ? "Chiqish" : "Admin kirish";
  document.querySelector("#adminForm").hidden = !isOwner();
}

function renderAdmins() {
  const list = document.querySelector("#adminList");
  list.innerHTML = "";
  admins.forEach((admin) => {
    const row = document.createElement("div");
    row.className = "admin-row";
    row.innerHTML = `<div><strong>${escapeHtml(admin.name)}</strong><span>${admin.owner ? "Asosiy admin" : admin.blocked ? "Bloklangan" : "Admin"}</span></div>`;
    if (!admin.owner && isOwner()) {
      const button = document.createElement("button");
      button.className = "block-button";
      button.textContent = admin.blocked ? "Blokdan chiqarish" : "Bloklash";
      button.addEventListener("click", () => {
        admin.blocked = !admin.blocked;
        saveAdmins();
        renderAdmins();
      });
      row.appendChild(button);
    }
    list.appendChild(row);
  });
}

document.querySelector("#accountButton").addEventListener("click", () => {
  if (isAdmin) {
    isAdmin = false;
    currentAdminId = "";
    localStorage.removeItem("kinonAdminSession");
    localStorage.removeItem("kinonCurrentAdminId");
    updateAdminUi();
  } else {
    document.querySelector("#loginDialog").showModal();
  }
});
document.querySelector("#emptyLoginButton").addEventListener("click", () => document.querySelector("#loginDialog").showModal());
document.querySelector("#adminNavButton").addEventListener("click", () => {
  if (!isAdmin) {
    document.querySelector("#loginDialog").showModal();
  } else {
    renderAdmins();
    document.querySelector("#adminDialog").showModal();
  }
});

document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => document.querySelector(`#${button.dataset.close}`).close());
});

document.querySelector("#loginForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = document.querySelector("#loginName").value.trim().toLowerCase();
  const pin = document.querySelector("#loginPin").value;
  const admin = admins.find((item) => item.name.toLowerCase() === name);
  const error = document.querySelector("#loginError");
  if (!admin) { error.textContent = "Bunday admin topilmadi."; return; }
  if (admin.blocked) { error.textContent = "Bu admin bloklangan."; return; }
  if (admin.pin !== pin) { error.textContent = "PIN-kod noto‘g‘ri."; return; }
  isAdmin = true;
  currentAdminId = admin.id;
  localStorage.setItem("kinonAdminSession", "active");
  localStorage.setItem("kinonCurrentAdminId", admin.id);
  document.querySelector("#loginDialog").close();
  event.target.reset();
  error.textContent = "";
  updateAdminUi();
});

document.querySelector("#adminForm").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!isOwner()) return;
  const name = document.querySelector("#newAdminName").value.trim();
  const pin = document.querySelector("#newAdminPin").value;
  if (!name || !pin) return;
  if (admins.some((admin) => admin.name.toLowerCase() === name.toLowerCase())) return;
  admins.push({ id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, name, pin, owner: false, blocked: false });
  saveAdmins();
  renderAdmins();
  event.target.reset();
});

renderAdmins();
updateAdminUi();

openDatabase()
  .then(async (database) => {
    db = database;
    videos = await getAllVideos();
    render();
  })
  .catch(() => {
    document.querySelector("#pageTitle").textContent = "Brauzer xotirasi ochilmadi";
  });
