// LinkedIn jobs collector. Run with javascript_tool on a LinkedIn /jobs/search-results/ tab (the linkedin-jobs skill).
// Starts in the background and returns at once (javascript_tool times out at ~45 s); poll `window.__li` for progress.
// Human pace: waits 6–12 s on each results page, 5–10 s between job pages; stops at any checkpoint or sign-in wall.
// window.__liMaxPages limits the run (default 40: LinkedIn shows at most ~40 pages of 25 jobs).
(() => {
  const MAX_PAGES = window.__liMaxPages || 40;
  const KEY = 'auto-job-applier:linkedin';
  const sleep = (lo, hi) => new Promise(r => setTimeout(r, (lo + Math.random() * (hi - lo)) * 1000));
  const old = JSON.parse(localStorage.getItem(KEY) || 'null');
  const st = window.__li = (old && old.status !== 'done' && !window.__liFresh) ? old : {
    status: 'running', page: 0, total: null, jobs: {}, order: [], note: '', started: new Date().toISOString(),
    source: location.href,
  };
  st.status = 'running'; st.note = '';
  const save = () => localStorage.setItem(KEY, JSON.stringify(st));
  const stop = (status, note) => { st.status = status; st.note = note; save(); };
  const blocked = u => /\/(checkpoint|authwall|login|uas\/)/.test(new URL(u, location.href).pathname);
  const cards = () => [...document.querySelectorAll('div[role=button][componentkey^="job-card-component-ref-"]')];

  function readCard(c) {
    const id = c.getAttribute('componentkey').split('-').pop();
    const lines = c.innerText.split('\n').map(s => s.trim()).filter(Boolean)
      .filter(s => !/\(Verified job\)$/.test(s) && !/^(Promoted|Viewed|Applied)$/.test(s))
      .filter((s, i, a) => s !== a[i - 1]);                     // the title can appear twice (screen-reader copy)
    const [title, company, location] = lines;
    return { id, title: title || '', company: company || '', location: location || '',
             easy_apply: lines.includes('Easy Apply'), applied: /\bApplied\b/.test(c.innerText) };
  }

  // The job page's own data carries the company's posting link (offsiteApplyUrl) or marks it Easy Apply.
  async function readJob(j) {
    const r = await fetch(`/jobs/view/${j.id}/`, { credentials: 'include' });
    if (r.status === 429) return 'rate-limited (429)';
    if (!r.ok) { j.error = `HTTP ${r.status}`; return null; }
    if (blocked(r.url)) return 'sign-in or checkpoint page';
    const t = (await r.text()).split('\\/').join('/');
    const val = k => { const i = t.indexOf(`"${k}":`); return i < 0 ? null : t.slice(i + k.length + 3, i + k.length + 800); };
    const off = val('offsiteApplyUrl');
    const m = off && off.match(/^"(https?:[^"]+)"/);
    if (m) {
      const u = new URL(m[1].replace(/\x5cu0026/g, '&').replace(/&amp;/g, '&'));
      [...u.searchParams.keys()].filter(k => /^(utm_.*|gh_src|src|source|trk.*|ref|refId|trackingId)$/i.test(k))
        .forEach(k => u.searchParams.delete(k));            // attribution only; the posting opens without them
      j.job_url = u.href;
    }
    const onsite = val('isOnsiteApply');
    if (onsite && onsite.startsWith('true')) j.easy_apply = true;
    if (!j.job_url) j.job_url = j.easy_apply ? `https://www.linkedin.com/jobs/view/${j.id}/` : '';
    j.read = true;
    return null;
  }

  async function run() {
    for (let n = 0; n < MAX_PAGES; n++) {
      await sleep(6, 12);
      if (blocked(location.href)) return stop('blocked', 'sign-in or checkpoint page on the results list');
      st.total ??= document.body.innerText.match(/([\d,]+\+?) results?/)?.[1] || null;
      const page = cards().map(readCard).filter(j => j.id);
      if (!page.length) break;
      for (const j of page) if (!st.jobs[j.id]) { st.jobs[j.id] = j; st.order.push(j.id); }
      st.page = n + 1; save();
      for (const j of page.map(p => st.jobs[p.id]).filter(j => !j.read && !j.error)) {
        await sleep(5, 10);
        const why = await readJob(j);
        save();
        if (why) return stop('blocked', why);
      }
      const next = [...document.querySelectorAll('button')]
        .find(b => (b.getAttribute('aria-label') || b.innerText).trim() === 'Next' && !b.disabled);
      if (!next || n + 1 >= MAX_PAGES) break;
      const before = cards()[0]?.getAttribute('componentkey');
      next.click();
      for (let k = 0; k < 20 && cards()[0]?.getAttribute('componentkey') === before; k++) await sleep(1, 1.5);
    }
    stop('done', st.page >= MAX_PAGES ? `stopped at the ${MAX_PAGES}-page limit` : '');
  }

  if (!window.__liRunning) {
    window.__liRunning = true;
    run().catch(e => stop('error', String(e))).finally(() => { window.__liRunning = false; });
  }
  return { started: true, resumed_jobs: st.order.length };
})();
