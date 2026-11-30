/* Optional team sync. If the site is served with the Cloudflare Pages Function in /functions
   (api/health answers {ok:true}), changes are queued in IndexedDB and uploaded in the background,
   resuming after signal loss. Otherwise the app runs 100% local and this module does nothing. */
(function () {
  const listeners = new Set();
  let timer = null, running = false, backoff = 2000;
  const Sync = {
    enabled: false, user: null, state: "off", pending: 0, lastError: "",
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit() { listeners.forEach((f) => { try { f(this); } catch (e) {} }); },
    // transport: "http" = Cloudflare Pages Function (api/*); "artifact" = the claude.ai page's own
    // db + assets storage (used when the app runs as a claude.ai artifact, where browser storage is not kept)
    transport: null,
    async init() {
      try {
        if (window.claude && typeof window.claude.use === "function") {
          const db = await window.claude.use("db");
          if (db) {
            this.db = db; this.assets = await window.claude.use("assets").catch(() => null);
            this.enabled = true; this.transport = "artifact";
          }
        }
      } catch (e) { /* not available in this view */ }
      if (!this.enabled) try {
        const r = await fetch("api/health", { cache: "no-store", credentials: "same-origin" });
        const j = r.ok && /json/.test(r.headers.get("content-type") || "") ? await r.json() : null;
        if (j && j.ok) { this.enabled = true; this.user = j.user || null; this.transport = "http"; }
      } catch (e) { /* offline or no backend */ }
      if (!this.enabled) { this.state = "off"; this.emit(); return; }
      this.state = "idle";
      // first time this transport is on: queue everything already on this phone so it gets saved too
      try {
        const flag = "seeded-" + this.transport;
        const done = await Store._tx(["kv"], "readonly", (t) => new Promise((r) => { const q = t.objectStore("kv").get(flag); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }));
        if (!done) {
          for (const pr of await Store._all("projects")) await Store._put("outbox", { key: "project:" + pr.id, kind: "project", id: pr.id, t: Date.now() });
          for (const sh of await Store._all("sheets")) await Store._put("outbox", { key: "sheet:" + sh.id, kind: "sheet", id: sh.id, t: Date.now() + 1 });
          for (const w of await Store._all("walks")) await Store._put("outbox", { key: "walk:" + w.id, kind: "walk", id: w.id, t: Date.now() + 2 });
          await Store._tx(["kv"], "readwrite", (t) => { t.objectStore("kv").put(true, flag); });
        }
      } catch (e) { /* storage unavailable: nothing local to seed */ }
      await this.count();
      window.addEventListener("online", () => this.flush());
      setInterval(() => this.flush(), 60000);
      this.pull().catch(() => {}).finally(() => this.flush());
      setInterval(() => { if (navigator.onLine && document.visibilityState === "visible") this.pull().catch(() => {}); }, 5 * 60000);
    },
    async count() { try { this.pending = (await Store._all("outbox")).length; } catch (e) { this.pending = 0; } this.emit(); },
    async enqueue(kind, id) {
      if (!this.enabled) return;
      try { await Store._put("outbox", { key: kind + ":" + id, kind, id, t: Date.now() }); } catch (e) { return; }
      await this.count();
      clearTimeout(timer); timer = setTimeout(() => this.flush(), 800);
    },
    async put(path, body, type) {
      if (this.transport === "artifact") {
        const m = /^meta\/(project|sheet|walk)\/(.+)$/.exec(path);
        if (!m) throw new Error("bad path " + path);
        const rec = JSON.parse(body);
        let tries = 0;
        for (;;) {
          try { await this.db.doc(`${m[1]}s/${m[2]}`).set(rec); return; }
          catch (e) {
            if (e && e.code === "unavailable" && tries++ < 1) { await new Promise((r) => setTimeout(r, 800 + Math.random() * 800)); continue; }
            if (e && e.code === "invalid_argument") throw new Error("You don't have permission to save to this shared app (ask the owner for Contributor or Editor access).");
            throw new Error((e && e.message) || "Save failed");
          }
        }
      }
      const r = await fetch("api/" + path, { method: "PUT", body, headers: { "content-type": type }, credentials: "same-origin" });
      if (!r.ok) throw new Error(`Upload failed (${r.status})`);
      return r;
    },
    async uploadBlob(key, blob) {
      if (this.transport === "artifact") {
        if (!this.assets) throw new Error("Photo upload isn't allowed for your access level — ask the owner for Contributor or Editor access.");
        let tries = 0;
        for (;;) {
          try { const r = await this.assets.upload(blob, { type: "image/jpeg" }); return "asset:" + r.id; }
          catch (e) {
            if (e && e.code === "store_unavailable" && tries++ < 1) { await new Promise((r) => setTimeout(r, 1000)); continue; }
            throw new Error((e && e.message) || "Photo upload failed");
          }
        }
      }
      await this.put("file/" + key, blob, blob.type || "image/jpeg"); return key;
    },
    async flush() {
      if (!this.enabled || running) return;
      if (!navigator.onLine) { this.state = "offline"; this.emit(); return; }
      running = true; this.state = "syncing"; this.emit();
      try {
        const items = (await Store._all("outbox")).sort((a, b) => a.t - b.t);
        for (const it of items) {
          await this.push(it);
          await Store._del("outbox", it.key);
          await this.count();
        }
        this.state = "idle"; this.lastError = ""; backoff = 2000;
      } catch (e) {
        this.state = navigator.onLine ? "error" : "offline"; this.lastError = e.message || String(e);
        setTimeout(() => this.flush(), backoff); backoff = Math.min(backoff * 2, 120000);
      } finally { running = false; this.emit(); }
    },
    async push(it) {
      if (it.kind === "project") {
        const p = await Store._get("projects", it.id); if (!p) return;
        await this.put("meta/project/" + p.id, JSON.stringify(p), "application/json");
      } else if (it.kind === "sheet") {
        const s = await Store._get("sheets", it.id); if (!s) return;
        if (!s.deleted) {
          const remote = { ...(s.remote || {}) };
          const v = s.blobVersion || 1;
          if (s.planBlob && !remote.plan) remote.plan = await this.uploadBlob(`sheets/${s.id}/plan-${v}.jpg`, s.planBlob);
          if (s.planMdBlob && !remote.planMd) remote.planMd = await this.uploadBlob(`sheets/${s.id}/plan-md-${v}.jpg`, s.planMdBlob);
          if (s.thumbBlob && !remote.thumb) remote.thumb = await this.uploadBlob(`sheets/${s.id}/thumb-${v}.jpg`, s.thumbBlob);
          if (JSON.stringify(remote) !== JSON.stringify(s.remote || {})) { s.remote = remote; await Store._put("sheets", s); }
        }
        const meta = { ...s }; delete meta.planBlob; delete meta.planMdBlob; delete meta.thumbBlob;
        await this.put("meta/sheet/" + s.id, JSON.stringify(meta), "application/json");
      } else if (it.kind === "walk") {
        const w = await Store._get("walks", it.id); if (!w) return;
        const shots = w.deleted ? [] : await Store.rawShots(w.id);
        const metaShots = [];
        for (const s of shots) {
          const remote = { ...(s.remote || {}) };
          if (s.blob && !remote.full) remote.full = await this.uploadBlob(`walks/${w.id}/${s.id}.jpg`, s.blob);
          if (s.previewBlob && !remote.prev) remote.prev = await this.uploadBlob(`walks/${w.id}/${s.id}-prev.jpg`, s.previewBlob);
          if (s.originalBlob && !remote.orig && !remote.origSkipped) {
            // full-size original: claude.ai storage takes JPEG/PNG up to 20 MB per file
            const okType = /^image\/(jpeg|png)$/.test(s.originalBlob.type || "image/jpeg");
            if (this.transport === "artifact" && (s.originalBlob.size > 20 * 1024 * 1024 || !okType)) remote.origSkipped = true;
            else remote.orig = await this.uploadBlob(`walks/${w.id}/${s.id}-orig.${/png/.test(s.originalBlob.type) ? "png" : "jpg"}`, s.originalBlob);
          }
          if (JSON.stringify(remote) !== JSON.stringify(s.remote || {})) { s.remote = remote; await Store._put("shots", s); }
          metaShots.push({ id: s.id, pointId: s.pointId, kind: s.kind || "360", w: s.w, h: s.h, takenAt: s.takenAt, name: s.name, align: s.align, originalName: s.originalName || null, originalSize: s.originalSize || null, originalType: s.originalType || null, remote, updatedAt: s.updatedAt });
        }
        await this.put("meta/walk/" + w.id, JSON.stringify({ ...w, shots: metaShots }), "application/json");
      }
    },
    async fetchAll() {
      if (this.transport === "artifact") {
        const out = {};
        for (const k of ["projects", "sheets", "walks"]) {
          const snap = await this.db.collection(k).limit(1000).get();
          out[k] = snap.docs.filter((d) => d.exists).map((d) => JSON.parse(JSON.stringify(d.data())));
        }
        return out;
      }
      const r = await fetch("api/list", { cache: "no-store", credentials: "same-origin" });
      if (!r.ok) throw new Error("list failed");
      return r.json();
    },
    async pull() {
      const d = await this.fetchAll();
      const newer0 = (local, remote) => !local || (remote.updatedAt || 0) > (local.updatedAt || 0);
      let changed = 0;
      const newer = (l, r) => { const n = newer0(l, r); if (n) changed++; return n; };
      for (const p of d.projects || []) { const l = await Store._get("projects", p.id); if (newer(l, p)) await Store._put("projects", p); }
      for (const s of d.sheets || []) {
        const l = await Store._get("sheets", s.id);
        if (newer(l, s)) {
          const keep = l && !s.deleted && JSON.stringify(l.remote || {}) === JSON.stringify(s.remote || {}) ? { planBlob: l.planBlob, planMdBlob: l.planMdBlob, thumbBlob: l.thumbBlob } : {};
          await Store._put("sheets", { ...s, ...keep });
        }
      }
      for (const w of d.walks || []) {
        const l = await Store._get("walks", w.id);
        if (l && l.status === "active") continue; // never clobber a walk in progress on this phone
        if (!newer(l, w)) continue;
        const shots = w.shots || []; const rec = { ...w }; delete rec.shots;
        await Store._put("walks", rec);
        const local = new Map((await Store._all("shots", "walk", w.id)).map((s) => [s.id, s]));
        for (const s of shots) {
          const ls = local.get(s.id);
          await Store._put("shots", { ...s, walkId: w.id, blob: ls && ls.blob, previewBlob: ls && ls.previewBlob, originalBlob: ls && ls.originalBlob });
          local.delete(s.id);
        }
        for (const gone of local.values()) await Store._del("shots", gone.id);
      }
      this.emit();
      if (changed && this.onPulled) this.onPulled(changed);
      return changed;
    }
  };
  window.Sync = Sync;
})();
