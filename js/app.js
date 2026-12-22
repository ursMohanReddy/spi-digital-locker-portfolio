(function () {
  const D = window.PORTFOLIO_DATA;
  let currentPage = "home";
  let activeVerilogTab = "wiring";
  let activeDecisionFilter = "All";

  const sidebarNav = document.getElementById("sidebarNav");
  const mainContent = document.getElementById("mainContent");
  const sidebar = document.getElementById("sidebar");
  const cmdModal = document.getElementById("cmdModal");
  const cmdInput = document.getElementById("cmdInput");
  const cmdResults = document.getElementById("cmdResults");
  const projectPhotoUrls = new Map();

  function init() {
    initTheme();
    document.getElementById("activeReviewPill").textContent = D.meta.activeReview;
    renderSidebar();
    bindGlobalEvents();
    const initialHash = location.hash.replace("#", "");
    navigate(D.pages.some((p) => p.id === initialHash) ? initialHash : "home", false);
  }

  function renderSimulatorLab(p) {
    const N = D.meta.storedPasscode.length;
    const codes = Array.from({ length: 2 ** N }, (_, value) => value.toString(2).padStart(N, "0"));
    const selectedCode = window.SPISimulator ? window.SPISimulator.getStoredCode() : D.meta.storedPasscode;
    return `
      ${pageHead(p, `Explore the ${N}-bit serial lock: choose a stored code, load any input vector, then watch each clock edge and the comparator result.`)}
      <div class="card">
        <div class="card-title"><span>Simulator Controls</span><span class="badge b-purple">Conceptual Model · Not Hardware Measurements</span></div>
        <div class="sim-lab-settings">
          <label>Stored code
            <select id="simStoredCode">
              ${codes.map((code) => `<option value="${code}" ${code === selectedCode ? "selected" : ""}>${code}</option>`).join("")}
            </select>
          </label>
          <label class="sim-speed-control">Clock animation speed
            <input id="simSpeed" type="range" min="150" max="1200" step="50" value="500" />
            <span id="simSpeedReadout">500 ms per step</span>
          </label>
        </div>
        <p class="sim-lab-hint">Choose an input vector below, then select Send Code or advance one phase at a time with Step Clock.</p>
        <div class="sim-test-vectors" aria-label="Quick input code choices">
          ${codes.map((code) => `<button class="btn btn-subtle" data-sim-test-code="${code}">Load ${code}</button>`).join("")}
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>Live Transfer Bench</span>
          <span class="badge b-blue" id="simCycleReadout">IDLE</span>
        </div>
        <div class="telemetry-box sim-lab-telemetry">
          <div class="telemetry-top">
            <span>${N}-BIT INPUT → SERIAL LINK → LOCK</span>
            <span id="simCodeReadout">TX: ${N}'b${D.meta.storedPasscode} | Stored: ${N}'b${selectedCode}</span>
          </div>
          <div class="padlock-readout">
            <div class="padlock-state" id="padlockText"><span style="color:#ef4444">🔒 LOCKED</span></div>
            <div class="led-bank">
              <div class="led-item"><div class="led" id="ledGreen"></div><span>UNLOCK</span></div>
              <div class="led-item"><div class="led red-on" id="ledRed"></div><span>LOCK</span></div>
            </div>
          </div>
          <div class="dip-row">
            ${D.meta.storedPasscode.split("").map((bit, index) => `<button class="dip-btn ${bit === "1" ? "on" : ""}" data-bit="${index}"><span>D${N - 1 - index}</span><strong>${bit}</strong></button>`).join("")}
          </div>
          <div class="hero-actions sim-lab-actions">
            <button class="btn btn-primary" id="simTransmit">▶ Send Code</button>
            <button class="btn btn-outline" id="simStep">Step Clock</button>
            <button class="btn btn-outline" id="simReset">Reset</button>
          </div>
        </div>
        <div class="sim-canvas-wrap">
          <canvas id="spiCanvas" aria-label="SPI digital locker timing waveform"></canvas>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>2-Bit Comparator Truth Table</span><span class="badge b-green">All ${codes.length} Inputs</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Entered code</th><th>Stored code</th><th>Comparator</th><th>Expected lock</th></tr></thead>
            <tbody id="simLabTruthRows">
              ${codes.map((code) => `<tr><td class="mono">${code}</td><td class="mono">${selectedCode}</td><td>${code === selectedCode ? "A = B" : code > selectedCode ? "A > B" : "A < B"}</td><td><span class="badge ${code === selectedCode ? "b-green" : "b-red"}">${code === selectedCode ? "UNLOCKED" : "LOCKED"}</span></td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function initTheme() {
    const saved = localStorage.getItem("spi-theme") || "light";
    const savedPalette = localStorage.getItem("spi-palette") || "yellow";
    document.documentElement.setAttribute("data-theme", saved);
    document.documentElement.setAttribute("data-palette", savedPalette);
    document.getElementById("themeToggle").textContent = saved === "dark" ? "☀️" : "🌙";
    document.getElementById("paletteSelect").value = savedPalette;
  }

  function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    setTimeout(() => t.classList.remove("show"), 2200);
  }

  function openProjectPhotoDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("This browser does not support saved photo galleries."));
        return;
      }
      const request = window.indexedDB.open("spi-project-gallery", 1);
      let blocked = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("photos")) {
          db.createObjectStore("photos", { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        if (blocked) {
          request.result.close();
          return;
        }
        resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error("Could not open the saved photo gallery."));
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Photo gallery is blocked by another open page. Close older portfolio tabs and try again."));
      };
    });
  }

  async function getProjectPhotos() {
    const db = await openProjectPhotoDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("photos", "readonly");
      const request = transaction.objectStore("photos").getAll();
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result.sort((a, b) => b.createdAt - a.createdAt));
      };
      transaction.onerror = () => {
        db.close();
        reject(transaction.error || new Error("Could not read the saved photo gallery."));
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error || new Error("Reading the photo gallery was cancelled."));
      };
    });
  }

  function verifyProjectPhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      const finish = (isValid) => {
        URL.revokeObjectURL(url);
        resolve(isValid);
      };
      image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
      image.onerror = () => finish(false);
      image.src = url;
    });
  }

  async function saveProjectPhotos(fileList) {
    const files = Array.from(fileList);
    if (!files.length) return 0;
    const maxFileSize = 15 * 1024 * 1024;
    const invalidFiles = files.filter((file) => !file.type.startsWith("image/") || file.size > maxFileSize);
    if (invalidFiles.length) {
      const names = invalidFiles.map((file) => file.name).join(", ");
      throw new Error(`Choose image files up to 15 MB each. Not added: ${names}`);
    }
    const invalidImages = [];
    for (const file of files) {
      if (!await verifyProjectPhoto(file)) invalidImages.push(file.name);
    }
    if (invalidImages.length) {
      throw new Error(`These files could not be opened as images and were not added: ${invalidImages.join(", ")}`);
    }

    const photos = files.map((file) => ({
      id: window.crypto && window.crypto.randomUUID
        ? window.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: file.name,
      type: file.type,
      blob: file,
      createdAt: Date.now()
    }));
    const db = await openProjectPhotoDb();
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction("photos", "readwrite");
        const store = transaction.objectStore("photos");
        photos.forEach((photo) => store.add(photo));
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error("Could not save your photos."));
        transaction.onabort = () => reject(transaction.error || new Error("Saving your photos was cancelled."));
      });
    } finally {
      db.close();
    }
    return photos.length;
  }

  async function deleteProjectPhoto(id) {
    const db = await openProjectPhotoDb();
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction("photos", "readwrite");
        transaction.objectStore("photos").delete(id);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error("Could not delete the selected photo."));
        transaction.onabort = () => reject(transaction.error || new Error("Deleting the selected photo was cancelled."));
      });
    } finally {
      db.close();
    }
  }

  async function deleteAllProjectPhotos() {
    const db = await openProjectPhotoDb();
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction("photos", "readwrite");
        transaction.objectStore("photos").clear();
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error("Could not clear the photo gallery."));
        transaction.onabort = () => reject(transaction.error || new Error("Clearing the photo gallery was cancelled."));
      });
    } finally {
      db.close();
    }
  }

  async function renderProjectPhotoGallery() {
    const gallery = document.getElementById("projectPhotoGallery");
    if (!gallery) return;
    projectPhotoUrls.forEach((url) => URL.revokeObjectURL(url));
    projectPhotoUrls.clear();
    gallery.replaceChildren();

    const photos = await getProjectPhotos();
    document.getElementById("clearProjectPhotos").disabled = photos.length === 0;
    if (!photos.length) {
      const empty = document.createElement("p");
      empty.className = "project-photo-empty";
      empty.textContent = "No personal project photos added yet.";
      gallery.appendChild(empty);
      return;
    }

    photos.forEach((photo) => {
      const figure = document.createElement("figure");
      figure.className = "project-photo";
      const image = document.createElement("img");
      const imageUrl = URL.createObjectURL(photo.blob);
      projectPhotoUrls.set(photo.id, imageUrl);
      image.src = imageUrl;
      image.alt = photo.name;
      image.loading = "lazy";
      image.addEventListener("click", () => {
        document.getElementById("lightboxImg").src = imageUrl;
        document.getElementById("lightboxCaption").textContent = photo.name;
        document.getElementById("lightbox").classList.remove("hidden");
      });
      const caption = document.createElement("figcaption");
      const name = document.createElement("span");
      name.textContent = photo.name;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn btn-outline";
      remove.textContent = "Delete photo";
      remove.addEventListener("click", async () => {
        remove.disabled = true;
        try {
          await deleteProjectPhoto(photo.id);
          await renderProjectPhotoGallery();
          showToast("Photo deleted");
        } catch (error) {
          console.error(error);
          remove.disabled = false;
          showToast(error.message || "Could not delete the photo.");
        }
      });
      caption.append(name, remove);
      figure.append(image, caption);
      gallery.appendChild(figure);
    });
  }

  function renderSidebar() {
    const groups = [
      { key: "core", label: "Core 16-Step Record" },
      { key: "ongoing", label: "Ongoing & Final Pages" },
      { key: "resources", label: "Review Resources" }
    ];

    const liveCount = D.pages.filter((p) => p.group !== "resources" && p.status !== "upcoming").length;
    document.getElementById("sidebarProgressChip").textContent = `${liveCount} / 16 Active`;

    sidebarNav.innerHTML = groups
      .map((g) => {
        const items = D.pages
          .filter((p) => p.group === g.key)
          .map(
            (p) => `
          <button class="nav-item ${p.id === currentPage ? "active" : ""}" data-page="${p.id}">
            <span class="nav-item-left">
              <span class="nav-num">${p.num}</span>
              <span class="nav-label">${p.title}</span>
            </span>
            <span class="status-dot status-${p.status}" title="${p.status}"></span>
          </button>`
          )
          .join("");
        return `<div class="nav-group-title">${g.label}</div>${items}`;
      })
      .join("");

    sidebarNav.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (location.pathname.replace(/\\/g, "/").includes("/pages/")) {
          location.href = `${btn.dataset.page}.html#${btn.dataset.page}`;
        } else {
          navigate(btn.dataset.page);
        }
        sidebar.classList.remove("open");
      });
    });
  }

  function navigate(pageId, pushHash = true) {
    if (currentPage === "verification" && pageId !== "verification") {
      projectPhotoUrls.forEach((url) => URL.revokeObjectURL(url));
      projectPhotoUrls.clear();
    }
    currentPage = pageId;
    if (pushHash) location.hash = pageId;
    renderSidebar();
    const pageMeta = D.pages.find((p) => p.id === pageId) || D.pages[0];
    mainContent.innerHTML = `<div class="page-wrap">${renderPage(pageMeta)}</div>`;
    mainContent.scrollTop = 0;
    bindPageInteractions(pageId);
  }

  function pageHead(p, subtitle) {
    return `
      <div class="page-head">
        <div>
          <div class="page-kicker">${p.step} · Due ${p.due}</div>
          <h1 class="page-title">${p.title}</h1>
          ${subtitle ? `<p class="page-sub">${subtitle}</p>` : ""}
        </div>
        <div class="date-stamp">Date-stamp: ${p.dateStamp}</div>
      </div>`;
  }

  function renderPage(p) {
    switch (p.id) {
      case "home": return renderHome();
      case "team": return renderTeam(p);
      case "problem": return renderProblem(p);
      case "concepts": return renderConcepts(p);
      case "frs": return renderFRs(p);
      case "architecture": return renderArchitecture(p);
      case "calculations": return renderCalculations(p);
      case "integration": return renderIntegration(p);
      case "simLab": return renderSimulatorLab(p);
      case "verification": return renderVerification(p);
      case "validation": return renderValidation(p);
      case "failures": return renderFailures(p);
      case "notebook": return renderNotebook(p);
      case "reviews": return renderReviews(p);
      case "reflections": return renderReflections(p);
      case "demo": return renderDemo(p);
      case "files": return renderFiles(p);
      case "roadmap": return renderRoadmap(p);
      case "evidence": return renderEvidence(p);
      case "risks": return renderRisks(p);
      default: return renderHome();
    }
  }

  function renderHome() {
    const N = D.meta.storedPasscode.length; // code width (2 bits = 4 variations)
    const bitsInit = D.meta.storedPasscode.split("").map(Number);
    return `
      <section class="hero-card">
        <div class="hero-grid">
          <div>
            <div class="hero-badges">
              <span class="hero-badge">EE-VDT · SEM V MINI PROJECT</span>
              <span class="hero-badge">SPI-STYLE SERIAL LINK</span>
              <span class="hero-badge">6 ICs · LOGISIM + BREADBOARD</span>
            </div>
            <h1>${D.meta.projectTitle}</h1>
            <p>${D.meta.intro}</p>
            <div class="hero-actions">
              <button class="btn btn-primary" data-jump="architecture">Explore Architecture →</button>
              <button class="btn btn-outline" data-jump="verification">Circuit & Verification</button>
              <button class="btn btn-outline" data-jump="simLab">Open Simulator Lab</button>
              <button class="btn btn-outline" data-jump="notebook">Weekly Notebook</button>
            </div>
          </div>

          <div class="telemetry-box">
            <div class="telemetry-top">
              <span>LIVE ${N}-BIT LOCKER BENCH</span>
              <span id="simCodeReadout">TX: ${N}'b${D.meta.storedPasscode} | Stored: ${N}'b${D.meta.storedPasscode}</span>
            </div>
            <div class="padlock-readout">
              <div class="padlock-state" id="padlockText"><span style="color:#ef4444">🔒 LOCKED</span></div>
              <div class="led-bank">
                <div class="led-item"><div class="led" id="ledGreen"></div><span>UNLOCK</span></div>
                <div class="led-item"><div class="led red-on" id="ledRed"></div><span>LOCK</span></div>
              </div>
            </div>
            <div class="dip-row">
              ${bitsInit
                .map(
                  (b, i) => `
                <button class="dip-btn ${b ? "on" : ""}" data-bit="${i}">
                  <span>D${N - 1 - i}</span><strong>${b}</strong>
                </button>`
                )
                .join("")}
            </div>
            <div class="hero-actions">
              <button class="btn btn-primary" id="simTransmit" style="flex:1">▶ Send Code</button>
              <button class="btn btn-outline" id="simStep">Step Clock</button>
              <button class="btn btn-outline" id="simReset">Reset</button>
            </div>
          </div>
        </div>
      </section>

      <div class="grid-4">
        <div class="card card-hover"><div class="kpi-label">Access Code</div><div class="kpi-val">${N}-Bit</div><div class="kpi-sub">${2 ** N} combinations · Stored ${N}'b${D.meta.storedPasscode}</div></div>
        <div class="card card-hover"><div class="kpi-label">Hardware</div><div class="kpi-val">6 ICs</div><div class="kpi-sub">NE555 · 74163 · 74165 · 74595 · 7485 · 7432</div></div>
        <div class="card card-hover"><div class="kpi-label">Functional Reqs</div><div class="kpi-val">${D.frs.length} FRs</div><div class="kpi-sub">Ready for Review 3 Freeze</div></div>
        <div class="card card-hover"><div class="kpi-label">Last Updated</div><div class="kpi-val" style="font-size:19px">${D.meta.lastUpdated}</div><div class="kpi-sub">${D.meta.teamId} · ${D.meta.activeReview}</div></div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>Interactive Serial Transfer Timing (conceptual view)</span>
          <span class="badge b-blue" id="simCycleReadout">IDLE</span>
        </div>
        <p style="font-size:13px;color:var(--text-muted)">Toggle the ${N} DIP switches above (try <code>${D.meta.storedPasscode}</code> for UNLOCK or any other code to stay LOCKED), then click <strong>Send Code</strong> or <strong>Step Clock</strong> to watch the code shift across one bit per clock pulse.</p>
        <div class="sim-canvas-wrap">
          <canvas id="spiCanvas"></canvas>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>16-Step Design Progress Strip</span>
          <span class="badge b-green">Click any step to jump</span>
        </div>
        <div class="step-strip">
          ${D.steps16
            .map(
              (s) => `
            <button class="step-pill ${s.state}" data-jump="${s.page}">
              <div>${s.n}</div><div>${s.label}</div>
            </button>`
            )
            .join("")}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-title"><span>Project Objectives</span><span class="badge b-purple">${D.meta.objectives.length} Goals</span></div>
          <ul style="padding-left:18px;font-size:13.5px;display:grid;gap:6px">
            ${D.meta.objectives.map((o) => `<li>${o}</li>`).join("")}
          </ul>
        </div>
        <div class="card">
          <div class="card-title"><span>Latest Dated Update</span><span class="badge b-blue">${D.notebook[0].date}</span></div>
          <p style="font-size:13.5px;margin-bottom:10px"><strong>Objective:</strong> ${D.notebook[0].objective}</p>
          <p style="font-size:13.5px;margin-bottom:10px"><strong>Decision:</strong> ${D.notebook[0].decision}</p>
          <p style="font-size:13.5px;color:var(--text-muted);margin-bottom:14px"><strong>Next Action:</strong> ${D.notebook[0].next}</p>
          <button class="btn btn-subtle" data-jump="notebook">Open Full Engineering Notebook →</button>
        </div>
      </div>`;
  }
  function renderTeam(p) {
    return `
      ${pageHead(p, `${D.meta.teamId} · Subsystem ownership and rotating Portfolio Lead schedule.`)}
      <div style="display:flex;flex-direction:column;gap:16px">
        ${D.team
          .map(
            (m) => {
              const fileName = m.photo || m.initials + ".jpg";
              const rawImageUrl = `https://raw.githubusercontent.com/ursMohanReddy/spi-digital-locker-portfolio/main/assets/team/${fileName}`;
              return `
          <div class="card card-hover" style="display:flex;gap:24px;align-items:center;flex-wrap:wrap">
            <div style="width:260px;height:220px;border-radius:14px;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-weight:800;font-size:34px;font-family:var(--font-mono);overflow:hidden;flex-shrink:0">
              <img src="assets/team/${fileName}" alt="${m.name}" class="zoomable" style="width:260px;height:220px;object-fit:cover;object-position:${m.photo ? "left center" : "center center"};cursor:zoom-in" onerror="this.onerror=function(){this.style.display='none';this.parentElement.appendChild(document.createTextNode('${m.initials}'))};this.src='${rawImageUrl}'"/>
            </div>
            <div style="flex:1;min-width:260px">
              <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:6px">
                <div style="font-weight:800;font-size:22px">${m.name}</div>
                <span class="badge ${m.status === "Current Lead" ? "b-blue" : "b-slate"}">${m.status}</span>
              </div>
              <div class="mono" style="font-size:13px;color:var(--text-muted);margin-bottom:14px">${m.usn}</div>
              <p style="font-size:14.5px;margin-bottom:6px"><strong>Role:</strong> ${m.role}</p>
              <p style="font-size:14.5px;color:var(--text-muted);margin-bottom:6px"><strong>Owned Subsystem:</strong> ${m.subsystem}</p>
              <p style="font-size:14.5px;color:var(--text-muted)"><strong>Portfolio Lead Window:</strong> ${m.leadReview}</p>
            </div>
          </div>`;
            }
          )
          .join("")}
      </div>
      <div class="card">
        <div class="card-title"><span>Portfolio Lead Rotation & Faculty Mentor</span><span class="badge b-purple">${D.meta.mentor}</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Member</th><th>USN</th><th>Owned Subsystem</th><th>Portfolio Lead Window</th></tr></thead>
            <tbody>
              ${D.team.map((m) => `<tr><td><strong>${m.name}</strong></td><td class="mono">${m.usn}</td><td>${m.subsystem}</td><td><span class="badge b-blue">${m.leadReview}</span></td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }
  function renderProblem(p) {
    return `
      ${pageHead(p, "Step 01 — Need statement, quantified design inputs, background study, and candidate FRs.")}
      <div class="card"><div class="card-title"><span>Problem Statement</span><span class="badge b-red">Context</span></div><p style="font-size:14px">${D.meta.problemStatement}</p></div>
      <div class="card">
        <div class="card-title"><span>Quantified Design Inputs</span><span class="badge b-blue">Source-Tagged</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Parameter</th><th>Quantified Value / Spec</th><th>Source</th></tr></thead>
            <tbody>
              ${D.designInputs.map((d) => `<tr><td><strong>${d.param}</strong></td><td class="mono">${d.value}</td><td><span class="badge b-slate">${d.source}</span></td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div class="grid-2">
        ${D.backgroundStudy
          .map(
            (b) => `
          <div class="card card-hover">
            <div class="card-title"><span>${b.title}</span><span class="badge b-purple">${b.type}</span></div>
            <p style="font-size:13.5px;color:var(--text-muted)">${b.takeaway}</p>
          </div>`
          )
          .join("")}
      </div>`;
  }

  function renderConcepts(p) {
    const totals = D.pughCriteria.reduce(
      (acc, r) => ({ a: acc.a + r.weight * r.a, b: acc.b + r.weight * r.b, c: acc.c + r.weight * r.c }),
      { a: 0, b: 0, c: 0 }
    );
    return `
      ${pageHead(p, "Step 02 — Evaluated alternatives, rejected options retained with reasons, and weighted Pugh matrix.")}
      <div class="grid-3">
        ${D.concepts
          .map(
            (c) => `
          <div class="card card-hover">
            <div class="card-title"><span>${c.name}</span><span class="badge ${c.badgeClass}">${c.badge}</span></div>
            <p style="font-size:13.5px;margin-bottom:10px">${c.summary}</p>
            <p style="font-size:12.5px;color:var(--emerald);margin-bottom:6px"><strong>Strengths:</strong> ${c.pros}</p>
            <p style="font-size:12.5px;color:var(--rose)"><strong>Trade-offs:</strong> ${c.cons}</p>
          </div>`
          )
          .join("")}
      </div>
      <div class="card">
        <div class="card-title"><span>Weighted Pugh Decision Matrix</span><span class="badge b-green">Winner: Concept A (+${totals.a})</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Selection Criterion</th><th>Weight</th><th>Concept A (SPI)</th><th>Concept B (Parallel)</th><th>Concept C (UART)</th></tr></thead>
            <tbody>
              ${D.pughCriteria
                .map(
                  (r) => `<tr><td>${r.criterion}</td><td class="mono">${r.weight}</td><td class="mono">${r.a > 0 ? "+1" : r.a}</td><td class="mono">${r.b > 0 ? "+1" : r.b}</td><td class="mono">${r.c > 0 ? "+1" : r.c}</td></tr>`
                )
                .join("")}
              <tr style="font-weight:800;background:var(--surface-alt)">
                <td>Weighted Total</td><td class="mono">—</td>
                <td class="mono" style="color:var(--emerald)">+${totals.a} (CHOSEN)</td>
                <td class="mono">${totals.b}</td>
                <td class="mono">${totals.c}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function renderFRs(p) {
    const N = D.meta.storedPasscode.length;
    const savedFreezeDate = localStorage.getItem("spi-fr-freeze-date") || "";
    const freezeDate = /^\d{4}-\d{2}-\d{2}$/.test(savedFreezeDate) ? savedFreezeDate : "";
    return `
      ${pageHead(p, "Step 03 — Live Functional Requirements Table (Appendix C) with verification methods and freeze history.")}
      <div class="card">
        <div class="card-title"><span>Functional Requirements (FR1 – FR5)</span><span class="badge b-amber">Freeze Scheduled at Review 3</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>Requirement Statement</th><th>Target</th><th>Verification Method</th><th>Status</th></tr></thead>
            <tbody>
              ${D.frs
                .map(
                  (f) => `<tr><td class="mono"><strong>${f.id}</strong></td><td>${f.desc}</td><td class="mono">${f.target}</td><td>${f.method}</td><td><span class="badge b-blue">${f.status}</span></td></tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div class="card">
        <div class="card-title"><span>FR Change History Log</span><span class="badge b-slate">Audit Trail</span></div>
        <p style="font-size:13.5px;color:var(--text-muted)"><strong>18 Nov 2026:</strong> Standardized all FR bit-widths to ${N}-bit access codes following Review 1 observation. Freeze date will be stamped upon Mentor sign-off at Review 3.</p>
        <div class="freeze-date-field">
          <label for="frFreezeDate">Mentor approval / FR freeze date</label>
          <input id="frFreezeDate" type="date" value="${freezeDate}" />
          <span>Saved in this browser. Add the date after mentor approval.</span>
        </div>
      </div>`;
  }

  function renderArchitecture(p) {
    const N = D.meta.storedPasscode.length;
    return `
      ${pageHead(p, "Steps 04–05 — Six-IC serial architecture (NE555, 74163, 74165, 74595, 7485, 7432). Click any block to inspect ports and governing FRs.")}
      <div class="card">
        <div class="card-title"><span>Interactive Six-IC Signal Flow</span><span class="badge b-blue">Animated Bus · Click Any Block</span></div>
        <svg class="arch-svg" viewBox="0 0 920 270" xmlns="http://www.w3.org/2000/svg">
          <rect x="12" y="45" width="160" height="175" rx="12" fill="#0c2018" stroke="#ffb800" stroke-width="2" class="arch-node" data-arch="input"/>
          <text x="92" y="108" text-anchor="middle" fill="#ffb800" font-family="Inter" font-weight="700" font-size="14">Code Entry</text>
          <text x="92" y="132" text-anchor="middle" fill="#c9d8cf" font-family="JetBrains Mono" font-size="11">${N}-bit DIP Switches</text>
          <text x="92" y="152" text-anchor="middle" fill="#9db5a8" font-family="JetBrains Mono" font-size="10">FR1 · FR5</text>

          <line x1="172" y1="132" x2="218" y2="132" stroke="#ffb800" stroke-width="2.5" class="spi-flow"/>

          <rect x="218" y="30" width="195" height="205" rx="14" fill="#0c2018" stroke="#ffb800" stroke-width="2" class="arch-node" data-arch="master"/>
          <text x="315" y="65" text-anchor="middle" fill="#ffb800" font-family="Inter" font-weight="800" font-size="15">Sender Stage</text>
          <text x="315" y="92" text-anchor="middle" fill="#e6ede8" font-family="JetBrains Mono" font-size="12">NE555 Clock</text>
          <text x="315" y="118" text-anchor="middle" fill="#9db5a8" font-family="JetBrains Mono" font-size="11">74163 Counter</text>
          <text x="315" y="144" text-anchor="middle" fill="#9db5a8" font-family="JetBrains Mono" font-size="11">74165 PISO Register</text>
          <text x="315" y="198" text-anchor="middle" fill="#10b981" font-family="JetBrains Mono" font-size="11">Governs: FR1, FR4</text>

          <g class="arch-node" data-arch="bus">
            <line x1="413" y1="85" x2="545" y2="85" stroke="#10b981" stroke-width="3" class="spi-flow"/>
            <text x="479" y="76" text-anchor="middle" fill="#10b981" font-family="JetBrains Mono" font-weight="700" font-size="11">SERIAL DATA →</text>

            <line x1="413" y1="135" x2="545" y2="135" stroke="#ffb800" stroke-width="3" class="spi-flow"/>
            <text x="479" y="126" text-anchor="middle" fill="#ffb800" font-family="JetBrains Mono" font-weight="700" font-size="11">SHARED CLOCK →</text>

            <line x1="413" y1="185" x2="545" y2="185" stroke="#a855f7" stroke-width="3" class="spi-flow"/>
            <text x="479" y="176" text-anchor="middle" fill="#a855f7" font-family="JetBrains Mono" font-weight="700" font-size="11">LOAD / LATCH →</text>
          </g>

          <rect x="545" y="30" width="195" height="205" rx="14" fill="#0c2018" stroke="#8b5cf6" stroke-width="2" class="arch-node" data-arch="slave"/>
          <text x="642" y="65" text-anchor="middle" fill="#a78bfa" font-family="Inter" font-weight="800" font-size="15">Receiver Stage</text>
          <text x="642" y="92" text-anchor="middle" fill="#e6ede8" font-family="JetBrains Mono" font-size="12">74595 SIPO Register</text>
          <text x="642" y="118" text-anchor="middle" fill="#9db5a8" font-family="JetBrains Mono" font-size="11">7485 Comparator</text>
          <text x="642" y="144" text-anchor="middle" fill="#9db5a8" font-family="JetBrains Mono" font-size="11">Stored: ${N}'b${D.meta.storedPasscode}</text>
          <text x="642" y="198" text-anchor="middle" fill="#a78bfa" font-family="JetBrains Mono" font-size="11">Governs: FR2, FR3</text>

          <line x1="740" y1="132" x2="778" y2="132" stroke="#10b981" stroke-width="2.5" class="spi-flow"/>

          <rect x="778" y="45" width="130" height="175" rx="12" fill="#0c2018" stroke="#10b981" stroke-width="2" class="arch-node" data-arch="compare"/>
          <text x="843" y="88" text-anchor="middle" fill="#10b981" font-family="Inter" font-weight="700" font-size="13">Lock Output</text>
          <text x="843" y="118" text-anchor="middle" fill="#10b981" font-family="JetBrains Mono" font-size="11">● Green: A = B</text>
          <text x="843" y="140" text-anchor="middle" fill="#ef4444" font-family="JetBrains Mono" font-size="11">● Red: A ≠ B</text>
          <text x="843" y="170" text-anchor="middle" fill="#9db5a8" font-family="JetBrains Mono" font-size="10">7432 OR gate</text>
        </svg>

        <div id="archInspector" style="margin-top:14px;padding:14px;border-radius:10px;background:var(--surface-alt);border:1px solid var(--border)">
          <strong>Inspector:</strong> Click any block above to view its port interface, governing FR, and design responsibility.
        </div>
      </div>

      <div class="grid-2">
        ${D.archBlocks
          .map(
            (b) => `
          <div class="card card-hover">
            <div class="card-title"><span>${b.title}</span><span class="badge b-blue">${b.fr}</span></div>
            <div class="mono" style="font-size:11.5px;color:var(--accent);margin-bottom:8px">${b.ports}</div>
            <p style="font-size:13.5px;color:var(--text-muted)">${b.desc}</p>
          </div>`
          )
          .join("")}
      </div>`;
  }

  function renderCalculations(p) {
    const bom = D.bom;
    const money = (n) => n.toFixed(2);
    return `
      ${pageHead(p, "Steps 06–09 — Detailed timing, logic, output-load and component calculations with final measurements pending breadboard verification.")}
      <div class="grid-2">
        <div class="card">
          <div class="card-title"><span>Calc 01 · NE555 Clock Frequency</span><span class="badge b-blue">Serves FR1, FR4</span></div>
          <p class="mono calc-formula">f ≈ 1.44 / ((R1 + 2R2) × C)</p>
          <p class="calc-note"><strong>Requirement:</strong> few-hertz clock, one visible shift per clock pulse.</p>
          <div class="calc-steps">
            <div><span>1</span><p>Select purchased capacitor <strong>C = 4.7 µF</strong>.</p></div>
            <div><span>2</span><p>Choose standard resistors <strong>R1 = 10 kΩ</strong>, <strong>R2 = 10 kΩ</strong>.</p></div>
            <div><span>3</span><p><strong>f ≈ 1.44 / ((10k + 20k) × 4.7µ)</strong></p></div>
            <div><span>4</span><p><strong>f ≈ 10.21 Hz</strong>; period <strong>T ≈ 98 ms</strong>.</p></div>
          </div>
          <p class="calc-result"><strong>Design result:</strong> 10.21 Hz is visible and gives about 98 ms between shifts. Final measured frequency is pending Step 13.</p>
        </div>
        <div class="card">
          <div class="card-title"><span>Calc 02 · Status LED Resistor</span><span class="badge b-green">Serves FR3</span></div>
          <p class="mono calc-formula">R = (V_supply − V_LED) / I_LED</p>
          <div class="calc-steps">
            <div><span>1</span><p>Assume <strong>5 V supply</strong>, red/green LED drop <strong>2 V</strong>.</p></div>
            <div><span>2</span><p>Design current target: <strong>I_LED = 10 mA</strong>.</p></div>
            <div><span>3</span><p><strong>R = (5 − 2) / 0.010 = 300 Ω</strong>.</p></div>
            <div><span>4</span><p>Select next higher standard value <strong>330 Ω</strong>.</p></div>
          </div>
          <p class="calc-result"><strong>Design result:</strong> about <strong>9.09 mA</strong> per LED at 330 Ω. Confirm actual LED voltage and IC source/sink current before final wiring.</p>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>Calc 03 · Transfer and Counter Timing</span><span class="badge b-amber">2-Bit Window</span></div>
        <div class="calc-grid">
          <div class="calc-block">
            <strong>Transfer duration</strong>
            <p><span class="mono">2 bits × 98 ms ≈ 196 ms</span></p>
            <p>Each 74165 bit is shifted on one clock pulse; 74595 receives both bits and presents a stable 2-bit code.</p>
          </div>
          <div class="calc-block">
            <strong>Counter limit</strong>
            <p><span class="mono">74163 count = 00 → 01 → 10</span></p>
            <p>The two active shift states are 01 and 10. Decode state 10 to stop or latch the attempt, preventing extra shifts.</p>
          </div>
          <div class="calc-block">
            <strong>Reset behavior</strong>
            <p><span class="mono">Reset → Red ON · Green OFF</span></p>
            <p>The safe state is independent of stored-code coincidence and must be verified before normal operation.</p>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>Calc 04 · 7485 Comparator Truth Table</span><span class="badge b-purple">4/4 Codes</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Entered A</th><th>Stored B</th><th>A &gt; B</th><th>A = B</th><th>A &lt; B</th><th>Output</th></tr></thead>
            <tbody>
              <tr><td class="mono">00</td><td class="mono">10</td><td>0</td><td>0</td><td>1</td><td><span class="badge b-red">Red · Locked</span></td></tr>
              <tr><td class="mono">01</td><td class="mono">10</td><td>0</td><td>0</td><td>1</td><td><span class="badge b-red">Red · Locked</span></td></tr>
              <tr><td class="mono">10</td><td class="mono">10</td><td>0</td><td>1</td><td>0</td><td><span class="badge b-green">Green · Unlocked</span></td></tr>
              <tr><td class="mono">11</td><td class="mono">10</td><td>1</td><td>0</td><td>0</td><td><span class="badge b-red">Red · Locked</span></td></tr>
            </tbody>
          </table>
        </div>
        <p style="font-size:12.5px;color:var(--text-muted);margin-top:10px">Tie unused upper 7485 inputs to the correct fixed logic levels and set the cascade inputs for comparison of the 2-bit code.</p>
      </div>

      <div class="card">
        <div class="card-title"><span>Bill of Materials</span><span class="badge b-purple">Total ₹${money(bom.total)}</span></div>
        <p style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px">${bom.invoice}</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Part</th><th>Qty</th><th>Rate (₹)</th><th>Amount (₹)</th></tr></thead>
            <tbody>
              ${bom.items.map((i) => `<tr><td>${i.n}</td><td>${i.part}</td><td>${i.qty}</td><td class="mono">${money(i.rate)}</td><td class="mono">${money(i.amount)}</td></tr>`).join("")}
              <tr><td></td><td colspan="3"><strong>Sub Total</strong></td><td class="mono">${money(bom.subtotal)}</td></tr>
              <tr><td></td><td colspan="3">CGST (9%)</td><td class="mono">${money(bom.cgst)}</td></tr>
              <tr><td></td><td colspan="3">SGST (9%)</td><td class="mono">${money(bom.sgst)}</td></tr>
              <tr><td></td><td colspan="3"><strong>Total (as per invoice)</strong></td><td class="mono"><strong>${money(bom.total)}</strong></td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="scaffold-box">
        <h3>Full Schematic & Wiring Table Unlock at Review 4</h3>
        <p style="margin-top:6px;font-size:13.5px">Add your Logisim-evolution circuit image and the pin-by-pin breadboard wiring table here before Review 4.</p>
      </div>`;
  }

  function renderIntegration(p) {
    const filtered = activeDecisionFilter === "All" ? D.decisions : D.decisions.filter((d) => d.level === activeDecisionFilter);
    const counts = D.foundationCourses.map((c) => ({
      course: c,
      count: D.decisions.filter((d) => d.course.toLowerCase().includes(c.toLowerCase()) || d.meets.toLowerCase().includes(c.toLowerCase())).length
    }));
    const priority = {
      "Digital Circuits": { rank: "CORE", detail: "Combinational logic · flip-flops · counters · registers" },
      "Analog Electronic Circuits": { rank: "HIGH", detail: "NE555 RC timing · oscillator stability · LEDs" },
      "Digital System Design (Verilog)": { rank: "HIGH", detail: "Datapath modelling · state sequencing · simulation" },
      "Computer Organization": { rank: "SUPPORT", detail: "Control sequencing · input · datapath · output" },
      "Microcontrollers & Interfacing": { rank: "SUPPORT", detail: "Serial transfer concepts · clock · data · latch" }
    };

    return `
      ${pageHead(p, "Steps 03–13 — Decision cards linked to the five subjects that directly support this project.")}
      <div class="card">
        <div class="card-title">
          <span>Decision Cards (${filtered.length} shown)</span>
          <div style="display:flex;gap:6px">
            ${["All", "Named", "Applied", "Verified"]
              .map((lvl) => `<button class="btn ${activeDecisionFilter === lvl ? "btn-primary" : "btn-subtle"}" data-filter="${lvl}" style="padding:5px 10px;font-size:12px">${lvl}</button>`)
              .join("")}
          </div>
        </div>
        <div class="grid-2" style="margin-top:12px">
          ${filtered
            .map(
              (d) => `
            <div class="card" style="background:var(--surface-alt)">
              <div class="card-title"><span>${d.id} · ${d.title}</span><span class="badge ${d.level === "Verified" ? "b-green" : d.level === "Applied" ? "b-blue" : "b-amber"}">${d.level}</span></div>
              <p style="font-size:12.5px;margin-bottom:6px"><strong>Options:</strong> ${d.options}</p>
              <p style="font-size:12.5px;margin-bottom:6px"><strong>FR Served:</strong> <span class="mono">${d.fr}</span> · <strong>Course:</strong> ${d.course}</p>
              <p style="font-size:12.5px;margin-bottom:6px"><strong>Foundation Concept:</strong> ${d.concept}</p>
              <p style="font-size:12.5px;margin-bottom:6px"><strong>Concept Applied:</strong> ${d.applied}</p>
              <p style="font-size:12.5px;margin-bottom:6px"><strong>Where Courses Meet:</strong> ${d.meets}</p>
              <p style="font-size:12.5px;color:var(--text-muted)"><strong>Predicted:</strong> ${d.predicted} | <strong>Measured:</strong> ${d.measured}</p>
              <p style="font-size:12.5px;color:var(--text-muted);margin-top:6px"><strong>Learning:</strong> ${d.learning}</p>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>Subject Integration Map</span><span class="badge b-purple">Importance Branches</span></div>
        <div class="foundation-tree">
          <div class="tree-root">
            <span class="tree-root-icon">01</span>
            <div><strong>SPI Digital Locker</strong><small>System integration outcome</small></div>
          </div>
          <div class="tree-trunk"></div>
          <div class="foundation-branches">
            ${counts
              .map((x, index) => {
                const meta = priority[x.course];
                return `
                  <div class="foundation-node node-${index + 1}">
                    <div class="node-connector"></div>
                    <span class="importance ${meta.rank === "CORE" ? "importance-core" : meta.rank === "HIGH" ? "importance-high" : ""}">${meta.rank}</span>
                    <strong>${x.course}</strong>
                    <small>${meta.detail}</small>
                    <span class="node-count">${x.count} linked decision${x.count === 1 ? "" : "s"}</span>
                  </div>`;
              })
              .join("")}
          </div>
        </div>
      </div>
      </div>`;
  }

  function renderVerification(p) {
    const activeTab = D.verilogTabs.find((t) => t.id === activeVerilogTab) || D.verilogTabs[0];
    return `
      ${pageHead(p, "Steps 10–12 — Logisim-evolution simulation, breadboard prototype and test evidence for the six-IC circuit.")}
      <div class="card">
        <div class="card-title">
          <span>Circuit Notes, Truth Table & Test Procedure</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${D.verilogTabs
              .map((t) => `<button class="btn ${t.id === activeTab.id ? "btn-primary" : "btn-subtle"}" data-vtab="${t.id}" style="padding:5px 10px;font-size:12px">${t.label}</button>`)
              .join("")}
          </div>
        </div>
        <p style="font-size:13px;color:var(--text-muted)">${activeTab.desc}</p>
        <div class="code-box">
          <div class="code-head">
            <span>${activeTab.label}</span>
            <button class="btn btn-outline" id="copyCodeBtn" style="padding:4px 10px;font-size:11px">Copy Text</button>
          </div>
          <pre id="verilogCodePre"></pre>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>Your Logisim-evolution & Breadboard Evidence</span><span class="badge b-green">Click Image to Zoom</span></div>
        <p style="font-size:13.5px;color:var(--text-muted);margin-bottom:12px">These two slots are for your team's actual project evidence. Add personal photos in the editable gallery below.</p>
        <div class="grid-2">
          <div style="border:1px solid var(--border);border-radius:10px;padding:12px;text-align:center">
            <img src="assets/images/logisim-circuit.jpg" alt="Logisim-evolution circuit" class="zoomable" style="width:100%;max-height:220px;object-fit:cover;border-radius:8px;cursor:zoom-in" onerror="this.style.display='none';this.nextElementSibling.style.display='block'"/>
            <div style="display:none;padding:34px 10px;color:var(--text-muted);font-size:12.5px">Add your Logisim screenshot as <code>assets/images/logisim-circuit.jpg</code></div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:8px">Fig 8.1 — Logisim-evolution six-IC circuit</div>
          </div>
          <div style="border:1px solid var(--border);border-radius:10px;padding:12px;text-align:center">
            <div style="padding:34px 10px;color:var(--text-muted);font-size:12.5px">Add your team's breadboard photo as <code>assets/images/breadboard.jpg</code></div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:8px">Fig 8.2 — Breadboard prototype</div>
          </div>
        </div>
        <div class="card">
          <div class="card-title"><span>Your Project Photo Gallery</span><span class="badge b-blue">Add / Delete</span></div>
          <div class="project-photo-toolbar">
            <label class="btn btn-primary" for="projectPhotoInput">+ Add project photos</label>
            <input id="projectPhotoInput" type="file" accept="image/*" multiple hidden />
            <button class="btn btn-outline" id="clearProjectPhotos" type="button" disabled>Delete all</button>
          </div>
          <p class="project-photo-note">Choose your own locker, breadboard, or test-bench photos. They are saved in this browser only (up to 15 MB per photo) and are not included in the repository. Add your actual build evidence above as project files.</p>
          <div id="projectPhotoGallery" class="project-photo-gallery" aria-live="polite"></div>
        </div>
      </div>`;
  }

  function renderValidation(p) {
    return `
      ${pageHead(p, "Step 13 — Validation Sheet (Appendix G): Predicted vs Measured results for every FR (Final Review).")}
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>FR</th><th>Predicted Value (Dated Before Build)</th><th>Measured Value</th><th>Deviation</th><th>Status</th></tr></thead>
            <tbody>
              ${D.frs.map((f) => `<tr><td class="mono"><strong>${f.id}</strong></td><td>${f.target}</td><td style="color:var(--text-muted)">Pending Step 13</td><td>—</td><td><span class="badge b-slate">Pending Final</span></td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function renderFailures(p) {
    return `
      ${pageHead(p, "Steps 11–14 — Debugging & Failure Log (Appendix E): Symptom → Test → Root Cause → Fix → Re-measurement.")}
      <div class="scaffold-box">
        <h3>Failure Cycles Populate During Build & Hardware Debugging (Review 5)</h3>
        <p style="margin:8px 0 16px;font-size:13.5px">At least 3 documented root-cause debugging cycles are required by Final Review. Proactive hardware failure modes are already tracked in Risks & Decisions.</p>
        <button class="btn btn-primary" data-jump="risks">View Proactive Risk Register →</button>
      </div>`;
  }

  function renderNotebook(p) {
    return `
      ${pageHead(p, "Weekly dated entries (Appendix B) — Add new entries in js/data.js every Monday and Friday.")}
      ${D.notebook
        .map(
          (n) => `
        <div class="card">
          <div class="card-title"><span>${n.date} · ${n.author}</span><span class="badge b-blue">${n.course}</span></div>
          <p style="font-size:13.5px;margin-bottom:6px"><strong>Objective:</strong> ${n.objective}</p>
          <p style="font-size:13.5px;margin-bottom:6px"><strong>Decision / Work Done:</strong> ${n.decision}</p>
          <p style="font-size:13.5px;margin-bottom:6px"><strong>Learning:</strong> ${n.learning}</p>
          <p style="font-size:13.5px;color:var(--accent)"><strong>Next Action:</strong> ${n.next}</p>
        </div>`
        )
        .join("")}`;
  }

  function renderReviews(p) {
    return `
      ${pageHead(p, "Verbatim faculty review observations and direct trace to portfolio updates (Appendix K).")}
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Review & Date</th><th>Faculty Observation</th><th>Team Response</th><th>Where Updated</th></tr></thead>
            <tbody>
              ${D.reviews.map((r) => `<tr><td><strong>${r.review}</strong><div class="mono" style="font-size:11px;color:var(--text-muted)">${r.date}</div></td><td>${r.observation}</td><td>${r.response}</td><td><span class="badge b-green">${r.where}</span></td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function renderReflections(p) {
    return `${pageHead(p, "Step 15 — Individual team reflections after each review and lessons for Sem VI–VII.")}
      <div class="scaffold-box"><h3>Reflections Open After Each Review & Complete at Final Review</h3><p style="margin-top:6px;font-size:13.5px">Each member (Pallavi, Achsah, Ansiba, Mohan) adds their own learning takeaway after every review milestone.</p></div>`;
  }

    function renderDemo(p) {
    return `${pageHead(p, "Step 16 — 3–5 minute Final Demonstration video walking through FR1–FR5 and summary poster.")}
      <div class="card">
        <div class="card-title"><span>Demonstration Video</span><span class="badge b-green">Prototype Demo</span></div>
        <video controls preload="metadata" style="width:100%;max-height:480px;border-radius:8px;background:#000">
          <source src="assets/video/demo.mp4" type="video/mp4"/>
          Your browser does not support video playback.
        </video>
      </div>
      <div class="scaffold-box"><h3>Summary Poster (Step 16)</h3><p style="margin-top:6px;font-size:13.5px">Add the poster PDF here before the Final Viva.</p></div>`;
  }

  function renderFiles(p) {
    return `
      ${pageHead(p, "Links to the formal report, Logisim circuit file, breadboard photos, purchase invoice and IC datasheets.")}
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Deliverable</th><th>Format</th><th>Status</th><th>Link</th></tr></thead>
            <tbody>
              ${D.files.map((f) => `<tr><td><strong>${f.name}</strong></td><td class="mono">${f.type}</td><td><span class="badge b-blue">${f.status}</span></td><td><a href="${f.url}" class="btn btn-subtle" style="text-decoration:none;padding:4px 10px;font-size:12px">Open</a></td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div class="card">
        <div class="card-title"><span>IC Datasheets (Texas Instruments)</span><span class="badge b-purple">${D.datasheets.length} ICs</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>IC</th><th>TI Part</th><th>Function</th><th>Datasheet</th></tr></thead>
            <tbody>
              ${D.datasheets.map((d) => `<tr><td class="mono"><strong>${d.ic}</strong></td><td class="mono">${d.part}</td><td>${d.function}</td><td><a href="${d.url}" target="_blank" rel="noopener" class="btn btn-subtle" style="text-decoration:none;padding:4px 10px;font-size:12px">TI PDF</a>${d.local ? ` <a href="${d.local}" target="_blank" rel="noopener" class="btn btn-subtle" style="text-decoration:none;padding:4px 10px;font-size:12px">Local copy</a>` : ""}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function renderRoadmap(p) {
    const milestones = [
      { r: "Review 1 — Theme Approval (5 Marks)", pages: "Home, 1, 2, 11, 12", state: "Done", cls: "b-green" },
      { r: "Review 2 — Concept Selection (10 Marks)", pages: "+ Page 3 (Pugh Matrix & Alternatives)", state: "Active", cls: "b-blue" },
      { r: "Review 3 — FR & Architecture Hard Gate (15 Marks)", pages: "+ Pages 4, 5, 7 (Frozen FRs & Applied Cards)", state: "Next", cls: "b-amber" },
      { r: "Review 4 — Design & Calculations (20 Marks)", pages: "+ Page 6 (Calc Cards, Schematic, BOM)", state: "Upcoming", cls: "b-slate" },
      { r: "Review 5 — Build, Sim & Debugging (20 Marks)", pages: "+ Pages 8, 10 (Breadboard Build + 2+ Failure Cycles)", state: "Upcoming", cls: "b-slate" },
      { r: "Final Review — Validation & Viva (30 Marks)", pages: "All 16 Pages + Verified Cards + Demo Video", state: "Upcoming", cls: "b-slate" }
    ];
    return `${pageHead(p, "EE-VDT Semester V review milestones and required live pages.")}
      <div class="card"><div class="table-wrap"><table><thead><tr><th>Review Gate</th><th>Required Pages</th><th>Status</th></tr></thead><tbody>
        ${milestones.map((m) => `<tr><td><strong>${m.r}</strong></td><td>${m.pages}</td><td><span class="badge ${m.cls}">${m.state}</span></td></tr>`).join("")}
      </tbody></table></div></div>`;
  }

  function renderEvidence(p) {
    const checks = [
      "Chronological dated progress visible week by week from Home page",
      "Every design decision keeps rejected options with clear reasons",
      "Every decision card names a specific foundation concept applied with numbers",
      "Predictions are date-stamped earlier than hardware measurements",
      "At least 3 failure-and-fix debugging cycles logged with re-measurement",
      "Every faculty review observation answered with a direct page reference",
      "Individual reflections written by all 4 team members"
    ];
    return `${pageHead(p, "Mentor 8-point EE-VDT quality verification checklist.")}
      <div class="card"><ul style="list-style:none;display:grid;gap:10px;font-size:14px">
        ${checks.map((c) => `<li><label style="display:flex;gap:10px;align-items:center;cursor:pointer"><input type="checkbox"/> <span>${c}</span></label></li>`).join("")}
      </ul></div>`;
  }

  function renderRisks(p) {
    return `${pageHead(p, "Proactive hardware risk register before breadboard integration.")}
      <div class="grid-2">
        ${D.risks
          .map(
            (r) => `
          <div class="card card-hover">
            <div class="card-title"><span>${r.id} · ${r.title}</span><span class="badge ${r.severity === "High" ? "b-red" : "b-amber"}">${r.severity}</span></div>
            <p style="font-size:13.5px;color:var(--text-muted);margin-bottom:10px"><strong>Mitigation:</strong> ${r.mitigation}</p>
            <span class="badge b-green">${r.status}</span>
          </div>`
          )
          .join("")}
      </div>`;
  }

  function bindPageInteractions(pageId) {
        mainContent.querySelectorAll(".zoomable").forEach((img) => {
      img.addEventListener("click", () => {
        document.getElementById("lightboxImg").src = img.src;
        document.getElementById("lightboxCaption").textContent = img.alt;
        document.getElementById("lightbox").classList.remove("hidden");
      });
    });

    if (pageId === "frs") {
      const freezeDateInput = document.getElementById("frFreezeDate");
      freezeDateInput.addEventListener("change", () => {
        localStorage.setItem("spi-fr-freeze-date", freezeDateInput.value);
        showToast("Approval date saved");
      });
    }

    if (pageId === "concepts") {
      const panel = document.getElementById("conceptDetail");
      mainContent.querySelectorAll("[data-concept]").forEach((card) => {
        card.addEventListener("click", () => {
          mainContent.querySelectorAll("[data-concept]").forEach((c) => (c.style.outline = ""));
          card.style.outline = "2px solid var(--accent)";
          panel.innerHTML = conceptDetailHtml(Number(card.dataset.concept));
          panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      });
    }
    mainContent.querySelectorAll("[data-jump]").forEach((el) => {
      el.addEventListener("click", () => navigate(el.dataset.jump));
    });

    if ((pageId === "home" || pageId === "simLab") && window.SPISimulator) {
      window.SPISimulator.init();
    }

    if (pageId === "simLab" && window.SPISimulator) {
      const codes = Array.from({ length: 2 ** D.meta.storedPasscode.length }, (_, value) =>
        value.toString(2).padStart(D.meta.storedPasscode.length, "0")
      );
      const storedSelect = document.getElementById("simStoredCode");
      const speedInput = document.getElementById("simSpeed");
      const speedReadout = document.getElementById("simSpeedReadout");
      const truthRows = document.getElementById("simLabTruthRows");
      window.SPISimulator.setStepDelay(speedInput.value);

      const updateTruthTable = (storedCode) => {
        truthRows.innerHTML = codes
          .map((code) => {
            const matches = code === storedCode;
            const relation = matches ? "A = B" : code > storedCode ? "A > B" : "A < B";
            return `<tr><td class="mono">${code}</td><td class="mono">${storedCode}</td><td>${relation}</td><td><span class="badge ${matches ? "b-green" : "b-red"}">${matches ? "UNLOCKED" : "LOCKED"}</span></td></tr>`;
          })
          .join("");
      };

      storedSelect.addEventListener("change", () => {
        window.SPISimulator.setStoredCode(storedSelect.value);
        updateTruthTable(storedSelect.value);
      });

      speedInput.addEventListener("input", () => {
        window.SPISimulator.setStepDelay(speedInput.value);
        speedReadout.textContent = `${speedInput.value} ms per step`;
      });

      mainContent.querySelectorAll("[data-sim-test-code]").forEach((btn) => {
        btn.addEventListener("click", () => {
          window.SPISimulator.setEnteredCode(btn.dataset.simTestCode);
          showToast(`Loaded input code ${btn.dataset.simTestCode}`);
        });
      });
    }

    if (pageId === "architecture") {
      const box = document.getElementById("archInspector");
      mainContent.querySelectorAll(".arch-node").forEach((node) => {
        node.addEventListener("click", () => {
          const item = D.archBlocks.find((b) => b.id === node.dataset.arch);
          if (item && box) {
            box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><strong>${item.title} (${item.board})</strong><span class="badge b-blue">${item.fr}</span></div><div class="mono" style="font-size:12px;color:var(--accent);margin-bottom:6px">${item.ports}</div><p style="font-size:13.5px;color:var(--text-muted)">${item.desc}</p>`;
          }
        });
      });
    }

    if (pageId === "integration") {
      mainContent.querySelectorAll("[data-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeDecisionFilter = btn.dataset.filter;
          navigate("integration", false);
        });
      });
    }

    if (pageId === "verification") {
      const activeTab = D.verilogTabs.find((t) => t.id === activeVerilogTab) || D.verilogTabs[0];
      const pre = document.getElementById("verilogCodePre");
      if (pre) pre.textContent = activeTab.code;

      const photoInput = document.getElementById("projectPhotoInput");
      photoInput.addEventListener("change", async () => {
        try {
          const count = await saveProjectPhotos(photoInput.files);
          await renderProjectPhotoGallery();
          if (count) showToast(`${count} photo${count === 1 ? "" : "s"} added`);
        } catch (error) {
          console.error(error);
          showToast(error.message || "Could not add the selected photos.");
        } finally {
          photoInput.value = "";
        }
      });

      document.getElementById("clearProjectPhotos").addEventListener("click", async () => {
        if (!window.confirm("Delete all photos saved in this browser's project gallery?")) return;
        try {
          await deleteAllProjectPhotos();
          await renderProjectPhotoGallery();
          showToast("Photo gallery cleared");
        } catch (error) {
          console.error(error);
          showToast(error.message || "Could not clear the photo gallery.");
        }
      });

      renderProjectPhotoGallery().catch((error) => {
        console.error(error);
        showToast(error.message || "Could not load the saved photo gallery.");
      });

      mainContent.querySelectorAll("[data-vtab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeVerilogTab = btn.dataset.vtab;
          navigate("verification", false);
        });
      });

      const copyBtn = document.getElementById("copyCodeBtn");
      if (copyBtn) {
        copyBtn.addEventListener("click", () => {
          copyText(activeTab.code)
            .then(() => showToast(`Copied ${activeTab.label} to clipboard!`))
            .catch(() => showToast("Could not copy automatically. Select the text and press Ctrl+C."));
        });
      }
    mainContent.querySelectorAll(pageId === "verification" ? ".none" : ".zoomable").forEach((img) => {
        img.addEventListener("click", () => {
          document.getElementById("lightboxImg").src = img.src;
          document.getElementById("lightboxCaption").textContent = img.alt;
          document.getElementById("lightbox").classList.remove("hidden");
        });
      });
    }
  }

  // Copy that also works when the page is opened as a plain file
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy") ? resolve() : reject();
      } catch (e) {
        reject(e);
      }
      document.body.removeChild(ta);
    });
  }

  function openCmd() {
    cmdModal.classList.remove("hidden");
    cmdInput.value = "";
    renderCmdResults("");
    cmdInput.focus();
  }

  function renderCmdResults(q) {
    const term = q.trim().toLowerCase();
    const matches = D.pages.filter((p) => p.title.toLowerCase().includes(term) || p.step.toLowerCase().includes(term));
    cmdResults.innerHTML = matches
      .map((p) => `<button class="cmd-item" data-cmd="${p.id}"><span>${p.num} · ${p.title}</span><span class="badge b-slate">${p.step}</span></button>`)
      .join("");
    cmdResults.querySelectorAll(".cmd-item").forEach((b) => {
      b.addEventListener("click", () => {
        cmdModal.classList.add("hidden");
        navigate(b.dataset.cmd);
      });
    });
  }

  function bindGlobalEvents() {
    document.getElementById("menuToggle").addEventListener("click", () => sidebar.classList.toggle("open"));
    document.getElementById("themeToggle").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("spi-theme", next);
      document.getElementById("themeToggle").textContent = next === "dark" ? "☀️" : "🌙";
    });
    document.getElementById("paletteSelect").addEventListener("change", (e) => {
      const palette = e.target.value;
      document.documentElement.setAttribute("data-palette", palette);
      localStorage.setItem("spi-palette", palette);
      showToast(`${e.target.options[e.target.selectedIndex].text} selected`);
    });

    document.getElementById("searchTrigger").addEventListener("click", openCmd);
    document.getElementById("cmdClose").addEventListener("click", () => cmdModal.classList.add("hidden"));
    cmdInput.addEventListener("input", (e) => renderCmdResults(e.target.value));
    cmdModal.addEventListener("click", (e) => { if (e.target === cmdModal) cmdModal.classList.add("hidden"); });

    document.getElementById("lightboxClose").addEventListener("click", () => document.getElementById("lightbox").classList.add("hidden"));
    document.getElementById("lightbox").addEventListener("click", (e) => { if (e.target.id === "lightbox") e.target.classList.add("hidden"); });

    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCmd();
      } else if (e.key === "Escape") {
        cmdModal.classList.add("hidden");
        document.getElementById("lightbox").classList.add("hidden");
      }
    });

    window.addEventListener("hashchange", () => {
      const target = location.hash.replace("#", "");
      if (target && target !== currentPage && D.pages.some((p) => p.id === target)) {
        navigate(target, false);
      }
    });
  }

  init();
})();