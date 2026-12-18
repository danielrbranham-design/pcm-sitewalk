/* Microsoft sign-in (MSAL) + OneDrive/SharePoint upload (Microsoft Graph).
   Needs an Entra app registration (Single-page application) — IDs go in config.js
   (msClientId / msTenantId) or are entered once in Settings → Microsoft OneDrive.
   Walk files go to:  the project's chosen folder (a OneDrive/Teams folder link)  or, by default,
   My OneDrive / SiteWalk 360 / <project name>.  Big files upload in resumable 10 MB pieces. */
(function () {
  const SCOPES = ["User.Read", "Files.ReadWrite.All"];
  const GRAPH = "https://graph.microsoft.com/v1.0";
  const CHUNK = 32 * 327680; // 10 MiB, a multiple of 320 KiB as Graph requires
  let EMBEDDED = false;
  try { EMBEDDED = window.self !== window.top; } catch (e) { EMBEDDED = true; }
  let appP = null;

  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Couldn't load Microsoft sign-in (check your connection)")); document.head.appendChild(s); });
  }
  const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/=+$/, "").replace(/\//g, "_").replace(/\+/g, "-");
  /** Readable folder path from a OneDrive/SharePoint web address: ".../Shared Documents/Jobs/250134 TWG" → "Jobs › 250134 TWG" */
  function pathFromUrl(u) {
    try {
      const parts = decodeURIComponent(new URL(u).pathname).split("/").filter(Boolean);
      const i = parts.findIndex((x) => /^(Shared Documents|Documents|Freigegebene Dokumente)$/i.test(x));
      const tail = i >= 0 ? parts.slice(i + 1) : parts.slice(-3);
      const site = (() => { const k = parts.indexOf("sites"); return k >= 0 ? parts[k + 1] : (parts.indexOf("personal") >= 0 ? "My OneDrive" : ""); })();
      return [site, ...tail].filter(Boolean).join(" › ");
    } catch (e) { return ""; }
  }
  /** Only https Microsoft addresses become links (a folder address comes from OneDrive; never trust it blindly). */
  function safeUrl(u) {
    try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)(sharepoint\.com|onedrive\.live\.com|onedrive\.com|1drv\.ms|office\.com|microsoft\.com)$/i.test(x.hostname) ? x.href : ""; } catch (e) { return ""; }
  }
  const safeName = (s) => String(s || "Project").replace(/[\\/:*?"<>|#%]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 100) || "Project";

  const MS = {
    /** The claude.ai preview can't reach Microsoft; the hosted app (https or localhost) can. */
    safeUrl,
    available() { return !EMBEDDED && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1"); },
    cfg() {
      let o = {};
      try { o = JSON.parse(localStorage.getItem("sw-ms") || "{}"); } catch (e) {}
      const c = window.APP_CONFIG || {};
      return { clientId: (c.msClientId || o.clientId || "").trim(), tenantId: (c.msTenantId || o.tenantId || "").trim(), fromConfig: !!c.msClientId };
    },
    configured() { const c = this.cfg(); return !!(c.clientId && c.tenantId); },
    saveCfg(clientId, tenantId) { try { localStorage.setItem("sw-ms", JSON.stringify({ clientId: clientId.trim(), tenantId: tenantId.trim() })); } catch (e) {} appP = null; },
    redirectUri() { return location.origin + location.pathname; },
    async app() {
      if (window.__msTest) return null;
      if (!appP) appP = (async () => {
        if (!window.msal) await loadScript("vendor/msal/msal-browser.min.js");
        const c = this.cfg();
        // MSAL.js 5: tokens in localStorage are encrypted by MSAL with a key held in a session cookie.
        const a = new msal.PublicClientApplication({
          auth: { clientId: c.clientId, authority: `https://login.microsoftonline.com/${c.tenantId}`, redirectUri: this.redirectUri() },
          cache: { cacheLocation: "localStorage" }
        });
        await a.initialize();
        const r = await a.handleRedirectPromise({ navigateToLoginRequestUrl: false }).catch((e) => { this.lastError = e.message || String(e); return null; });
        if (r && r.account) a.setActiveAccount(r.account);
        else if (!a.getActiveAccount() && a.getAllAccounts().length) a.setActiveAccount(a.getAllAccounts()[0]);
        // MSAL 5 forgets the sign-in when the browser session ends (the phone closes the app). Remember WHICH account, so signing
        // back in is a quick bounce through Microsoft with no typing while Microsoft's own "stay signed in" lasts.
        try { const acct = a.getActiveAccount(); if (acct) { localStorage.setItem("sw-ms-on", "1"); localStorage.setItem("sw-ms-user", acct.username || ""); } else localStorage.removeItem("sw-ms-on"); } catch (e) {}
        return a;
      })();
      return appP;
    },
    /** Call at startup: finishes a sign-in redirect and returns {resume} if the user was mid-task. */
    async init() {
      if (!this.available() || !this.configured()) return null;
      const comingBack = /[#&?](code|error)=/.test(location.hash + location.search);
      if (!comingBack && !window.__msTest) {
        // load lazily later unless an account is cached
        try { if (!localStorage.getItem("sw-ms-on") && !localStorage.getItem("sw-ms-user") && !Object.keys(localStorage).some((k) => k.includes("login.windows.net") || k.includes("msal."))) return null; } catch (e) { return null; }
      }
      await this.app();
      let resume = null;
      try { resume = JSON.parse(sessionStorage.getItem("sw-ms-resume") || "null"); sessionStorage.removeItem("sw-ms-resume"); } catch (e) {}
      if (comingBack) history.replaceState(null, "", location.pathname + (resume && resume.hash ? resume.hash : "#/"));
      return resume;
    },
    /** Quick check without loading Microsoft's sign-in library: has this phone signed in before (and not signed out)? */
    signedInHint() {
      if (window.__msTest) return true;
      if (!this.available() || !this.configured()) return false;
      try { return !!localStorage.getItem("sw-ms-on") || Object.keys(localStorage).some((k) => k.includes("login.windows.net") || k.includes("login.microsoftonline.com")); } catch (e) { return false; }
    },
    async user() {
      if (window.__msTest) return { username: window.__msTest.user || "test.user@pcm.example", name: window.__msTest.name || "" };
      if (!this.configured() || !this.available()) return null;
      const a = await this.app();
      return a.getActiveAccount();
    },
    /** Redirects to Microsoft; `resume` says what to reopen when we come back. */
    async signIn(resume) {
      try { sessionStorage.setItem("sw-ms-resume", JSON.stringify({ ...(resume || {}), hash: location.hash })); } catch (e) {}
      const a = await this.app();
      const hint = this.remembered();
      await a.loginRedirect(hint ? { scopes: SCOPES, loginHint: hint } : { scopes: SCOPES, prompt: "select_account" });
    },
    /** The work account this device signed in with before (kept until Sign out), or "". */
    remembered() { try { return localStorage.getItem("sw-ms-user") || ""; } catch (e) { return ""; } },
    async signOut() { try { localStorage.removeItem("sw-ms-on"); localStorage.removeItem("sw-ms-user"); } catch (e) {} const a = await this.app(); const acct = a && a.getActiveAccount(); if (acct) await a.logoutRedirect({ account: acct, postLogoutRedirectUri: this.redirectUri() }); },
    /** quiet = true: never send the person to a Microsoft sign-in page (background uploads) — fail with code "signin" instead. */
    async token(resume) {
      if (window.__msTest) return window.__msTest.token;
      const a = await this.app();
      const acct = a.getActiveAccount();
      const needSignIn = () => { const e = new Error("Sign in to Microsoft to save to OneDrive (Menu → Settings)."); e.code = "signin"; return e; };
      if (!acct) { if (this.quiet) throw needSignIn(); await this.signIn(resume); throw new Error("Signing in…"); }
      try { return (await a.acquireTokenSilent({ scopes: SCOPES, account: acct })).accessToken; }
      catch (e) {
        if (this.quiet) throw needSignIn();
        try { sessionStorage.setItem("sw-ms-resume", JSON.stringify({ ...(resume || {}), hash: location.hash })); } catch (x) {}
        await a.acquireTokenRedirect({ scopes: SCOPES, account: acct });
        throw new Error("Signing in…");
      }
    },
    async graph(path, opts, resume) {
      opts = opts || {};
      const t = await this.token(resume);
      const r = await fetch(path.startsWith("http") ? path : GRAPH + path, { ...opts, headers: { Authorization: "Bearer " + t, ...(opts.body && !(opts.body instanceof Blob) ? { "Content-Type": "application/json" } : {}), ...(opts.headers || {}) } });
      if (!r.ok) {
        let msg = r.status + "";
        try { const j = await r.json(); msg = (j.error && j.error.message) || msg; } catch (e) {}
        const err = new Error(r.status === 403 ? "OneDrive said no access to that folder. Check you can open it in OneDrive or Teams." : r.status === 404 ? "That folder wasn't found." : "OneDrive error: " + msg);
        err.status = r.status; throw err;
      }
      return r.status === 204 ? null : r.json();
    },
    /** Folder link from OneDrive/Teams "Copy link" → {driveId, id, name, webUrl} */
    async resolveLink(link) {
      const it = await this.graph(`/shares/u!${b64url(link.trim())}/driveItem`);
      if (!it.folder) throw new Error("That link is to a file. Copy the link of the folder instead.");
      return { driveId: it.parentReference.driveId, id: it.id, name: it.name, webUrl: it.webUrl, path: pathFromUrl(it.webUrl) };
    },
    async ensureChild(driveId, parentId, name) {
      const kids = await this.graph(`/drives/${driveId}/items/${parentId}/children?$select=id,name,folder,webUrl&$top=999`);
      const hit = (kids.value || []).find((k) => k.folder && k.name.toLowerCase() === name.toLowerCase());
      if (hit) return hit;
      return this.graph(`/drives/${driveId}/items/${parentId}/children`, { method: "POST", body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "rename" }) });
    },
    /** Find folders the signed-in person can open (OneDrive + SharePoint/Teams) matching words like the job # or name. */
    async searchFolders(terms) {
      const words = terms.filter(Boolean).map((t) => String(t).replace(/["()]/g, " ").trim()).filter((t) => t.length >= 2);
      if (!words.length) return [];
      const qs = words.map((t) => (/\s/.test(t) ? `"${t}"` : t)).join(" OR ");
      const r = await this.graph("/search/query", { method: "POST", body: JSON.stringify({ requests: [{ entityTypes: ["driveItem"], query: { queryString: `(${qs}) AND IsContainer:true` }, from: 0, size: 25 }] }) });
      const hits = (((r.value || [])[0] || {}).hitsContainers || []).flatMap((c) => c.hits || []);
      const seen = new Set(), out = [];
      for (const h of hits) {
        const it = h.resource || {};
        if (!it.id || !it.parentReference || (!it.folder && /\.[a-z0-9]{2,5}$/i.test(it.name || ""))) continue;
        const key = it.parentReference.driveId + "/" + it.id; if (seen.has(key)) continue; seen.add(key);
        out.push({ driveId: it.parentReference.driveId, id: it.id, name: it.name, webUrl: it.webUrl, path: pathFromUrl(it.webUrl) });
      }
      return out;
    },
    /** The job's own folder → make (or reuse) "SiteWalk 360" inside it; that's where walks upload. */
    async setupJobFolder(job) {
      const sub = await this.ensureChild(job.driveId, job.id, "SiteWalk 360");
      return { driveId: job.driveId, id: sub.id, name: `${job.name} › SiteWalk 360`, webUrl: sub.webUrl, jobFolder: { id: job.id, name: job.name, webUrl: job.webUrl, path: job.path || pathFromUrl(job.webUrl) } };
    },
    /** Where this project's walks go: its job folder's "SiteWalk 360" folder (required for real projects). */
    async destination(project) {
      if (project.oneDrive && project.oneDrive.driveId) return project.oneDrive;
      if (!project.sample) { const e = new Error("Pick this job's folder first (project page → Job folder)."); e.code = "no_job_folder"; throw e; }
      const drive = await this.graph("/me/drive?$select=id");
      const root = await this.graph("/me/drive/root?$select=id");
      const top = await this.ensureChild(drive.id, root.id, "SiteWalk 360");
      const f = await this.ensureChild(drive.id, top.id, safeName(project.name));
      return { driveId: drive.id, id: f.id, name: `SiteWalk 360 › ${f.name}`, webUrl: f.webUrl, isDefault: true };
    },
    // ---------- small files (the shared job setup lives in "SiteWalk 360/_setup") ----------
    /** driveItem at <folder>/<path>, or null if it isn't there. Includes eTag and a short-lived download link. */
    async item(driveId, folderId, path) {
      try { return await this.graph(`/drives/${driveId}/items/${folderId}:/${path.split("/").map(encodeURIComponent).join("/")}`); }
      catch (e) { if (e.status === 404) return null; throw e; }
    },
    async children(driveId, folderId) {
      const out = []; let next = `/drives/${driveId}/items/${folderId}/children?$select=id,name,size,eTag,file,folder,createdBy,createdDateTime,lastModifiedDateTime&$top=999`;
      while (next) { const r = await this.graph(next); out.push(...(r.value || [])); next = r["@odata.nextLink"] || null; }
      return out;
    },
    /** Whole file → Blob (item from item()/children(), or {driveId,id}). */
    async download(it, driveId) {
      const url = it["@microsoft.graph.downloadUrl"] || (await this.graph(`/drives/${driveId}/items/${it.id}`))["@microsoft.graph.downloadUrl"];
      const r = await fetch(url); if (!r.ok) throw new Error("Couldn't download " + (it.name || "a file") + " from OneDrive (" + r.status + ")");
      return r.blob();
    },
    /** Upload a small file (< 250 MB) by name. etag: only overwrite if it's still that version (else err.status 412); "new": only if it doesn't exist. */
    async putFile(driveId, folderId, name, blob, etag) {
      const t = await this.token();
      const h = { Authorization: "Bearer " + t, "Content-Type": blob.type || "application/octet-stream" };
      if (etag === "new") h["If-None-Match"] = "*"; else if (etag) h["If-Match"] = etag;
      const r = await fetch(`${GRAPH}/drives/${driveId}/items/${folderId}:/${encodeURIComponent(name)}:/content`, { method: "PUT", body: blob, headers: h });
      if (r.status === 412 || r.status === 409) { const e = new Error("Someone else changed it first"); e.status = 412; throw e; }
      if (!r.ok) { const e = new Error("OneDrive didn't save " + name + " (" + r.status + ")"); e.status = r.status; throw e; }
      return r.json();
    },
    /** Read only parts of a big walk file in OneDrive (HTTP Range) → {size, names, get(names, onProgress) → Map(name→Blob)}.
        So a phone can view a walk without downloading the full-size originals inside it. */
    async remoteZip(driveId, itemId) {
      const it = await this.graph(`/drives/${driveId}/items/${itemId}`);
      const url = it["@microsoft.graph.downloadUrl"], size = it.size;
      const range = async (a, b) => {
        const r = await fetch(url, { headers: { Range: `bytes=${a}-${b - 1}` } });
        if (r.status === 206) return new Uint8Array(await r.arrayBuffer());
        if (r.ok) { const e = new Error("no-range"); e.whole = r; throw e; }
        throw new Error("Couldn't read the walk file from OneDrive (" + r.status + ")");
      };
      let tail;
      try { const n = Math.min(size, 65557); tail = { buf: await range(size - n, size), off: size - n }; }
      catch (e) {
        if (!e.whole) throw e;
        if (size > 400e6) { try { e.whole.body.cancel(); } catch (x) {} throw new Error("OneDrive wouldn't send part of the file. Open it with “Open a walk file” instead."); }
        const z = await Zip.readBlob(await e.whole.blob());
        return { size, names: [...z.keys()], sizeOf: (n) => (z.get(n) || { size: 0 }).size, async get(names) { return new Map(names.filter((n) => z.has(n)).map((n) => [n, z.get(n)])); } };
      }
      const tv = new DataView(tail.buf.buffer); let e = -1;
      for (let i = tail.buf.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { e = i; break; }
      if (e < 0) throw new Error("That walk file in OneDrive is incomplete (the upload may not have finished).");
      const n = tv.getUint16(e + 10, true), cSize = tv.getUint32(e + 12, true), cOff = tv.getUint32(e + 16, true);
      const cd = cOff >= tail.off ? tail.buf.subarray(cOff - tail.off, cOff - tail.off + cSize) : await range(cOff, cOff + cSize);
      const dv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength), dec = new TextDecoder(), dir = new Map();
      for (let k = 0, p = 0; k < n; k++) {
        if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("That walk file in OneDrive is damaged.");
        const method = dv.getUint16(p + 10, true), len = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
        if (method !== 0) throw new Error("That zip wasn't made by SiteWalk — open it with “Open a walk file”.");
        // SiteWalk writes no "extra" fields, so the data starts right after the 30-byte header + name
        dir.set(dec.decode(cd.subarray(p + 46, p + 46 + nl)), { start: lo + 30 + nl, len });
        p += 46 + nl + xl + cl;
      }
      return {
        size, names: [...dir.keys()], sizeOf: (nm) => (dir.get(nm) || { len: 0 }).len,
        /** Fetches the named entries; neighbours are read in one request. */
        async get(names, onProgress) {
          const want = names.filter((nm) => dir.has(nm)).map((nm) => ({ nm, ...dir.get(nm) })).sort((a, b) => a.start - b.start);
          const groups = [];
          for (const w of want) { const g = groups[groups.length - 1]; if (g && w.start - g.end < 65536 && w.start + w.len - g.start < 24e6) { g.items.push(w); g.end = Math.max(g.end, w.start + w.len); } else groups.push({ start: w.start, end: w.start + w.len, items: [w] }); }
          const out = new Map(); let done = 0; const total = want.reduce((a, w) => a + w.len, 0) || 1;
          for (const g of groups) {
            const buf = await range(g.start, g.end);
            for (const w of g.items) { out.set(w.nm, new Blob([buf.subarray(w.start - g.start, w.start - g.start + w.len)], { type: /\.json$/.test(w.nm) ? "application/json" : "image/jpeg" })); done += w.len; }
            if (onProgress) onProgress(done, total);
          }
          return out;
        }
      };
    },
    /** Resumable chunked upload. onProgress(sentBytes, total). Returns the created driveItem. */
    async upload(blob, filename, dest, onProgress, resume) {
      const session = await this.graph(`/drives/${dest.driveId}/items/${dest.id}:/${encodeURIComponent(filename)}:/createUploadSession`,
        { method: "POST", body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }) }, resume);
      const url = session.uploadUrl, total = blob.size;
      let start = 0, last = null;
      while (start < total) {
        const end = Math.min(start + CHUNK, total);
        let tries = 0, r;
        for (;;) {
          try {
            r = await fetch(url, { method: "PUT", body: blob.slice(start, end), headers: { "Content-Range": `bytes ${start}-${end - 1}/${total}` } });
            if (r.ok || r.status === 201 || r.status === 202) break;
            if (r.status === 416) { // server already has some of it: ask where to continue
              const st = await (await fetch(url)).json(); const next = parseInt(((st.nextExpectedRanges || ["0-"])[0]).split("-")[0], 10);
              start = next; break;
            }
            throw new Error("Upload error " + r.status);
          } catch (e) {
            if (++tries > 6) throw new Error(navigator.onLine ? "Upload kept failing — try again in a minute." : "Lost signal — the upload will need to be restarted when you're back online.");
            await new Promise((res) => setTimeout(res, Math.min(30000, 1500 * 2 ** tries)));
          }
        }
        if (r && (r.status === 200 || r.status === 201)) { last = await r.json(); start = total; }
        else if (r && r.status === 202) start = end;
        if (onProgress) onProgress(Math.min(start, total), total);
      }
      return last;
    }
  };
  MS.pathFromUrl = pathFromUrl;
  window.MS = MS;
})();
