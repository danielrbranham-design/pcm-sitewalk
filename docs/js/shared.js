/* Shared job setup — the job folder in OneDrive is the master copy of a project.
   <Job folder>/SiteWalk 360/
       _setup/project.json          project info + every sheet's number, name, prefix and capture points
       _setup/<sheetId>-plan.jpg    the drawings (full, medium, thumbnail)
       <job>_<sheet>_<date>_walk.zip  the walks (uploaded by whoever walked)
   Whoever picks the same job folder joins the same setup: same drawings, same dots, same IDs.
   Access control is OneDrive's own: if you can open the job folder, you can join the job.
   Edits merge per sheet (newest edit of a sheet wins); writes use eTags so nobody overwrites blind. */
(function () {
  const FORMAT = "pcm-sitewalk-project";
  const timers = new Map(), lastPull = new Map();
  const listeners = new Set();
  const now = () => Date.now();
  const san = (s) => String(s || "").replace(/[^A-Za-z0-9_.-]/g, "_");

  async function rawProject(id) { return Store._get("projects", id); }
  async function putProject(rec) { await Store._put("projects", rec); } // no "edited" bump: sync bookkeeping only
  async function rawSheets(pid) { return Store._all("sheets", "project", pid); }
  async function who() { const u = await MS.user().catch(() => null); return u ? (u.name || u.username || "") : ""; }

  const Shared = {
    /** Is this project's setup shared through its job folder (and can this copy of the app reach Microsoft)? */
    on(p) { return !!(p && !p.sample && p.oneDrive && p.oneDrive.driveId && MS.available() && MS.configured()); },
    onChange(fn) { listeners.add(fn); },
    emit(pid, what) { for (const f of listeners) try { f(pid, what); } catch (e) {} },

    /** The setup file in a "SiteWalk 360" folder → {data, etag, item, setupId} or null if nobody has set the job up yet. */
    async readSetup(dest) {
      const dir = await MS.item(dest.driveId, dest.id, "_setup");
      if (!dir) return null;
      const it = await MS.item(dest.driveId, dir.id, "project.json");
      if (!it) return { data: null, setupId: dir.id };
      const data = JSON.parse(await (await MS.download(it, dest.driveId)).text());
      if (!data || data.format !== FORMAT) return { data: null, setupId: dir.id };
      return { data, etag: it.eTag, item: it, setupId: dir.id };
    },

    /** Bring remote sheets/points into this phone (newest edit per sheet wins). Returns {changed, kept} */
    async applyRemote(pid, data, dest) {
      let changed = false; const kept = [];
      const p = await rawProject(pid);
      const rp = data.project || {};
      if ((rp.editedAt || 0) > (p.editedAt || 0)) {
        await putProject({ ...p, name: rp.name, short: rp.short || rp.name, address: rp.address || "", job: rp.job || "", gc: rp.gc || "", editedAt: rp.editedAt, updatedAt: now() });
        changed = true;
      }
      const local = new Map((await rawSheets(pid)).map((s) => [s.id, s]));
      for (const r of data.sheets || []) {
        const l = local.get(r.id);
        if (l && (l.editedAt || 0) >= (r.editedAt || 0)) continue;
        if (r.deleted) {
          if (!l || l.deleted) continue;
          const walks = (await Store._all("walks", "sheet", r.id)).filter((w) => !w.deleted);
          if (walks.some((w) => !Store.backedUp(w, 1))) { kept.push(l.number); continue; } // never throw away unsaved walks
          for (const w of walks) await Store.deleteWalk(w.id);
          await Store._put("sheets", { id: r.id, projectId: pid, deleted: true, editedAt: r.editedAt, updatedAt: now() });
          changed = true; continue;
        }
        const rec = { ...(l && !l.deleted ? l : { id: r.id, projectId: pid, created: now() }),
          number: r.number, name: r.name, prefix: r.prefix, w: r.w, h: r.h, mdW: r.mdW, points: r.points || [], heading: r.heading || { mode: "travel", offset: 0 }, scale: r.scale || undefined, pxPerIn: r.pxPerIn || undefined,
          editedAt: r.editedAt, remoteFiles: r.files, updatedAt: now(), deleted: undefined };
        if (!rec.planBlob || !l || l.deleted || (l.remoteFiles && r.files && l.remoteFiles.v !== r.files.v)) {
          const get = (name) => MS.item(dest.driveId, data._setupId, name).then((it) => { if (!it) throw new Error("A drawing is missing from the job's setup folder"); return MS.download(it, dest.driveId); });
          rec.planBlob = await get(r.files.plan); rec.planMdBlob = await get(r.files.planMd); rec.thumbBlob = await get(r.files.thumb);
        }
        await Store._put("sheets", rec); changed = true;
      }
      return { changed, kept };
    },

    /** Write this phone's setup to the job folder (merging anyone else's newer edits first). */
    async publish(pid) {
      let p = await rawProject(pid);
      if (!this.on(p)) return false;
      const dest = p.oneDrive;
      const setupDir = await MS.ensureChild(dest.driveId, dest.id, "_setup");
      for (let tries = 0; tries < 4; tries++) {
        const remote = await this.readSetup(dest);
        if (remote && remote.data) {
          if (remote.data.project && remote.data.project.id !== pid) { const e = new Error("This job folder already belongs to a different setup of the job"); e.code = "other_setup"; throw e; }
          const r = await this.applyRemote(pid, { ...remote.data, _setupId: setupDir.id }, dest);
          if (r.changed) this.emit(pid, "pulled");
        }
        p = await rawProject(pid);
        const sheets = await rawSheets(pid);
        // drawings go up once (they don't change after upload)
        for (const s of sheets) {
          if (s.deleted || (s.remoteFiles && s.remoteFiles.up)) continue;
          const v = now().toString(36);
          const files = { plan: `${s.id}-plan.jpg`, planMd: `${s.id}-md.jpg`, thumb: `${s.id}-thumb.jpg`, v, up: true };
          await MS.putFile(dest.driveId, setupDir.id, files.plan, s.planBlob);
          await MS.putFile(dest.driveId, setupDir.id, files.planMd, s.planMdBlob || s.planBlob);
          await MS.putFile(dest.driveId, setupDir.id, files.thumb, s.thumbBlob);
          s.remoteFiles = files;
          await Store._put("sheets", { ...s, remoteFiles: files });
        }
        const by = await who();
        const prev = (remote && remote.data) || {};
        const doc = {
          format: FORMAT, version: 1, app: (window.APP_CONFIG || {}).productName,
          createdBy: prev.createdBy || by, createdAt: prev.createdAt || now(), updatedBy: by, updatedAt: now(),
          project: { id: p.id, name: p.name, short: p.short || p.name, address: p.address || "", job: p.job || "", gc: p.gc || "", editedAt: p.editedAt || p.created || 0 },
          sheets: sheets.map((s) => s.deleted ? { id: s.id, deleted: true, editedAt: s.editedAt || s.updatedAt || now() }
            : { id: s.id, number: s.number, name: s.name, prefix: s.prefix, w: s.w, h: s.h, mdW: s.mdW, points: s.points || [], heading: s.heading, scale: s.scale || undefined, pxPerIn: s.pxPerIn || undefined, editedAt: s.editedAt || s.created || 0, files: s.remoteFiles })
        };
        try {
          const it = await MS.putFile(dest.driveId, setupDir.id, "project.json", new Blob([JSON.stringify(doc, null, 1)], { type: "application/json" }), remote && remote.etag ? remote.etag : "new");
          p = await rawProject(pid);
          await putProject({ ...p, shared: { etag: it.eTag, setupId: setupDir.id, createdBy: doc.createdBy, createdAt: doc.createdAt, updatedBy: by, updatedAt: doc.updatedAt, pulledAt: now(), dirty: false } });
          this.emit(pid, "published");
          return true;
        } catch (e) { if (e.status !== 412) throw e; } // someone saved in between: merge their change and try again
      }
      throw new Error("The job setup kept changing — try again in a minute.");
    },

    /** Edits on this phone → share them shortly after (and retry later if offline). */
    schedule(pid, delay) {
      clearTimeout(timers.get(pid));
      timers.set(pid, setTimeout(async () => {
        timers.delete(pid);
        const p = await rawProject(pid); if (!this.on(p)) return;
        await putProject({ ...p, shared: { ...(p.shared || {}), dirty: true } });
        try { await this.publish(pid); }
        catch (e) { if (!/Signing in/.test(e.message || "")) { this.lastError = e.message || String(e); this.emit(pid, "error"); } }
      }, delay == null ? 1500 : delay));
    },
    async flushNow(pid) { if (timers.has(pid)) { clearTimeout(timers.get(pid)); timers.delete(pid); const p = await rawProject(pid); if (this.on(p)) { await putProject({ ...p, shared: { ...(p.shared || {}), dirty: true } }); return this.publish(pid); } } },

    /** Check the job folder for teammates' changes (at most every 8 s unless forced). Returns true if anything changed here. */
    async pull(pid, force) {
      const p = await rawProject(pid);
      if (!this.on(p) || !p.shared) return false;
      if (!force && now() - (lastPull.get(pid) || 0) < 8000) return false;
      lastPull.set(pid, now());
      if (!(await MS.user().catch(() => null))) return false;
      if (p.shared.dirty) { await this.publish(pid); return true; }
      const remote = await this.readSetup(p.oneDrive);
      if (!remote || !remote.data || remote.etag === p.shared.etag) return false;
      if (remote.data.project && remote.data.project.id !== pid) return false;
      const r = await this.applyRemote(pid, { ...remote.data, _setupId: remote.setupId }, p.oneDrive);
      const q = await rawProject(pid);
      await putProject({ ...q, shared: { ...q.shared, etag: remote.etag, updatedBy: remote.data.updatedBy, updatedAt: remote.data.updatedAt, pulledAt: now() } });
      if (r.kept.length) this.lastError = `Kept ${r.kept.join(", ")} on this phone: it was removed from the team setup but has walks that aren't saved to OneDrive yet.`;
      return r.changed;
    },

    /** Join an existing setup: this phone gets the same project, drawings and capture points. replaceId: a just-made local project to fold into it. */
    async join(remote, dest, checked, replaceId) {
      const rp = remote.data.project;
      if (replaceId && replaceId !== rp.id) await Store.deleteProject(replaceId);
      const existing = await rawProject(rp.id);
      const base = existing && !existing.deleted ? existing : { id: rp.id, created: now() };
      await putProject({ ...base, name: rp.name, short: rp.short || rp.name, address: rp.address || "", job: rp.job || "", gc: rp.gc || "", editedAt: rp.editedAt || 0, deleted: undefined, updatedAt: now(),
        oneDrive: { ...dest, checked, checkedAt: now() },
        shared: { etag: remote.etag, setupId: remote.setupId, createdBy: remote.data.createdBy, createdAt: remote.data.createdAt, updatedBy: remote.data.updatedBy, updatedAt: remote.data.updatedAt, pulledAt: now(), dirty: false } });
      for (const x of await rawSheets(rp.id)) if (x.deleted) await Store._del("sheets", x.id); // a fresh join takes the team's sheets as they are
      await this.applyRemote(rp.id, { ...remote.data, _setupId: remote.setupId }, dest);
      lastPull.set(rp.id, now());
      return rp.id;
    },

    // ---------- walks in the job folder ----------
    /** Walk files in the job's SiteWalk 360 folder, matched to this project's sheets by name. */
    async listWalks(p) {
      if (!this.on(p)) return [];
      const kids = await MS.children(p.oneDrive.driveId, p.oneDrive.id);
      const sheets = (await rawSheets(p.id)).filter((s) => !s.deleted);
      const job = san(String(p.job || p.short || "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, ""));
      const out = [];
      for (const it of kids) {
        if (!it.file || !/_walk(\s*\(?\d+\)?)?\.zip$/i.test(it.name)) continue;
        const m = /^(?:(.*?)_)?(\d{4}-\d{2}-\d{2})(_with-originals)?_walk/i.exec(it.name.startsWith(job + "_") ? it.name.slice(job.length + 1) : it.name);
        if (!m) continue;
        const sheet = sheets.find((s) => san(s.number) === m[1]);
        out.push({ id: it.id, name: it.name, size: it.size, date: m[2], withOriginals: !!m[3], sheetId: sheet ? sheet.id : null, sheetNumber: m[1] || "",
          by: (it.createdBy && it.createdBy.user && (it.createdBy.user.displayName || it.createdBy.user.email)) || "", at: it.createdDateTime });
      }
      return out.sort((a, b) => (a.date < b.date ? 1 : -1));
    }
  };
  window.Shared = Shared;
})();
