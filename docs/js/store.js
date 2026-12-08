/* Data layer. Sample projects (read-only JSON) + the user's own projects in IndexedDB.
   Shapes returned to the UI are the same for both:
     project {id,name,short,address,job,gc,sample}
     sheet   {id,projectId,number,name,prefix,w,h,points:[{id,label,x,y}],heading:{mode,offset},srcs:[md,full],thumbUrl,pxPerMeter,sample}
     walk    {id,sheetId,date,startedAt,endedAt,status:'active'|'done',taps:[{pointId,t}],log:[],cursor,heading,sample}
     shot    {id,walkId,pointId,url,previewUrl,takenAt,name,align,sample}                                   */
(function () {
  const INST = (window.APP_CONFIG || {}).instance || "";
  const DBN = "pcm-sitewalk-v2" + (INST ? "-" + INST : ""), VER = 2; // the test copy keeps its own data
  let dbp = null, SAMPLE = null;
  const urlCache = new Map();
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const now = () => Date.now();

  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DBN, VER);
      r.onupgradeneeded = () => {
        const d = r.result, has = (n) => d.objectStoreNames.contains(n);
        if (!has("projects")) d.createObjectStore("projects", { keyPath: "id" });
        if (!has("sheets")) d.createObjectStore("sheets", { keyPath: "id" }).createIndex("project", "projectId");
        if (!has("walks")) d.createObjectStore("walks", { keyPath: "id" }).createIndex("sheet", "sheetId");
        if (!has("shots")) d.createObjectStore("shots", { keyPath: "id" }).createIndex("walk", "walkId");
        if (!has("outbox")) d.createObjectStore("outbox", { keyPath: "key" });
        if (!has("kv")) d.createObjectStore("kv");
        if (!has("sheetfiles")) d.createObjectStore("sheetfiles", { keyPath: "id" }); // v2: a drawing's pictures, kept apart from its capture points
      };
      r.onsuccess = () => { const d = r.result; d.onversionchange = () => d.close(); res(d); }; // a newer version of the app is opening: let it upgrade
      r.onerror = () => rej(r.error || new Error("This browser blocked on-device storage (private mode?)."));
      r.onblocked = () => rej(new Error("Close other tabs of this app and reload."));
    });
    return dbp;
  }
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function tx(stores, mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(stores, mode);
      let out;
      Promise.resolve(fn(t)).then((v) => (out = v), rej);
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error("Storage is full — free up space on the phone or delete old walks."));
    });
  }
  const get = (store, key) => tx([store], "readonly", (t) => req(t.objectStore(store).get(key)));
  const all = (store, index, key) => tx([store], "readonly", (t) => { const s = t.objectStore(store); return req(index ? s.index(index).getAll(key) : s.getAll()); });
  // iPhone Safari quirk: re-saving a record whose pictures (Blobs) were read back from this same storage can fail with
  // "Error preparing Blob/File data to be stored in object store" (often after the app was in the background). Then copy
  // the pictures into fresh in-memory Blobs and save again — same bytes, and Safari accepts those.
  async function freshBlobs(v) {
    const out = { ...v };
    for (const [k, x] of Object.entries(v)) if (x instanceof Blob) {
      try { out[k] = new Blob([await x.arrayBuffer()], { type: x.type }); }
      catch (e) { throw new Error("This phone's copy of a picture can't be read anymore. Close the app fully and reopen it, then try again."); }
    }
    return out;
  }
  const hasBlob = (v) => v && typeof v === "object" && Object.values(v).some((x) => x instanceof Blob);
  const put1 = (store, v) => tx([store], "readwrite", (t) => req(t.objectStore(store).put(v)));
  const put = async (store, v) => {
    try { return await put1(store, v); }
    catch (e) { if (!hasBlob(v) || /quota|full/i.test(String(e && (e.name + " " + e.message)))) throw e; return put1(store, await freshBlobs(v)); }
  };
  const del = (store, key) => tx([store], "readwrite", (t) => req(t.objectStore(store).delete(key)));

  // ---- drawings: the pictures live in "sheetfiles", everything else (capture points, scale…) in "sheets" ----
  // Editing capture points then never re-saves the pictures. iPhone Safari can refuse to re-save pictures it read back
  // from storage ("Error preparing Blob/File data…"), which made capture point edits fail to save. Older drawings that
  // still carry their pictures in "sheets" move them over the first time they're saved (and keep working if that fails).
  const FILES = ["planBlob", "planMdBlob", "thumbBlob"], stored = new WeakSet(); // pictures known to be in sheetfiles already
  async function withFiles(r) {
    if (!r || r.deleted || FILES.some((k) => r[k])) return r;
    const f = await get("sheetfiles", r.id); if (!f) return r;
    const out = { ...r }; for (const k of FILES) if (f[k]) { out[k] = f[k]; stored.add(f[k]); }
    return out;
  }
  const getSheet = async (id) => withFiles(await get("sheets", id));
  const allSheets = async (index, key) => Promise.all((await all("sheets", index, key)).map(withFiles));
  async function putSheet(rec) {
    const blobs = FILES.filter((k) => rec[k] instanceof Blob);
    const meta = { ...rec }; for (const k of FILES) delete meta[k];
    if (!blobs.length || blobs.every((k) => stored.has(rec[k]))) return put("sheets", meta); // pictures unchanged: capture points etc. only
    try {
      const prev = (await get("sheetfiles", rec.id)) || {};
      const f = { ...prev, id: rec.id }; for (const k of blobs) f[k] = rec[k];
      await put("sheetfiles", f); // new pictures (a drawing added) or moving an older drawing's pictures over
      for (const k of blobs) stored.add(rec[k]);
    } catch (e) { return put("sheets", rec); } // couldn't move them: keep the old all-in-one record
    return put("sheets", meta);
  }

  function blobUrl(key, blob) {
    if (!blob) return null;
    const k = key + ":" + blob.size;
    if (!urlCache.has(k)) urlCache.set(k, URL.createObjectURL(blob));
    return urlCache.get(k);
  }

  // ---------- normalizers ----------
  function nSheet(s) {
    if (s.sample) return s;
    const md = blobUrl("md-" + s.id, s.planMdBlob);
    const full = blobUrl("plan-" + s.id, s.planBlob);
    return { id: s.id, projectId: s.projectId, number: s.number, name: s.name, prefix: s.prefix || "P", w: s.w, h: s.h,
      points: s.points || [], heading: s.heading || { mode: "travel", offset: 0 }, srcs: [md || full, full || md], mdWidth: s.mdW || 2400,
      thumbUrl: blobUrl("thumb-" + s.id, s.thumbBlob), scale: s.scale || null, pxPerIn: s.pxPerIn || null, pxPerMeter: s.scale ? s.scale.pxPerM : null, sample: false, updatedAt: s.updatedAt };
  }
  function nShot(s) {
    if (s.sample) return s;
    return { id: s.id, walkId: s.walkId, pointId: s.pointId, takenAt: s.takenAt, name: s.name, align: s.align == null ? null : s.align, kind: s.kind || "360", w: s.w, h: s.h,
      x: s.x, y: s.y, seq: s.seq, src: s.src, // video walks: trail frames have a plan position instead of a dot
      hidden: !!s.hidden, moved: !!s.moved, // a between-capture-points photo the person hid, or moved to where it really was
      hasOriginal: !!s.originalBlob, originalName: s.originalName, originalSize: s.originalSize,
      originalUrl: blobUrl("orig-" + s.id, s.originalBlob),
      url: blobUrl("shot-" + s.id, s.blob), previewUrl: blobUrl("prev-" + s.id, s.previewBlob), sample: false };
  }
  const live = (x) => x && !x.deleted;

  const Store = {
    uid,
    /** Full-size originals are OFF unless turned on in About (viewing copies only by default). */
    /** Brighten dark 360s: "on" / "off" once chosen; null = automatic (only photos that look dark). */
    bright() { try { const v = localStorage.getItem("sw-bright"); return v === "on" || v === "off" ? v : null; } catch (e) { return null; } },
    setBright(v) { try { localStorage.setItem("sw-bright", v); } catch (e) {} },
    keepOriginals() { try { return localStorage.getItem("sw-keep-originals") === "1"; } catch (e) { return false; } },
    /** Finished walks upload to the job's OneDrive folder by themselves (on unless turned off in About). */
    stride() { try { const v = +localStorage.getItem("sw-stride"); return v > 0.4 && v < 1 ? v : 0.72; } catch (e) { return 0.72; } }, // meters per step; learns from path walks
    setStride(m) { try { localStorage.setItem("sw-stride", String(Math.round(m * 1000) / 1000)); } catch (e) {} },
    autoUpload() { try { return localStorage.getItem("sw-auto-upload") !== "0"; } catch (e) { return true; } },
    setAutoUpload(on) { try { localStorage.setItem("sw-auto-upload", on ? "1" : "0"); } catch (e) {} },
    setKeepOriginals(on) { try { localStorage.setItem("sw-keep-originals", on ? "1" : "0"); } catch (e) {} },
    async init() {
      const r = await fetch("data/projects.json");
      const d = await r.json();
      const ms = (t) => (typeof t === "number" ? t : new Date(t).getTime());
      SAMPLE = {
        projects: d.projects.map((p) => ({ ...p, sample: true })),
        sheets: d.sheets.map((s) => ({ ...s, srcs: [s.planMd, s.plan], mdWidth: 2400, thumbUrl: s.thumb, sample: true })),
        walks: d.walks.map((w) => ({ id: w.id, sheetId: w.sheetId, date: w.date, status: "done", heading: w.heading, sample: true,
          taps: w.taps.map((t) => ({ pointId: t.pointId, t: ms(t.t) })), startedAt: ms(w.taps[0].t), endedAt: ms(w.taps[w.taps.length - 1].t) })),
        shots: new Map(d.walks.map((w) => [w.id, w.shots.map((s) => ({ id: s.id, walkId: w.id, pointId: s.pointId, url: s.pano, previewUrl: s.preview,
          takenAt: ms(s.takenAt), align: null, kind: "360", sample: true }))]))
      };
      try { await db(); this.ok = true; } catch (e) { this.ok = false; this.error = e.message; }
    },
    samplePanos(projectId) {
      const sheets = new Set(SAMPLE.sheets.filter((s) => !projectId || s.projectId === projectId).map((s) => s.id));
      return SAMPLE.walks.filter((w) => sheets.has(w.sheetId)).flatMap((w) => SAMPLE.shots.get(w.id).map((s) => s.url));
    },

    // ---------- reads ----------
    async projects() {
      const mine = this.ok ? (await all("projects")).filter(live).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)) : [];
      return [...mine.map((p) => ({ ...p, sample: false })), ...SAMPLE.projects];
    },
    async project(id) {
      const s = SAMPLE.projects.find((p) => p.id === id);
      if (s) return s;
      const p = this.ok ? await get("projects", id) : null;
      return live(p) ? { ...p, sample: false } : null;
    },
    async sheets(projectId) {
      const s = SAMPLE.sheets.filter((x) => x.projectId === projectId);
      if (s.length) return s;
      return (await allSheets("project", projectId)).filter(live).sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true })).map(nSheet);
    },
    async sheet(id) {
      const s = SAMPLE.sheets.find((x) => x.id === id);
      if (s) return s;
      const r = this.ok ? await getSheet(id) : null;
      return live(r) ? nSheet(r) : null;
    },
    async rawSheet(id) { return getSheet(id); },
    async walks(sheetId) {
      const sw = SAMPLE.walks.filter((w) => w.sheetId === sheetId);
      const mine = this.ok ? (await all("walks", "sheet", sheetId)).filter(live).map((w) => ({ ...w, sample: false })) : [];
      return [...sw, ...mine].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    },
    async walk(id) {
      const s = SAMPLE.walks.find((w) => w.id === id);
      if (s) return s;
      const w = this.ok ? await get("walks", id) : null;
      return live(w) ? { ...w, sample: false } : null;
    },
    async activeWalks() { return this.ok ? (await all("walks")).filter((w) => live(w) && w.status === "active") : []; },
    async shots(walkId) {
      if (SAMPLE.shots.has(walkId)) return SAMPLE.shots.get(walkId);
      return (await all("shots", "walk", walkId)).filter(live).map(nShot);
    },
    async rawShots(walkId) { return (await all("shots", "walk", walkId)).filter(live); },

    // ---------- writes ----------
    async saveProject(p) { const rec = { ...p, sample: undefined, updatedAt: now() }; await put("projects", rec); return rec; },
    async saveSheet(rec) { rec = { ...rec, updatedAt: now() }; delete rec.sample; await putSheet(rec); return rec; },
    async updateSheet(id, patch) { const r = await getSheet(id); if (!r) throw new Error("Sheet not found"); return this.saveSheet({ ...r, ...patch }); },
    async saveWalk(w, quiet) {
      const rec = { ...w, updatedAt: now() }; delete rec.sample;
      await put("walks", rec);
     
      return rec;
    },
    async saveShot(s) { const rec = { ...s, updatedAt: now() }; await put("shots", rec); return rec; },
    async replaceShots(walkId, newShots) {
      // one photo per point: new photos replace existing ones at the same point
      const existing = await this.rawShots(walkId);
      const pts = new Set(newShots.map((s) => s.pointId));
      const write = (list) => tx(["shots"], "readwrite", (t) => {
        const st = t.objectStore("shots");
        for (const e of existing) if (pts.has(e.pointId) && e.kind !== "photo") st.delete(e.id); // phone photos are kept
        for (const s of list) st.put({ ...s, walkId, updatedAt: now() });
      });
      let droppedOriginals = false;
      try { await write(newShots); }
      catch (e) {
        if (!newShots.some((s) => s.originalBlob)) throw e;
        // phone storage full: keep the viewing copies, drop the full-size originals
        await write(newShots.map((s) => ({ ...s, originalBlob: undefined, originalDropped: !!s.originalBlob })));
        droppedOriginals = true;
      }
      await this.touchWalk(walkId);
      return { droppedOriginals };
    },
    async deleteShot(id) {
      const r = await get("shots", id); if (!r) return;
      await del("shots", id);
      await this.touchWalk(r.walkId);
    },
    /** Photo content of a walk changed → it needs backing up again. */
    async touchWalk(walkId) { const w = await get("walks", walkId); if (w) await this.saveWalk({ ...w, changedAt: now() }); },
    async markExported(walkId, withOriginals) { const w = await get("walks", walkId); if (w) await this.saveWalk({ ...w, exportedAt: now(), exportedOriginals: !!withOriginals }); },
    /** null = sample/nothing to back up; true/false otherwise */
    backedUp(w, shotCount) {
      if (!w || w.sample || w.status !== "done" || !shotCount) return null;
      return !!(w.exportedAt && w.exportedAt >= (w.changedAt || w.endedAt || 0));
    },
    /** Remove full-size originals from this phone (they live in the saved walk file). kind: only that kind ("360"), or all. Returns count. */
    async dropOriginals(walkId, kind) {
      const list = (await this.rawShots(walkId)).filter((s) => s.originalBlob && (!kind || (s.kind || "360") === kind));
      const go = (l) => tx(["shots"], "readwrite", (t) => { for (const s of l) t.objectStore("shots").put({ ...s, originalBlob: undefined, originalRemoved: true }); });
      try { await go(list); } catch (e) { await go(await Promise.all(list.map((x) => freshBlobs({ ...x, originalBlob: undefined })))); } // iPhone quirk, see put()
      return list.length;
    },
    async putShotsRaw(walkId, list) {
      const go = (l) => tx(["shots"], "readwrite", (t) => { for (const s of l) t.objectStore("shots").put({ ...s, walkId, updatedAt: now() }); });
      try { await go(list); } catch (e) { if (/quota|full/i.test(String(e && (e.name + " " + e.message)))) throw e; await go(await Promise.all(list.map((x) => (hasBlob(x) ? freshBlobs(x) : x)))); } // same iPhone quirk as put()
    },
    async patchShot(id, patch) { const r = await get("shots", id); if (r) { await this.saveShot({ ...r, ...patch }); await this.touchWalk(r.walkId); } },
    async deleteWalk(id) {
      const w = await get("walks", id); if (!w) return;
      const shots = await this.rawShots(id);
      await tx(["shots"], "readwrite", (t) => shots.forEach((s) => t.objectStore("shots").delete(s.id)));
      await put("walks", { id, sheetId: w.sheetId, deleted: true, updatedAt: now() });
     
    },
    /** edited: the person deleted this sheet (shared to the team setup); false when a whole project is removed from the phone */
    async deleteSheet(id, edited) {
      const ws = await all("walks", "sheet", id);
      for (const w of ws) await this.deleteWalk(w.id);
      const r = await get("sheets", id);
      await put("sheets", { id, projectId: r && r.projectId, deleted: true, updatedAt: now(), ...(edited ? { editedAt: now() } : {}) });
      await del("sheetfiles", id).catch(() => {});
     
    },
    async deleteProject(id) {
      for (const s of await all("sheets", "project", id)) await this.deleteSheet(s.id);
      await put("projects", { id, deleted: true, updatedAt: now() });
     
    },
    async clearAll() {
      await tx(["projects", "sheets", "sheetfiles", "walks", "shots", "outbox", "kv"], "readwrite", (t) => { for (const n of ["projects", "sheets", "sheetfiles", "walks", "shots", "outbox", "kv"]) t.objectStore(n).clear(); });
    },
    // raw access for sync
    _get: get, _all: all, _put: put, _del: del, _tx: tx, _putSheet: putSheet, _allSheets: allSheets
  };
  window.Store = Store;
})();
