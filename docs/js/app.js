/* UI layer for Trip Finder. Plain JavaScript, no build step. */
(function () {
  const E = window.WTT_ENGINE;
  const index = E.buildIndex(window.WTT_DATA);
  // Temperatures, distances, numbers and dates follow the device's own settings.
  const DEVICE_LOCALE = (navigator.languages && navigator.languages[0]) || navigator.language || "en-US";
  E.setUnits(E.unitsForLocale(DEVICE_LOCALE));
  const deviceDate = (d = new Date()) => d.toLocaleDateString(DEVICE_LOCALE, { year: "numeric", month: "long", day: "numeric" });
  // Today's date on the device's own calendar, for file names: 2026-11-24.
  const localISODate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const STORE_KEY = "wtt:v1";

  // ---------- State ----------
  const state = {
    view: "plan",
    exploreOpen: new Set(), // Explore cards whose places are expanded (no search)
    searchToggled: new Set(), // cards opened or closed by hand during the current search
    searchToggledQ: "",
    exploreShown: new Map(), // Explore regions showing more cards: key -> count
    exploreShownFor: "", // the filters the counts above apply to
    stage: "intro", // intro | wizard | results
    step: 0,
    prefs: E.normalizePrefs({}),
    results: null,
    focusRegion: null,
    explore: { q: "", region: "", month: 0, interest: "", cost: 5, kind: "", only: "", unesco: "", remote: "", lgbtq: "", advisory: "" },
    saved: new Set(),
    includeAvoid: false, // show destinations under "avoid all travel" advisories in results
    colors: "seasonal", // "seasonal" (follows the date), "classic", or a chosen scheme id
    decorations: true, // the holiday stripe and the scheme's emoji on the Appearance button
  };

  // ---------- Helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const SEG_COLORS = ["#d9572b", "#1f7a74", "#7a5ab8", "#b8862b"];
  const KIND_LABELS = { country: "Country", microstate: "Microstate", territory: "Territory", micronation: "Micronation" };
  const KIND_PLURAL = { country: "countries", microstate: "microstates", territory: "territories" };

  // Small pill naming the kind of place, with the full political status as a tooltip.
  function kindTag(c) {
    if (c.kind === "country") return "";
    return `<span class="kind kind--${c.kind}" title="${esc(c.status)}">${KIND_LABELS[c.kind]}</span>`;
  }

  // Territories and micronations need their status spelled out; for countries
  // and microstates the region is more useful (the pill already says "Microstate").
  function placeMeta(c) {
    return c.kind === "territory" || c.kind === "micronation" ? esc(c.status) : esc(c.regionObj.name);
  }

  function kindCounts() {
    const n = {};
    index.countries.forEach((c) => (n[c.kind] = (n[c.kind] || 0) + 1));
    const parts = Object.keys(KIND_PLURAL)
      .filter((k) => n[k])
      .map((k) => `${n[k]} ${KIND_PLURAL[k]}`);
    return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  }

  // Compact World Heritage label; the full site name is in the tooltip.
  function unescoTag(city) {
    if (!city.unesco) return "";
    return `<span class="unesco" title="UNESCO World Heritage: ${esc(city.unesco)}" aria-label="World Heritage Site">WORLD HERITAGE</span>`;
  }

  // A UNESCO sites option, disabled as "coming soon" until its data exists.
  function unescoOption(field, label) {
    const ready = index.cities.some((x) => x[field]);
    return `<option value="${field}"${ready ? "" : " disabled"}>${label}${ready ? "" : " (coming soon)"}</option>`;
  }

  // Places where nobody lives permanently, by how visitors can reach them.
  const REMOTE_LABELS = {
    uninhabited: ["UNINHABITED", "Uninhabited", "No residents, and closed to tourists"],
    "no-residents": ["NO PERMANENT RESIDENTS", "No Permanent Residents", "Nobody lives here permanently, but visitors can go"],
    expedition: ["EXPEDITION ONLY", "Expedition Only", "No permanent residents; reached only by expedition cruise, liveaboard boat or permit"],
  };
  function remoteTags(city) {
    if (!city.remote) return "";
    const [tag, , note] = REMOTE_LABELS[city.remote];
    return `<span class="ptag ptag--${city.remote}" title="${note}">${tag}</span>`;
  }

  // UNESCO Global Geopark and Biosphere Reserve labels (shown once their data exists).
  function geoTags(city) {
    return (
      (city.geopark ? `<span class="ptag ptag--geopark" title="UNESCO Global Geopark: ${esc(city.geopark)}">GEOPARK</span>` : "") +
      (city.biosphere ? `<span class="ptag ptag--biosphere" title="UNESCO Biosphere Reserve: ${esc(city.biosphere)}">BIOSPHERE</span>` : "")
    );
  }

  function unescoFact(country) {
    const n = country.cities.filter((c) => c.unesco).length;
    if (!n) return "";
    const all = n === country.cities.length;
    return `<span class="fact fact--unesco">🏛️ World Heritage in ${all && n > 1 ? "all" : n} of ${country.cities.length} ${country.cities.length === 1 ? "place" : "places"}</span>`;
  }

  const LGBTQ_LABELS = { welcoming: "LGBTQ+ welcoming", mixed: "LGBTQ+ mixed", caution: "LGBTQ+ caution" };

  function lgbtqFact(country) {
    if (!country.lgbtq) return "";
    const { level, note } = country.lgbtq;
    return `<span class="fact fact--lgbtq-${level}" title="${esc(note)}">${level === "caution" ? "⚠️" : "🏳️‍🌈"} ${LGBTQ_LABELS[level]}</span>`;
  }

  function familyTag(city) {
    if (!city.family) return "";
    return `<span class="family" title="Family friendly: ${esc(city.family)}" aria-label="Family friendly">FAMILY</span>`;
  }

  function parkTag(city) {
    if (!city.nationalParks.length) return "";
    return `<span class="npark" title="National park: ${esc(city.nationalParks.join(", "))}" aria-label="National park">NATIONAL PARK</span>`;
  }

  function capitalTags(city) {
    let out = "";
    if (city.isCapital) out += `<span class="ptag ptag--capital" title="Capital: ${esc(city.country.facts.capital)}">CAPITAL</span>`;
    return out;
  }

  function micronationTag(city) {
    if (!city.micronation) return "";
    return `<span class="ptag ptag--micronation" title="Micronation: ${esc(city.micronation)}">MICRONATION</span>`;
  }

  // Major festivals and holidays held at a place.
  const festivalWhen = (f) => f.months.map((m) => E.MONTHS[m - 1]).join(", ");
  function festivalTag(city) {
    if (!city.festivals.length) return "";
    const list = city.festivals.map((f) => `${f.name} (${festivalWhen(f)})`).join("; ");
    return `<span class="ptag ptag--festival" title="Festivals: ${esc(list)}">FESTIVAL</span>`;
  }

  function historicTag(city) {
    if (!city.historicSites.length) return "";
    return `<span class="ptag ptag--historic" title="Historic site: ${esc(city.historicSites.join(", "))}">HISTORIC SITE</span>`;
  }

  function placeTags(city) {
    return capitalTags(city) + micronationTag(city) + unescoTag(city) + geoTags(city) + parkTag(city) + historicTag(city) + festivalTag(city) + familyTag(city) + remoteTags(city);
  }

  // Capital and famous parks and trails for a destination.
  function keyFacts(c) {
    if (!c.facts) return "";
    const { capital, parks } = c.facts;
    return `<dl class="keyfacts">
      <div><dt>🏛️ Capital</dt><dd>${esc(capital)}</dd></div>
      <div><dt>🥾 Parks &amp; trails</dt><dd>${parks.map(esc).join(" · ")}</dd></div>
    </dl>`;
  }

  // Places in the US and Canada carry a state or province.
  const AREA_SUMMARY = {
    us: "all 50 states and D.C., covering all 387 metro areas",
    ca: "all 10 provinces and 3 territories, covering all 41 census metropolitan areas",
    mx: "all 32 states, covering all 74 metropolitan areas",
    pr: "all 7 informal regions, covering all 6 metro areas",
    gb: "England, Scotland, Wales and Northern Ireland",
  };
  // Countries whose subdivisions have an official order, used instead of A to Z.
  const AREA_ORDER = {
    ru: ["Central", "Northwestern", "Southern", "North Caucasian", "Volga", "Ural", "Siberian", "Far Eastern"],
  };
  const AREA_NOUN = { us: "states and D.C.", ca: "provinces and territories", mx: "states", pr: "regions", gb: "countries" };
  const METRO_SCOPE = {
    us: (r) => `Metro area #${r} of 387 in the US`,
    pr: (r) => `Metro area #${r} of 6 in Puerto Rico`,
    ca: (r) => `Census metropolitan area #${r} of 41 in Canada`,
    mx: (r) => `Metropolitan area #${r} of 74 in Mexico`,
  };
  function placeWhere(city) {
    return city.area ? `${esc(city.area)}, ${esc(city.country.name)}` : esc(city.country.name);
  }

  function familyFact(country) {
    const n = country.cities.filter((c) => c.family).length;
    if (!n) return "";
    const total = country.cities.length;
    return `<span class="fact fact--family">👨‍👩‍👧 Family friendly${total > 1 ? `: ${n === total ? "all" : n} of ${total} places` : ""}</span>`;
  }

  const ADVISORY_LABELS = { avoid: "Do not travel advisory", reconsider: "Reconsider travel advisory" };

  function advisoryFact(country) {
    if (!country.advisory) return "";
    const { level, note } = country.advisory;
    return `<span class="fact fact--advisory-${level}" title="${esc(note)}">${level === "avoid" ? "⛔" : "⚠️"} ${ADVISORY_LABELS[level]}</span>`;
  }

  // Explains that some destinations are hidden, with a button to show or hide them.
  function advisoryNotice(r) {
    if (state.includeAvoid) {
      return `<p class="advisory-notice">Showing destinations under do-not-travel advisories, ranked lower. <button class="linkish" data-action="toggle-avoid">Hide them</button></p>`;
    }
    const n = r.hiddenAvoid.length;
    if (!n) return "";
    return `<p class="advisory-notice">${n} ${n === 1 ? "destination" : "destinations"} where many governments advise against all travel ${n === 1 ? "is" : "are"} hidden, such as ${r.hiddenAvoid
      .slice(0, 3)
      .map((c) => esc(c.name))
      .join(", ")}. <button class="linkish" data-action="toggle-avoid">Show them anyway</button></p>`;
  }

  const POP_LABELS = { 1: "Hidden gem", 2: "Lesser known", 3: "Popular", 4: "Very popular", 5: "Iconic" };
  const interestLabel = Object.fromEntries(index.interests.map((i) => [i.id, i]));

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data.prefs) state.prefs = E.normalizePrefs(data.prefs);
      if (Array.isArray(data.saved)) state.saved = new Set(data.saved.filter((k) => typeof k === "string").map(currentKey).filter((k) => lookupSaved(k)));
      if (data.theme === "light" || data.theme === "dark") document.documentElement.dataset.theme = data.theme;
      // "seasonal" (the default), "classic" or a chosen scheme such as "winter".
      if (data.colors === "classic" || (typeof data.colors === "string" && Object.prototype.hasOwnProperty.call(E.SEASON_SCHEMES, data.colors))) state.colors = data.colors;
      if (data.decorations === false) state.decorations = false;
    } catch (_) {
      /* storage unavailable: start fresh */
    }
  }

  function persist() {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({ prefs: state.prefs, saved: [...state.saved], theme: document.documentElement.dataset.theme || "", colors: state.colors, decorations: state.decorations })
      );
    } catch (_) {
      /* ignore */
    }
  }

  // A saved place whose id has since changed keeps its place under the new id.
  const currentKey = (key) => {
    const [kind, id] = key.split(":");
    return kind === "city" && index.renamed[id] ? `city:${index.renamed[id]}` : key;
  };

  function lookupSaved(key) {
    const [kind, id] = key.split(":");
    return kind === "city" ? index.cityById[id] : kind === "country" ? index.countryById[id] : null;
  }

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-on"), 2200);
  }

  function ring(score, cls = "") {
    return `<div class="ring ${cls}" data-css="--v:${score}" role="img" aria-label="${score}% match"><span>${score}</span></div>`;
  }

  function monthStrip(best, sel) {
    return `<div class="months" aria-label="Best months: ${esc(E.formatMonths(best))}">${E.MONTHS.map(
      (m, i) =>
        `<span class="${best.includes(i + 1) ? "is-best" : ""} ${sel === i + 1 ? "is-sel" : ""}" title="${E.MONTHS_LONG[i]}">${m[0]}</span>`
    ).join("")}</div>`;
  }

  function heart(kind, id, label) {
    const on = state.saved.has(`${kind}:${id}`);
    return `<button class="heart" data-action="save" data-kind="${kind}" data-id="${esc(id)}" aria-pressed="${on}" aria-label="${on ? "Remove" : "Save"} ${esc(label)} ${on ? "from" : "to"} shortlist" title="${on ? "Saved" : "Save to shortlist"}">${on ? "♥" : "♡"}</button>`;
  }

  function costFact(cost) {
    return `<span class="fact" title="Typical daily spend per person in US dollars (USD), covering a bed, food and local transport"><b>${E.COST_LABELS[cost]}</b> ${E.COST_DAILY[cost]}/day</span>`;
  }

  function topStrengths(city, n = 3) {
    return E.TAG_ORDER.filter((t) => city.tags[t] >= 4)
      .sort((a, b) => city.tags[b] - city.tags[a])
      .slice(0, n)
      .map((t) => interestLabel[t].label);
  }

  // ---------- Shortlist export ----------
  // One record per saved place, matching the Shortlist table, then one per saved country.
  function shortlistRecords() {
    const month = state.prefs.month;
    const score = (city) => {
      const r = state.results && state.results.cities.find((x) => x.city === city);
      return r ? r.score : null;
    };
    const saved = [...state.saved].map((k) => [k.split(":")[0], lookupSaved(k)]).filter(([, o]) => o);
    const places = saved
      .filter(([k]) => k === "city")
      .map(([, city]) => {
        const hi = E.tempFor(city, month);
        const lo = E.lowFor(city, month);
        return {
          type: "Place",
          name: city.name,
          country: city.country.name,
          area: city.area || "",
          match: score(city),
          bestTime: E.formatMonths(city.best),
          month: month ? E.MONTHS[month - 1] : "Best months",
          highC: Math.round(hi),
          highF: E.cToF(hi),
          lowC: lo === null ? null : lo,
          lowF: lo === null ? null : E.cToF(lo),
          dailyCostUSD: E.COST_DAILY[city.country.cost],
          greatFor: topStrengths(city).join(", ") || "All-rounder",
          tags: [city.isCapital && "Capital", city.micronation && "Micronation", city.unesco && "World Heritage", city.geopark && "Global Geopark", city.biosphere && "Biosphere Reserve", city.remote && REMOTE_LABELS[city.remote][1], city.nationalParks.length && "National park", city.historicSites.length && "Historic site", city.festivals.length && "Festival", city.family && "Family friendly"].filter(Boolean).join(", "),
        };
      })
      .sort((a, b) => (b.match ?? 0) - (a.match ?? 0));
    const countries = saved
      .filter(([k]) => k === "country")
      .map(([, c]) => ({ type: "Country", name: c.name, country: c.name, region: c.regionObj.name, dailyCostUSD: E.COST_DAILY[c.cost], places: c.cities.length }));
    return { places, countries };
  }

  const EXPORT_COLUMNS = [
    ["type", "Type"], ["name", "Name"], ["country", "Country"], ["area", "Area"], ["match", "Match %"],
    ["bestTime", "Best time"], ["month", "Month"], ["highC", "High °C"], ["highF", "High °F"], ["lowC", "Low °C"],
    ["lowF", "Low °F"], ["dailyCostUSD", "Daily cost (USD)"], ["greatFor", "Great for"], ["tags", "Tags"],
  ];

  function shortlistFile(format) {
    const { places, countries } = shortlistRecords();
    // The export's date is the device's own date, in its own format.
    const stamp = localISODate();
    if (format === "json") {
      return JSON.stringify({ exported: stamp, places, countries }, null, 2);
    }
    if (format === "csv") {
      const cell = (v) => {
        const s = v === null || v === undefined ? "" : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const rows = [...places, ...countries.map((c) => ({ ...c, area: c.region }))];
      // A byte-order mark lets Excel read the degree signs and accents correctly.
      return "\ufeff" + [EXPORT_COLUMNS.map(([, h]) => h), ...rows.map((r) => EXPORT_COLUMNS.map(([k]) => r[k]))].map((r) => r.map(cell).join(",")).join("\r\n");
    }
    const lines = [`All Trips Considered: my shortlist (${deviceDate()})`, ""];
    if (places.length) lines.push(`PLACES (${places.length})`, "");
    for (const p of places) {
      lines.push(sameName(p.name, p.country) ? p.name : `${p.name}, ${p.area ? `${p.area}, ` : ""}${p.country}`);
      if (p.match !== null) lines.push(`  Match: ${p.match}%`);
      lines.push(`  Best time: ${p.bestTime}`);
      lines.push(`  ${p.month === "Best months" ? "Typical" : p.month} high / low: ${E.fmtTemp(p.highC)} / ${p.lowC === null ? "–" : E.fmtTemp(p.lowC)}`);
      lines.push(`  Daily cost (USD): ${p.dailyCostUSD}`);
      lines.push(`  Great for: ${p.greatFor}`);
      if (p.tags) lines.push(`  Tags: ${p.tags}`);
      lines.push("");
    }
    if (countries.length) lines.push(`COUNTRIES (${countries.length})`, "");
    for (const c of countries) lines.push(`${c.name} (${c.region}), ${c.dailyCostUSD} a day, ${c.places} ${c.places === 1 ? "place" : "places"}`);
    return lines.join("\n").trimEnd() + "\n";
  }

  async function exportShortlist(format) {
    const filename = `shortlist-${localISODate()}.${format}`;
    const data = shortlistFile(format);
    // Inside claude.ai the page must ask the viewer through the downloads capability.
    const downloads = window.claude && window.claude.use ? await window.claude.use("downloads").catch(() => null) : null;
    if (downloads) {
      try {
        await downloads.save({ filename, data });
        toast(`Saved ${filename}`);
      } catch (e) {
        if (e && e.code !== "declined") toast("This view can't save files. Try the app or website instead.");
      }
      return;
    }
    const type = { csv: "text/csv", json: "application/json", txt: "text/plain" }[format];
    const url = URL.createObjectURL(new Blob([data], { type: `${type};charset=utf-8` }));
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Downloaded ${filename}`);
  }

  // ---------- Navigation ----------
  function setView(view) {
    state.view = view;
    for (const v of ["plan", "explore", "shortlist"]) $(`#view-${v}`).hidden = v !== view;
    document.querySelectorAll(".tab").forEach((t) => {
      if (t.dataset.nav === view) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
    });
    render();
    syncHash();
  }

  // Web addresses. On the live site (and localhost) Explore lives at /explore/ and each
  // place at /place/<id>/, matching the static pages tools/build-pages.js generates.
  // Elsewhere, such as a file:// copy or an embedded preview, the app keeps to #hashes.
  const PLACE_PATH = /\/place\/([a-z0-9-]+)\/?$/;
  const EXPLORE_PATH = /\/explore\/?$/;
  const canonical = document.querySelector('link[rel="canonical"]');
  const PATHS =
    /^https?:$/.test(location.protocol) &&
    (location.hostname === "localhost" || location.hostname === "127.0.0.1" || (canonical && new URL(canonical.href).origin === location.origin));

  function viewURL() {
    if (state.view === "plan" && state.stage === "results") return `${PATHS ? "/" : ""}#${E.encodePrefs(state.prefs, index)}`;
    if (!PATHS) return `#${state.view}`;
    if (state.view === "explore") return "/explore/";
    if (state.view === "shortlist") return "/#shortlist";
    return "/";
  }

  function syncHash() {
    // A place keeps its own address until it closes (the close handler restores the view's).
    if ($("#detail").open || (PATHS && PLACE_PATH.test(location.pathname))) return;
    const url = viewURL();
    if (location.pathname + location.hash !== url && location.hash !== url) history.replaceState(null, "", url);
  }

  function readHash() {
    if (PATHS) {
      if (EXPLORE_PATH.test(location.pathname)) state.view = "explore";
      // A place page opens over Explore.
      if (PLACE_PATH.test(location.pathname)) state.view = "explore";
    }
    const h = location.hash.slice(1);
    const shared = h.startsWith("r-") ? E.decodePrefs(h, index) : null;
    if (shared) {
      state.prefs = shared;
      state.stage = "results";
      state.view = "plan";
      runRecommend();
    } else if (["explore", "shortlist"].includes(h)) {
      state.view = h;
    }
  }

  // Each view, and each open place, gets its own browser tab title.
  const SITE_TITLE = "Trip Finder by All Trips Considered";
  // Every view keeps the same tab title.
  function pageTitle() {
    return SITE_TITLE;
  }

  function render() {
    updateShortlistBadge();
    if (!$("#detail").open) document.title = pageTitle();
    if (state.view === "plan") renderPlan();
    if (state.view === "explore") renderExplore();
    if (state.view === "shortlist") renderShortlist();
  }

  function updateShortlistBadge() {
    const b = $("#shortlist-count");
    b.textContent = state.saved.size;
    b.hidden = state.saved.size === 0;
  }

  // ---------- Plan: intro ----------
  function renderPlan() {
    const el = $("#view-plan");
    if (state.stage === "wizard") el.innerHTML = wizardHTML();
    else if (state.stage === "results") el.innerHTML = resultsHTML();
    else el.innerHTML = introHTML();
  }

  function introHTML() {
    const tiles = [
      ["🏖️", "Beaches"],
      ["🏛️", "History"],
      ["🍜", "Food"],
      ["🏔️", "Mountains"],
      ["🦁", "Safari"],
      ["🎉", "Nightlife"],
    ];
    const hasPrev = Object.keys(state.prefs.interests).length > 0;
    return `
      <div class="hero">
        <div>
          <p class="eyebrow">Trip finder</p>
          <h1>Not sure where to go next?</h1>
          <p class="hero__lead">Answer five quick questions about what you enjoy, when you can travel and what you want to spend. We will rank ${index.regions.length} world regions and ${kindCounts()}, covering ${E.num(index.cities.length)} cities and places, then sketch a route for your trip.</p>
          <div class="row">
            <button class="btn btn--primary" data-action="start">Find my destination →</button>
            ${hasPrev ? `<button class="btn btn--ghost" data-action="show-results">See my last results</button>` : ""}
            <button class="btn btn--ghost" data-action="surprise">🎲 Surprise me</button>
          </div>
          <div class="steps-preview">
            <span><b>1.</b> Interests</span><span><b>2.</b> Timing</span><span><b>3.</b> Budget & weather</span><span><b>4.</b> Travel style</span><span><b>5.</b> Starting point</span>
          </div>
        </div>
        <div class="hero__art">
          ${tiles.map(([i, t]) => `<button type="button" class="hero__tile" data-action="tile-pick" data-tile="${t}" aria-label="Random ${t.toLowerCase()} destination"><span aria-hidden="true">${i}</span><small>${t}</small></button>`).join("")}
        </div>
      </div>`;
  }

  // Front-page tiles: each opens a random place that fits its theme. Places under a
  // do-not-travel advisory and places nobody lives in are left out.
  const TILE_PICKS = {
    Beaches: ["beach", (c) => c.tags.beach >= 4],
    History: ["history", (c) => c.tags.culture >= 4 && !!c.unesco],
    Food: ["food", (c) => c.tags.food >= 4],
    Mountains: ["mountain", (c) => c.tags.nature >= 4 && c.tags.adventure >= 3 && /mountain|peak|alp|hik|trek|volcan|glacier|summit|ridge|range/i.test(`${c.name} ${c.blurb}`)],
    Safari: ["safari", (c) => (/safari/i.test(`${c.name} ${c.blurb}`) && !/(desert|seal|oyster|night) safari/i.test(c.blurb)) || (c.country.region === "ssa" && /wildlife|game|lions?|elephants?|gorillas?|rhinos?|big five/i.test(`${c.name} ${c.blurb}`))],
    Nightlife: ["nightlife", (c) => c.tags.nightlife >= 4],
  };
  let lastTilePick = null;
  function tilePick(tile) {
    const [noun, fits] = TILE_PICKS[tile];
    const pool = index.cities.filter((c) => fits(c) && !c.remote && !(c.country.advisory && c.country.advisory.level === "avoid"));
    const choices = pool.length > 1 ? pool.filter((c) => c.id !== lastTilePick) : pool;
    const city = choices[Math.floor(Math.random() * choices.length)];
    lastTilePick = city.id;
    openCity(city.id);
    $("#detail-body").insertAdjacentHTML(
      "afterbegin",
      `<div class="tile-pick"><span>🎲 Random ${noun} pick</span><button class="btn btn--ghost btn--sm" data-action="tile-pick" data-tile="${tile}">Try another</button></div>`
    );
  }

  // ---------- Plan: wizard ----------
  const STEPS = [
    {
      title: "What do you love on a trip?",
      sub: "Tap once if you like it and twice if it is a must. Tap again to clear.",
      body: () => `
        <div class="choice-grid">
          ${index.interests
            .map((i) => {
              const lvl = state.prefs.interests[i.id] || 0;
              return `<button class="choice" data-action="interest" data-id="${i.id}" data-level="${lvl}" aria-pressed="${lvl > 0}">
                <span class="choice__icon" aria-hidden="true">${esc(i.icon)}</span>
                <span class="choice__title">${esc(i.label)}</span>
                ${lvl ? `<span class="choice__level">${lvl === 2 ? "Must" : "Like"}</span>` : ""}
              </button>`;
            })
            .join("")}
        </div>`,
    },
    {
      title: "When are you going, and for how long?",
      sub: "Season changes everything, from monsoons to midnight sun.",
      body: () => `
        <div class="field">
          <span class="field__label">Travel month</span>
          <div class="chips" role="radiogroup" aria-label="Travel month">
            ${chip("month", 0, "I'm flexible")}
            ${E.MONTHS.map((m, i) => chip("month", i + 1, m)).join("")}
          </div>
        </div>
        <div class="field">
          <span class="field__label">Trip length</span>
          <div class="choice-grid" role="radiogroup" aria-label="Trip length">
            ${Object.entries(E.LENGTHS)
              .map(([k, l]) => choice("length", k, l.label, `${l.days} days, ${l.stops} ${l.stops === 1 ? "stop" : "stops"}`))
              .join("")}
          </div>
        </div>`,
    },
    {
      title: "Budget and weather",
      sub: "Daily budget per person in US dollars (USD), covering a bed, food and local transport.",
      body: () => `
        <div class="field">
          <span class="field__label">Daily budget</span>
          <div class="choice-grid" role="radiogroup" aria-label="Daily budget">
            ${Object.entries(E.BUDGETS)
              .map(([k, b]) => choice("budget", Number(k), b.label, b.range, ["🎒", "🧳", "🛎️", "🥂"][k - 1]))
              .join("")}
          </div>
        </div>
        <div class="field">
          <span class="field__label">Ideal weather</span>
          <div class="choice-grid" role="radiogroup" aria-label="Ideal weather">
            ${choice("climate", "hot", "Hot", `${E.fmtTemp(28)} and up`, "🔥")}
            ${choice("climate", "warm", "Warm", `${E.tempValue(22)} to ${E.fmtTemp(30)}`, "☀️")}
            ${choice("climate", "mild", "Mild", `${E.tempValue(14)} to ${E.fmtTemp(24)}`, "⛅")}
            ${choice("climate", "cool", "Cool or snowy", `Below ${E.fmtTemp(14)}`, "❄️")}
            ${choice("climate", "any", "No preference", "Weather is not a factor", "🤷")}
          </div>
        </div>`,
    },
    {
      title: "Who's coming, and what's the vibe?",
      sub: "We tweak the weighting depending on who you travel with.",
      body: () => `
        <div class="field">
          <span class="field__label">Travelling as</span>
          <div class="choice-grid" role="radiogroup" aria-label="Travelling as">
            ${choice("company", "solo", "Solo", "Culture and adventure", "🧍")}
            ${choice("company", "couple", "Couple", "Food and downtime", "💑")}
            ${choice("company", "family", "Family", "Nature, beaches, easy days", "👨‍👩‍👧")}
            ${choice("company", "friends", "Friends", "Nightlife and action", "🍻")}
          </div>
        </div>
        <div class="field">
          <span class="field__label">Crowds</span>
          <div class="choice-grid" role="radiogroup" aria-label="Crowds">
            ${choice("vibe", "iconic", "Iconic highlights", "Bucket-list classics", "📸")}
            ${choice("vibe", "mix", "A mix", "Some of each", "⚖️")}
            ${choice("vibe", "hidden", "Off the beaten path", "Fewer tourists", "🧭")}
          </div>
        </div>`,
    },
    {
      title: "Where are you starting from?",
      sub: "Optional. Helps us weigh flight time. You can also rule out regions.",
      body: () => `
        <div class="field">
          <label class="field__label" for="home">Home region</label>
          <select class="select" id="home" data-pref="home">
            <option value="">Prefer not to say</option>
            ${index.homes.map((h) => `<option value="${esc(h.id)}" ${state.prefs.home === h.id ? "selected" : ""}>${esc(h.label)}</option>`).join("")}
          </select>
        </div>
        <div class="field" ${state.prefs.home ? "" : "hidden"}>
          <span class="field__label">How far are you willing to go?</span>
          <div class="chips" role="radiogroup" aria-label="Distance">
            ${chip("distance", "near", "Close to home")}
            ${chip("distance", "medium", "Medium haul")}
            ${chip("distance", "far", "Somewhere far")}
            ${chip("distance", "any", "Distance doesn't matter")}
          </div>
        </div>
        <div class="field">
          <span class="field__label">Rule out regions <span class="field__hint">(tap to exclude)</span></span>
          <div class="chips">
            ${index.regions
              .map((r) => {
                const on = state.prefs.exclude.includes(r.id);
                return `<button class="chip chip--exclude" data-action="exclude" data-id="${r.id}" aria-pressed="${on}">${esc(r.icon)} ${esc(r.name)}</button>`;
              })
              .join("")}
          </div>
        </div>`,
    },
  ];

  function chip(key, value, label) {
    const on = state.prefs[key] === value;
    return `<button class="chip" role="radio" aria-checked="${on}" data-action="set" data-key="${key}" data-value="${value}">${esc(label)}</button>`;
  }

  function choice(key, value, title, sub, icon) {
    const on = state.prefs[key] === value;
    return `<button class="choice" role="radio" aria-checked="${on}" data-action="set" data-key="${key}" data-value="${value}">
      ${icon ? `<span class="choice__icon" aria-hidden="true">${icon}</span>` : ""}
      <span class="choice__title">${esc(title)}</span>
      ${sub ? `<span class="choice__sub">${esc(sub)}</span>` : ""}
    </button>`;
  }

  function wizardHTML() {
    const s = STEPS[state.step];
    const last = state.step === STEPS.length - 1;
    const picked = Object.values(state.prefs.interests).filter(Boolean).length;
    return `
      <div class="wizard">
        <div class="progress" aria-hidden="true">
          ${STEPS.map((_, i) => `<div class="progress__seg ${i < state.step ? "is-done" : i === state.step ? "is-current" : ""}"></div>`).join("")}
        </div>
        <div class="wizard__head">
          <p class="eyebrow">Step ${state.step + 1} of ${STEPS.length}</p>
          <h1 id="step-title" class="h1--sm" tabindex="-1">${s.title}</h1>
          <p class="muted">${s.sub}</p>
        </div>
        ${s.body()}
        <div class="wizard__foot">
          <button class="btn btn--ghost" data-action="back">${state.step === 0 ? "Cancel" : "← Back"}</button>
          <div class="row">
            ${state.step === 0 && picked === 0 ? `<span class="muted u-small">Pick a few, or skip ahead</span>` : ""}
            ${!last && state.results ? `<button class="btn btn--ghost" data-action="show-results">Jump to results</button>` : ""}
            <button class="btn btn--primary" data-action="${last ? "show-results" : "next"}">${last ? "See my matches →" : "Next →"}</button>
          </div>
        </div>
      </div>`;
  }

  function goStep(n) {
    state.step = Math.max(0, Math.min(STEPS.length - 1, n));
    state.stage = "wizard";
    renderPlan();
    syncHash();
    const t = $("#step-title");
    if (t) t.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- Plan: results ----------
  const resultsKey = () => `${E.encodePrefs(state.prefs, index)}:${state.includeAvoid}`;
  function runRecommend() {
    state.results = E.recommend(index, state.prefs, { includeAvoid: state.includeAvoid });
    state.resultsKey = resultsKey();
    // Lets the install prompt know the visitor has seen value from the app.
    window.dispatchEvent(new Event("wtt:engaged"));
    persist();
  }

  function summaryChips() {
    const p = state.prefs;
    const ints = E.TAG_ORDER.filter((t) => p.interests[t]).map((t) => (p.interests[t] === 2 ? `${interestLabel[t].label}!` : interestLabel[t].label));
    const home = index.homes.find((h) => h.id === p.home);
    const items = [
      [0, ints.length ? ints.join(", ") : "Any interests"],
      [1, p.month ? E.MONTHS_LONG[p.month - 1] : "Flexible dates"],
      [1, E.LENGTHS[p.length].label],
      [2, `${E.BUDGETS[p.budget].label} budget`],
      [2, p.climate === "any" ? "Any weather" : `${E.CLIMATES[p.climate].label} weather`],
      [3, { solo: "Solo", couple: "Couple", family: "Family", friends: "Friends" }[p.company]],
      [3, { mix: "Mixed crowds", iconic: "Iconic sights", hidden: "Off the beaten path" }[p.vibe]],
      [4, home ? `From ${home.label}` : "Any starting point"],
    ];
    if (p.exclude.length) items.push([4, `${p.exclude.length} region${p.exclude.length > 1 ? "s" : ""} excluded`]);
    return items.map(([step, label]) => `<button data-action="goto" data-step="${step}" title="Edit">${esc(label)} ✎</button>`).join("");
  }

  function resultsHTML() {
    // Answers changed in the quiz and left by the logo or a tab still count.
    if (!state.results || state.resultsKey !== resultsKey()) {
      state.editFrom = null;
      runRecommend();
    }
    const r = state.results;
    if (!r.countries.length) {
      return `<div class="empty"><div class="empty__icon">🗺️</div><h1 class="h1--sm">No matches</h1><p>Every region is excluded. Loosen your filters to see matches.</p><button class="btn btn--primary" data-action="goto" data-step="4">Edit regions</button></div>`;
    }
    const regions = r.regions.filter((x) => x.countries.length);
    const focus = state.focusRegion && regions.find((x) => x.region.id === state.focusRegion);
    const countries = focus ? focus.countries : r.countries.slice(0, 6);
    const best = r.countries[0];
    return `
      <div class="results-head">
        <div>
          <p class="eyebrow">Your matches</p>
          <h1 class="h1--sm">Your best match is ${esc(best.country.name)} ${esc(best.country.flag)}</h1>
          <p class="muted u-m0">Strongest region overall: ${esc(r.regions[0].region.name)}. Tap any place for weather, highlights and nearby stops.</p>
          <div class="summary">${summaryChips()}</div>
        </div>
        <div class="row">
          <button class="btn btn--ghost btn--sm" data-action="share">🔗 Share</button>
          <button class="btn btn--ghost btn--sm" data-action="surprise">🎲 Surprise me</button>
          <button class="btn btn--ghost btn--sm" data-action="restart">Start over</button>
        </div>
      </div>
      <div class="share-box" id="share-box" hidden>
        <label for="share-url">Link to these results</label>
        <input class="input" id="share-url" readonly />
      </div>

      <section class="section" aria-labelledby="h-regions">
        <div class="section__head">
          <h3 id="h-regions">1. Best regions</h3>
          <span class="muted u-small">${focus ? `Showing ${esc(focus.region.name)}. <button class="btn btn--ghost btn--sm" data-action="focus-region" data-id="">Show all</button>` : "Tap a region to see all of its countries."}</span>
        </div>
        <div class="region-strip">
          ${regions
            .slice(0, 8)
            .map(
              (x, i) => `
            <button class="region-card" data-action="focus-region" data-id="${x.region.id}" aria-pressed="${state.focusRegion === x.region.id}">
              <span class="region-card__rank">${i + 1}</span>
              <span>
                <span class="region-card__name">${esc(x.region.icon)} ${esc(x.region.name)}</span><br/>
                <span class="region-card__sub">Top: ${x.countries
                  .slice(0, 2)
                  .map((c) => esc(c.country.name))
                  .join(", ")}</span>
              </span>
              ${ring(x.score)}
            </button>`
            )
            .join("")}
        </div>
      </section>

      <section class="section" aria-labelledby="h-countries">
        <div class="section__head">
          <h3 id="h-countries">2. ${focus ? `Destinations in ${esc(focus.region.name)}` : "Top destinations"}</h3>
          <span class="muted u-small">Suggested route for ${E.LENGTHS[state.prefs.length].days} days included</span>
        </div>
        ${advisoryNotice(r)}
        <div class="cards">
          ${countries.map((c) => countryResultCard(c, c === best)).join("")}
        </div>
      </section>

      <section class="section" aria-labelledby="h-cities">
        <div class="section__head">
          <h3 id="h-cities">3. Top cities and places anywhere</h3>
        </div>
        <div class="top-cities">
          ${r.cities
            .slice(0, 12)
            .map(
              (c) => `
            <div class="city-card">
              ${ring(c.score)}
              <button class="city-card__main" data-action="open-city" data-id="${c.city.id}">
                <div class="city-card__name">${esc(c.city.name)} ${placeTags(c.city)}</div>
                <div class="city-card__sub">${esc(c.city.country.flag)} ${placeWhere(c.city)} · ${esc(topStrengths(c.city, 2).join(", ") || c.city.region.name)}</div>
              </button>
              ${heart("city", c.city.id, c.city.name)}
            </div>`
            )
            .join("")}
        </div>
      </section>`;
  }

  function countryResultCard(cr, isTop) {
    const c = cr.country;
    const days = cr.itinerary.reduce((a, s) => a + s.days, 0);
    return `
      <article class="card ${isTop ? "card--top" : ""}">
        <div class="card__head">
          <span class="card__flag" aria-hidden="true">${esc(c.flag)}</span>
          <div class="card__title">
            <h3>${esc(c.name)}${isTop ? `<span class="pill">Best match</span>` : ""}</h3>
            <div class="card__meta">${kindTag(c)}${placeMeta(c)}</div>
          </div>
          ${ring(cr.score, "ring--lg")}
        </div>
        <p class="card__blurb">${esc(c.blurb)}</p>
        <ul class="reasons">
          ${cr.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}
          ${cr.warnings.map((x) => `<li class="warn">${esc(x)}</li>`).join("")}
        </ul>
        ${monthStrip(c.best, state.prefs.month)}
        <div class="facts">${costFact(c.cost)}<span class="fact">💱 ${esc(c.currency)}</span><span class="fact">🗣️ ${esc(c.language)}</span>${unescoFact(c)}${familyFact(c)}${lgbtqFact(c)}${advisoryFact(c)}</div>
        ${keyFacts(c)}
        <div class="itinerary">
          <div class="itinerary__title">${!days ? "No stops open to visitors" : cr.spareDays > 0 ? `Suggested ${days}-day stop` : `Suggested ${days}-day route`}</div>
          ${!days ? `<p class="muted u-small u-m0">Its places are closed to tourists.</p>` : ""}
          <div class="itinerary__bar"${days ? "" : " hidden"}>
            ${cr.itinerary
              .map(
                (s) =>
                  `<button class="itinerary__seg" data-css="flex:${s.days}" data-action="open-city" data-id="${s.city.id}" title="${esc(s.city.name)}: ${s.days} days" aria-label="${esc(s.city.name)}, ${s.days} days">${s.days}d</button>`
              )
              .join("")}
          </div>
          <ol class="itinerary__legend">
            ${cr.itinerary
              .map(
                (s, i) =>
                  `<li><i data-css="background:${SEG_COLORS[i]}"></i><button data-action="open-city" data-id="${s.city.id}">${esc(s.city.name)}</button><span class="muted">${s.days} ${s.days === 1 ? "day" : "days"}</span></li>`
              )
              .join("")}
          </ol>
          ${
            cr.pairWith
              ? `<div class="itinerary__pair">${
                  !days
                    ? `Spend your ${cr.spareDays} days in`
                    : cr.spareDays > 0
                    ? `Spend the other ${cr.spareDays} ${cr.spareDays === 1 ? "day" : "days"} in`
                    : "Got extra time? Pair it with"
                } ${esc(cr.pairWith.flag)} <a href="#" data-action="open-country" data-id="${cr.pairWith.id}">${esc(cr.pairWith.name)}</a>.</div>`
              : ""
          }
        </div>
        ${cr.cities.length > 1 ? `<details class="more">
          <summary>All ${cr.cities.length} places ranked</summary>
          <ul class="city-list">
            ${cr.cities
              .map(
                (s) => `
              <li class="city-row">
                <span class="score-chip">${s.score}</span>
                <button class="city-row__main" data-action="open-city" data-id="${s.city.id}">
                  <span class="city-row__name">${esc(s.city.name)} ${placeTags(s.city)}</span>
                  <span class="city-row__blurb">${s.city.area ? `${esc(s.city.area)} · ` : ""}${esc(s.city.blurb)}</span>
                </button>
                ${heart("city", s.city.id, s.city.name)}
              </li>`
              )
              .join("")}
          </ul>
        </details>` : ""}
        <div class="card__actions">
          <button class="btn btn--ghost btn--sm" data-action="save" data-kind="country" data-id="${c.id}">${state.saved.has(`country:${c.id}`) ? "♥ Saved" : `♡ Save ${KIND_LABELS[c.kind].toLowerCase()}`}</button>
          <button class="btn btn--ghost btn--sm" data-action="open-city" data-id="${cr.cities[0].city.id}">Details</button>
        </div>
      </article>`;
  }

  // ---------- Explore ----------
  function renderExplore() {
    const el = $("#view-explore");
    // Only rebuild the filter bar if it is missing, so typing keeps focus.
    if (!$("#explore-filters", el)) {
      el.innerHTML = `
        <p class="eyebrow">Browse everything</p>
        <h1 class="h1--sm">Explore regions, countries and cities</h1>
        <p class="muted">Filter by month, interest or cost, or search for a place you have in mind.</p>
        <div class="filters" id="explore-filters">
          <label>Search<span class="search-field"><input class="input" type="search" data-filter="q" placeholder="Places, countries or codes (US, FR)" value="${esc(state.explore.q)}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="search-suggest" autocomplete="off" /><button type="button" class="search-clear" data-action="clear-search" aria-label="Clear search" title="Clear search"${state.explore.q ? "" : " hidden"}>✕</button><ul class="search-suggest" id="search-suggest" role="listbox" aria-label="Suggestions" hidden></ul></span></label>
          <label>Region<select class="select" data-filter="region"><option value="">All regions</option>${index.regions
            .map((r) => `<option value="${r.id}">${esc(r.name)}</option>`)
            .join("")}</select></label>
          <label>Good in<select class="select" data-filter="month"><option value="0">Any month</option>${E.MONTHS_LONG.map(
            (m, i) => `<option value="${i + 1}">${m}</option>`
          ).join("")}</select></label>
          <label>Great for<select class="select" data-filter="interest"><option value="">Anything</option>${index.interests
            .map((i) => `<option value="${i.id}">${esc(i.icon)} ${esc(i.label)}</option>`)
            .join("")}</select></label>
          <label>Location type<select class="select" data-filter="kind"><option value="">All types</option>${Object.entries(KIND_PLURAL)
            .map(([k, v]) => `<option value="${k}">${v[0].toUpperCase() + v.slice(1)}</option>`)
            .join("")}<option value="micronation">Micronations</option></select></label>
          <label>Show only<select class="select" data-filter="only"><option value="">Any place</option><option value="market">🎄 Christmas Markets</option><option value="family">👨‍👩‍👧 Family Friendly</option><option value="festival">🎉 Festivals</option><option value="historic">🏛️ Historic Sites</option><option value="np">🏞️ National Parks</option><option value="pride">🏳️‍🌈 Pride</option></select></label>
          <label>Population<select class="select" data-filter="remote"><option value="">Any</option>${Object.entries(REMOTE_LABELS).map(([k, [, label]]) => `<option value="${k}">${label}</option>`).join("")}</select></label>
          <label>UNESCO sites<select class="select" data-filter="unesco"><option value="">Any</option><option value="wh">World Heritage</option>${unescoOption("geopark", "Global Geoparks")}${unescoOption("biosphere", "Biosphere Reserves")}</select></label>
          <label>LGBTQ+<select class="select" data-filter="lgbtq"><option value="">Any</option><option value="welcoming">🌈 Welcoming</option><option value="mixed">🌈 Mixed</option><option value="caution">⚠️ Caution</option></select></label>
          <label>Travel advisory<select class="select" data-filter="advisory"><option value="">Any</option><option value="no">✅ No Advisory</option><option value="reconsider">⚠️ Reconsider</option><option value="avoid">⛔️ Do Not Travel</option></select></label>
          <label>Max daily cost (USD)<select class="select" data-filter="cost">${[5, 4, 3, 2, 1]
            .map((c) => `<option value="${c}">${c === 5 ? "Any" : `Up to US$${{ 1: 70, 2: 120, 3: 180, 4: 280 }[c]} a day`}</option>`)
            .join("")}</select></label>
          <div class="filters__clear"><button type="button" class="btn btn--ghost btn--sm" data-action="clear-filters" id="clear-filters">Clear filters</button></div>
        </div>
        <div id="explore-results"></div>`;
      el.querySelector('[data-filter="region"]').value = state.explore.region;
      el.querySelector('[data-filter="kind"]').value = state.explore.kind;
      el.querySelector('[data-filter="month"]').value = state.explore.month;
      el.querySelector('[data-filter="interest"]').value = state.explore.interest;
      el.querySelector('[data-filter="cost"]').value = state.explore.cost;
      el.querySelector('[data-filter="only"]').value = state.explore.only;
      el.querySelector('[data-filter="unesco"]').value = state.explore.unesco;
      el.querySelector('[data-filter="remote"]').value = state.explore.remote;
      el.querySelector('[data-filter="lgbtq"]').value = state.explore.lgbtq;
      el.querySelector('[data-filter="advisory"]').value = state.explore.advisory;
    }
    // New filters or a new search start every region from its first few cards again.
    const filterKey = JSON.stringify(state.explore);
    if (filterKey !== state.exploreShownFor) {
      state.exploreShown.clear();
      state.exploreShownFor = filterKey;
    }
    // The button only does something when a filter differs from its default.
    const f = state.explore;
    $("#clear-filters", el).disabled = !(f.q || f.region || f.month || f.interest || f.cost !== 5 || f.kind || f.only || f.unesco || f.remote || f.lgbtq || f.advisory);
    $("#explore-results", el).innerHTML = exploreResultsHTML();
    clampTerritories($("#explore-results", el));
  }

  function exploreResultsHTML() {
    // A new search starts from each card's default again.
    if (state.explore.q !== state.searchToggledQ) {
      state.searchToggledQ = state.explore.q;
      state.searchToggled.clear();
    }
    const f = state.explore;
    const q = f.q.trim().toLowerCase();
    const interestQ = index.interests.find((i) => q && i.label.toLowerCase().includes(q));
    const counted = new Set();
    const kindTotals = {};
    // A search that exactly matches a destination's code or another name for it (US,
    // UK, UAE, FR) lists just those destinations.
    const qn = searchKey(q);
    const exact = new Set(qn ? index.countries.filter((c) => (c.code && c.code.toLowerCase() === qn) || c.aliases.some((a) => searchKey(a) === qn)) : []);
    const unlinked = [];
    const blocks = index.regions
      .filter((r) => !f.region || r.id === f.region)
      .map((r) => {
        // Cards list A to Z within each region.
        const countries = [...r.countries]
          .sort((a, b) => a.name.localeCompare(b.name))
          // Micronations are places, so that type keeps their host countries.
          .filter((c) => c.cost <= f.cost && (!f.kind || c.kind === f.kind || (f.kind === "micronation" && c.cities.some((x) => x.micronation))))
          .filter((c) => !exact.size || exact.has(c))
          .filter((c) => !f.lgbtq || (c.lgbtq && c.lgbtq.level === f.lgbtq))
          // "no" lists destinations without an advisory; "reconsider" and "avoid" match its level.
          .filter((c) => !f.advisory || (f.advisory === "no" ? !c.advisory : !!c.advisory && c.advisory.level === f.advisory))
          .map((c) => {
            const countryHit =
              !q ||
              exact.has(c) ||
              searchKey(c.name).includes(qn) ||
              (qn.length >= 4 && c.aliases.some((a) => searchKey(a).includes(qn))) ||
              r.name.toLowerCase().includes(q) ||
              (c.kind !== "country" && (c.status.toLowerCase().includes(q) || c.kind.includes(q)));
            // A match on the country's description stands in only when none of its places matches.
            const blurbHit = !countryHit && wordHit(c.blurb, qn);
            const matches = q && f.unesco !== "wh" ? factMatches(c, q) : [];
            const fests = festivalMatches(c, q, f.month);
            const keep = (city, all) => {
              // With Show only "Festivals", "Christmas Markets" or "Pride", the month picks events held then, not the best season.
              const events = f.only === "festival" || f.only === "pride" || f.only === "market";
              if (f.month && !events && !city.best.includes(f.month)) return false;
              if (f.interest && city.tags[f.interest] < 4) return false;
              if (f.unesco === "wh" && !city.unesco) return false;
              if (f.unesco === "geopark" && !city.geopark) return false;
              if (f.unesco === "biosphere" && !city.biosphere) return false;
              if (f.only === "family" && !city.family) return false;
              if (f.only === "np" && !city.nationalParks.length) return false;
              if (f.only === "historic" && !city.historicSites.length) return false;
              // With a "Good in" month, a festival must fall in that month.
              const kind = (x) => f.only === "festival" || (f.only === "pride" ? x.pride : x.market);
              if (events && !city.festivals.some((x) => kind(x) && (!f.month || x.months.includes(f.month)))) return false;
              if (f.remote && city.remote !== f.remote) return false;
              if (f.kind === "micronation" && !city.micronation) return false;
              if (!q || countryHit || all) return true;
              return (
                // Accents are ignored: "galapagos" finds Galápagos.
                searchKey(city.name).includes(qn) ||
                wordHit(city.name, qn) ||
                wordHit(city.blurb, qn) ||
                (city.isCapital && /\bcapitals?\b/.test(qn)) ||
                (city.area && searchKey(city.area).includes(qn)) ||
                city.metros.some((m) => m.name.toLowerCase().includes(q)) ||
                matches.some((m) => m.place === city) ||
                fests.some((m) => m.place === city) ||
                (city.micronation && (q.includes("micronation") || city.micronation.toLowerCase().includes(q))) ||
                (city.unesco && (q.includes("unesco") || q.includes("heritage") || city.unesco.toLowerCase().includes(q))) ||
                (city.geopark && (q.includes("geopark") || city.geopark.toLowerCase().includes(q))) ||
                (city.biosphere && (q.includes("biosphere") || city.biosphere.toLowerCase().includes(q))) ||
                (interestQ && city.tags[interestQ.id] >= 4)
              );
            };
            let cities = c.cities.concat(c.linked).filter((city) => keep(city, false));
            if (!cities.length && blurbHit) cities = c.cities.concat(c.linked).filter((city) => keep(city, true));
            // A "National", "UNESCO" or trail match stays only when it opens a place listed in these results.
            const kept = matches
              .filter((m) => m.untagged || !LINK_ONLY.test(`${m.label} ${m.detail || ""} ${m.system || ""}`) || (m.place && cities.includes(m.place)))
              // Festivals show only for places that pass the other filters.
              .concat(fests.filter((m) => cities.includes(m.place)));
            // Sites with no place nearby go to their own card, apart from the country cards.
            for (const m of kept) if (m.untagged) unlinked.push({ ...m, c });
            return { c, cities, matches: kept.filter((m) => !m.untagged) };
          })
          .filter((x) => x.cities.length || x.matches.length);
        for (const x of countries) for (const city of x.cities) counted.add(city.id);
        for (const x of countries) for (const m of x.matches) kindTotals[m.kind] = (kindTotals[m.kind] || 0) + 1;
        return { r, countries };
      })
      .filter((b) => b.countries.length);

    for (const m of unlinked) kindTotals[m.kind] = (kindTotals[m.kind] || 0) + 1;
    if (!blocks.length && !unlinked.length)
      return `<div class="empty"><div class="empty__icon">🔍</div><p>No places match those filters.</p><button class="btn btn--ghost" data-action="clear-filters">Clear filters</button></div>`;

    const total = counted.size;
    const head = `<p class="muted u-mt16">${E.num(total)} place${total === 1 ? "" : "s"} found${matchSummary(kindTotals)}</p>${unlinkedCard(unlinked)}`;
    if (f.kind === "territory") {
      // Territories are listed under the country they belong to.
      const bySov = new Map();
      for (const b of blocks) for (const x of b.countries) {
        const sov = x.c.sovereignCountry;
        if (!bySov.has(sov)) bySov.set(sov, []);
        bySov.get(sov).push(x);
      }
      for (const list of bySov.values()) list.sort((a, b) => a.c.name.localeCompare(b.c.name));
      return (
        head +
        [...bySov]
          .sort((a, b) => b[1].length - a[1].length || a[0].name.localeCompare(b[0].name))
          .map(
            ([sov, list]) => `
        <section class="region-block">
          <div class="region-block__head"><span class="region-block__icon" aria-hidden="true">${esc(sov.flag)}</span><h3 class="u-m0">${esc(sov.name)}</h3></div>
          <p class="muted">${list.length} ${list.length === 1 ? "territory" : "territories"}</p>
          ${regionCards(`sov-${sov.id}`, list)}
        </section>`
          )
          .join("")
      );
    }
    return (
      head +
      blocks
        .map(
          ({ r, countries }) => `
        <section class="region-block">
          <div class="region-block__head"><span class="region-block__icon" aria-hidden="true">${esc(r.icon)}</span><h3 class="u-m0">${esc(r.name)}</h3></div>
          <p class="muted">${esc(r.blurb)}</p>
          ${regionCards(r.id, countries)}
        </section>`
        )
        .join("")
    );
  }

  // "· 3 parks or trails · 88 national park system sites"
  function matchSummary(t) {
    const n = (k) => t[k] || 0;
    const parts = [];
    const facts = n("park");
    if (facts) parts.push(`${facts} matching ${facts === 1 ? "park or trail" : "parks or trails"}`);
    if (n("site")) parts.push(`${n("site")} national park system ${n("site") === 1 ? "site" : "sites"}`);
    if (n("festival")) parts.push(`${n("festival")} ${n("festival") === 1 ? "festival" : "festivals"}`);
    if (n("pride")) parts.push(`${n("pride")} Pride ${n("pride") === 1 ? "event" : "events"}`);
    if (n("market")) parts.push(`${n("market")} Christmas ${n("market") === 1 ? "market" : "markets"}`);
    return parts.map((x) => ` · ${x}`).join("");
  }

  // Parks and sites that match the search but have no place in the app nearby, in one
  // card of their own: name, country, and the state or province.
  function unlinkedCard(list) {
    if (!list.length) return "";
    const q = state.explore.q.trim().toLowerCase();
    // Each site links to its nearest place, however far, with the distance.
    const nearest = (m) => {
      const n = index.nearestForSite[m.label];
      return n
        ? `<span class="unlinked__near">Nearest place: <button class="linkish" data-action="open-city" data-id="${n.city.id}">${esc(n.city.name)}</button> · ${E.fmtDistance(n.km)}</span>`
        : "";
    };
    const item = (m) =>
      `<li><span class="unlinked__name">${highlight(m.label, q)}</span> <span class="search-matches__detail">${esc(m.c.flag)} ${esc(m.c.name)} · ${esc(m.detail.replace(/ · no place in the app( nearby| links to it yet)$/, ""))}</span>${nearest(m)}</li>`;
    const first = list.slice(0, MATCHES_SHOWN).map(item).join("");
    const rest = list.slice(MATCHES_SHOWN);
    return `<article class="card unlinked" aria-label="Sites with no place nearby">
        <div class="card__head"><span class="card__flag" aria-hidden="true">📍</span><div class="card__title"><h3>No place nearby</h3><div class="card__meta">${list.length} matching ${list.length === 1 ? "site has" : "sites have"} no Trip Finder place within about 1.5 hours. The nearest one is linked.</div></div></div>
        <ul class="unlinked__list">${first}</ul>${
          rest.length ? `<details class="more"><summary>Show ${rest.length} more</summary><ul class="unlinked__list">${rest.map(item).join("")}</ul></details>` : ""
        }
      </article>`;
  }

  // Parks and trails whose names contain the search text.
  // Each match links to the place that holds it when there is one (Yellowstone, Banff).
  // Anything named or designated "National" (parks, seashores, memorials, every US National
  // Park System unit), anything named "UNESCO", and trails
  // (treks, tracks, ways, paths, walks) show in search only with a linked place.
  // Festival search. A festival's name matches from three letters ("carnival", "holi",
  // "oktoberfest"). Words such as "festival" or "holiday" list every festival, and a
  // month in the search ("festivals in july") or the "Good in" filter narrows them.
  const FESTIVAL_WORDS = /\b(festivals?|festivities|holidays?|celebrations?|fiestas?)\b/;
  // "pride", "gay", "queer" or "lgbtq" lists every Pride event, with the same month narrowing.
  const PRIDE_WORDS = /\b(pride|gay|queer|lgbt\w*)/;
  // "christmas markets", "xmas market", "advent market" or "christkindl" lists every Christmas market.
  const MARKET_WORDS = /\b(christmas|xmas|advent|holiday|winter)\s+markets?\b|\bchristkind/;
  function festivalMatches(c, q, month) {
    const qn = searchKey(q);
    if (qn.length < 3) return [];
    const market = MARKET_WORDS.test(qn);
    const pride = !market && PRIDE_WORDS.test(qn);
    const general = !pride && !market && FESTIVAL_WORDS.test(qn);
    const named = E.MONTHS_LONG.findIndex((m) => new RegExp(`\\b${m.toLowerCase()}\\b`).test(qn)) + 1;
    const want = named || month || 0;
    const out = [];
    for (const place of c.cities.concat(c.linked)) {
      for (const fest of place.festivals) {
        if (want && !fest.months.includes(want)) continue;
        if (market ? !fest.market : pride ? !fest.pride : !general && !searchKey(fest.name).includes(qn)) continue;
        out.push({
          kind: fest.pride ? "pride" : fest.market ? "market" : "festival",
          label: `${fest.pride ? "🏳️‍🌈" : fest.market ? "🎄" : "🎉"} ${fest.name}`,
          detail: `${place.name} · ${festivalWhen(fest)}`,
          place,
        });
      }
    }
    return out;
  }

  const LINK_ONLY = /\bnational\b|\bunesco\b|\b(trails?|tracks?|treks?|way|camino|path|route|walk|circuit)\b/i;
  function factMatches(c, q) {
    if (q.length < 3) return [];
    if (!c.facts) return siteMatches(c, q);
    const out = [];
    const findPlace = (label) => {
      const l = label.toLowerCase();
      return (
        c.cities.find((x) => x.unesco && x.unesco.toLowerCase() === l) ||
        c.cities.find((x) => x.name.length >= 4 && l.includes(x.name.toLowerCase().split(/ & |, | \(/)[0]))
      );
    };
    for (const park of c.facts.parks) {
      if (c.id === "ca" && HIDDEN_CA_PARKS.test(park)) continue;
      if (!park.toLowerCase().includes(q)) continue;
      const place = findPlace(park) || c.cities.find((x) => x.nationalParks.includes(park));
      // A national park with no place in the app still answers a search for its name.
      if (!place && /National Park/i.test(park)) {
        if (ownName(park).includes(q)) out.push({ kind: "park", label: park, detail: "no place in the app links to it yet", place: null, untagged: true });
      } else out.push({ kind: "park", label: park, place });
    }
    // A site already listed under parks and trails is not repeated.
    const seen = new Set(out.map((m) => m.label.toLowerCase()));
    return out.concat(siteMatches(c, q).filter((m) => !seen.has(m.label.toLowerCase())));
  }

  // US National Park System and Parks Canada sites.
  // A search matches a site's name, or (from four letters) its designation or system,
  // so "national monument" or "parks canada" list every matching site.
  // Parks Canada national parks, park reserves and national historic sites stay in
  // the data (they still label places with NATIONAL PARK) but are not search results.
  const HIDDEN_CA_SITES = /^National (Park|Park Reserve|Historic Site)$/;
  const HIDDEN_CA_PARKS = /National (Park|Park Reserve|Historic Site)\b/;
  const UNTAGGED_PARK = /^(National (Park( Reserve| and Preserve)?|Monument|Preserve|Reserve|Recreation Area|Seashore|Lakeshore)|Biosphere Reserve|Natural Monument)$/;
  // Historic sites with no place nearby also answer a search for their name.
  const UNTAGGED_HISTORIC = /^(National (Historic Site|Historical Park|Memorial|Battlefield( Park| Site)?|Military Park)|International Historic Site)$/;
  // A park's own name without its designation, so "national park" alone does not list
  // every unlinked park: "Big Bend National Park" -> "big bend".
  const ownName = (name) =>
    name
      .replace(/\b(Marine )?National (Park|Monument|Preserve|Reserve|Historical Reserve|Recreation Area|Seashore|Lakeshore)\b( Reserve| and Preserve| and Historic Shrine)?/i, "")
      .replace(/\b(International|National) (Historic Site|Historical Park|Memorial|Battlefield( Park| Site)?|Military Park)\b/i, "")
      .replace(/\b(Biosphere Reserve|Natural Monument)$/i, "")
      .trim()
      .toLowerCase();
  function siteMatches(c, q) {
    const out = [];
    for (const site of c.sites) {
      const byName = site.name.toLowerCase().includes(q);
      // A park can open a place in another destination, such as a US park in the US Virgin Islands.
      const place = E.placeForSite(c, site) || index.cities.find((x) => x.nationalParks.includes(site.name) || x.historicSites.includes(site.name)) || null;
      // A national park with no place in the app still answers a search for its name.
      if (!place && (UNTAGGED_PARK.test(site.type) || UNTAGGED_HISTORIC.test(site.type))) {
        if (ownName(site.name).includes(q)) out.push({ kind: "site", system: site.system, label: site.name, detail: `${site.area} · no place in the app nearby`, place: null, untagged: true });
        continue;
      }
      if (c.id === "ca" && HIDDEN_CA_SITES.test(site.type)) continue;
      const byKind = q.length >= 4 && `${site.type} ${site.system}`.toLowerCase().includes(q);
      if (byName || byKind) out.push({ kind: "site", system: site.system, label: site.name, detail: site.name.includes(site.type) ? site.area : `${site.type} · ${site.area}`, place });
    }
    return out;
  }


  function highlight(text, q) {
    const i = text.toLowerCase().indexOf(q);
    if (!q || i < 0) return esc(text);
    return `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
  }

  const MATCHES_SHOWN = 8;
  function matchItem(m, q) {
    return `<li>${
      m.place
        ? `<button class="linkish" data-action="open-city" data-id="${m.place.id}">${highlight(m.label, q)}</button>`
        : `<span>${highlight(m.label, q)}</span>`
    }${m.detail ? ` <span class="search-matches__detail">${esc(m.detail)}</span>` : ""}</li>`;
  }

  function matchBlock(matches, q = state.explore.q.trim().toLowerCase()) {
    if (!matches.length) return "";
    const first = matches.slice(0, MATCHES_SHOWN).map((m) => matchItem(m, q)).join("");
    const rest = matches.slice(MATCHES_SHOWN);
    return `<div class="search-matches" aria-label="Search matches"><ul>${first}</ul>${
      rest.length
        ? `<details class="more"><summary>Show ${rest.length} more</summary><ul>${rest.map((m) => matchItem(m, q)).join("")}</ul></details>`
        : ""
    }</div>`;
  }

  // A shared site listed under another country names the country that holds it.
  function exploreRow(city, home, showArea = false) {
    const shared = home && city.country !== home ? `${esc(city.country.flag)} Shared with ${esc(city.country.name)} · ` : "";
    const where = showArea && city.area && city.country === home ? `${esc(city.area)} · ` : "";
    return `
            <li class="city-row">
              <button class="city-row__main" data-action="open-city" data-id="${city.id}">
                <span class="city-row__name">${esc(city.name)} ${placeTags(city)}</span>
                <span class="city-row__blurb">${shared}${where}${esc(topStrengths(city).join(" · ") || city.blurb)}</span>
              </button>
              ${heart("city", city.id, city.name)}
            </li>`;
  }

  // "Also in" shows five places, then five more per click up to twenty, then all.
  const ALSO_STEP = 5;
  const ALSO_CAP = 20;
  function alsoMoreLabel(shown, left) {
    return shown >= ALSO_CAP ? `Show all (${left} more)` : `Show ${Math.min(ALSO_STEP, left)} more`;
  }

  // Links between destinations: a territory's sovereign country, a country's overseas
  // territories, where to visit a day-trip microstate from, and nearby microstates.
  function relationsLine(c) {
    const link = (o) => `<button class="linkish" data-action="explore-goto" data-name="${esc(o.name)}">${esc(o.flag)} ${esc(o.name)}</button>`;
    const lines = [];
    if (c.sovereignCountry) lines.push(`Part of ${link(c.sovereignCountry)}`);
    if (c.territories.length)
      lines.push(`Overseas territories: <span class="terr-list">${c.territories.map((t) => `<span class="terr-item">${link(t)}</span>`).join("")}</span>`);
    if (c.visitFrom) lines.push(`Best visited as a day trip from ${esc(c.visitFrom)}`);
    if (c.nearbyMicrostates.length) lines.push(`Nearby microstates: ${c.nearbyMicrostates.map(link).join(", ")}`);
    return lines.length ? `<div class="relations">${lines.map((l) => `<div>${l}</div>`).join("")}</div>` : "";
  }

  // Search text without accents, dots or case: "U.S." -> "us", "España" -> "espana".
  const searchKey = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\./g, "").trim().toLowerCase();
  // British and American spellings match each other: "snorkeling" finds "snorkelling".
  const fold = (t) => t.replace(/([aeiou])ll(ing|ed|er)/g, "$1l$2").replace(/\b(col|harb|flav|hon|neighb)our/g, "$1or").replace(/(cent|theat|met)re\b/g, "$1er");
  // Words that mean the same thing to a visitor, so "wine" also finds vineyards.
  const SYNONYMS = { wine: ["vineyard", "winery", "wineries"], wines: ["vineyard", "winery", "wineries"] };
  // A search of four or more letters may also end a compound word whose first part has
  // four or more letters, apart from a plural or "-ing": "forest" finds "rainforest" and
  // "surf" finds "kitesurfing", but "art" does not find "quarter" and "holi" skips "Catholic".
  function hitOne(t, qn) {
    let i = t.indexOf(qn);
    while (i !== -1) {
      if (i === 0 || !/[a-z0-9]/.test(t[i - 1])) return true;
      const start = t.slice(0, i).search(/[a-z0-9]*$/);
      const rest = t.slice(i + qn.length).match(/^[a-z0-9]*/)[0];
      if (qn.length >= 4 && i - start >= 4 && /^(s|es|ing|ers?)?$/.test(rest)) return true;
      i = t.indexOf(qn, i + 1);
    }
    return false;
  }
  const wordHit = (text, qn) => {
    const t = fold(searchKey(text));
    const q = fold(qn);
    // "penguins" finds "penguin", as "penguin" finds "penguins".
    const single = q.length > 4 && /s$/.test(q) && !/ss$/.test(q) ? q.replace(/ies$/, "y").replace(/(ch|sh|x|z)es$/, "$1").replace(/([^s])s$/, "$1") : null;
    const forms = [q, ...(single && single !== q ? [single] : []), ...(SYNONYMS[q] || [])];
    return forms.some((f) => hitOne(t, f));
  };

  // Each Explore region shows its first few country cards, then more per click:
  // 6 then 3 more on desktop, 3 then 3 more on phones.
  const narrow = () => window.matchMedia && window.matchMedia("(max-width: 860px)").matches;
  const cardsFirst = () => (narrow() ? 3 : 6);
  const cardsStep = () => 3;
  function regionCards(key, list) {
    const shown = Math.min(list.length, state.exploreShown.get(key) || cardsFirst());
    const left = list.length - shown;
    return `<div class="cards">${list
      .slice(0, shown)
      .map(({ c, cities, matches }) => exploreCountryCard(c, cities, matches))
      .join("")}</div>${
      left > 0
        ? `<button class="btn btn--ghost region-more" data-action="region-more" data-key="${key}" data-shown="${shown}">Show ${Math.min(cardsStep(), left)} more <span class="muted">(${left} left)</span></button>`
        : ""
    }`;
  }

  // Explore shows each country card with its places collapsed behind this toggle.
  function placesToggle(c, n, open, searching = false) {
    return `<button class="places-toggle" data-action="toggle-places" data-id="${c.id}" data-search="${searching}" aria-expanded="${open}">${placesLabel(n, open)}</button>`;
  }
  const placesLabel = (n, open) => `${open ? "Hide" : "Show"} ${n} ${n === 1 ? "place" : "places"} <span aria-hidden="true">${open ? "▴" : "▾"}</span>`;

  // Overseas territory lists show two lines, then reveal 5 more per click.
  const TERR_STEP = 5;
  function clampTerritories(root) {
    for (const list of root.querySelectorAll(".terr-list")) {
      const items = [...list.querySelectorAll(".terr-item")];
      if (items.length < 2) continue;
      // Rows are the distinct top edges of the label line and each item.
      const rowOf = (el) => Math.round(el.getBoundingClientRect().top);
      // Item and button edges can differ by a few pixels on the same row.
      const rows = [];
      for (const top of items.map(rowOf)) if (!rows.some((y) => Math.abs(y - top) < 8)) rows.push(top);
      if (rows.length <= 2) continue;
      const limit = rows[1] + 8;
      for (const el of items) if (rowOf(el) > limit) el.hidden = true;
      list.insertAdjacentHTML("beforeend", `<button class="linkish terr-more" data-action="terr-more"></button>`);
      const btn = list.lastElementChild;
      btn.textContent = terrMoreLabel(list);
      // Hide one more item at a time until the button also fits on the second row.
      let visible = items.filter((x) => !x.hidden);
      while (visible.length > 1 && rowOf(btn) > limit) {
        visible.pop().hidden = true;
        btn.textContent = terrMoreLabel(list);
        visible = items.filter((x) => !x.hidden);
      }
    }
  }
  function terrMoreLabel(list) {
    const left = list.querySelectorAll(".terr-item[hidden]").length;
    return `Show ${Math.min(TERR_STEP, left)} more`;
  }

  // Countries with more than this many places in the results are grouped by their
  // states, provinces, cantons, departments or prefectures.
  const GROUP_OVER = 5;
  function exploreCountryCard(c, cities, matches = [], collapsible = true) {
    const byArea = cities.length > GROUP_OVER && cities.some((x) => x.area && x.country === c);
    const SHARED = "Shared with other countries";
    const groupOf = (x) => (x.country === c ? x.area || "Other places" : SHARED);
    // Own subdivisions alphabetically (or in a country's official order), then "Other
    // places", then shared sites.
    const fixed = AREA_ORDER[c.id] || [];
    const rank = (g) => (fixed.includes(g) ? fixed.indexOf(g) : fixed.length);
    const order = (a, b) => {
      const w = (g) => (g === SHARED ? 2 : g === "Other places" ? 1 : 0);
      return w(a) - w(b) || rank(a) - rank(b) || a.localeCompare(b);
    };
    // A search that keeps only some of a country's places shows them without another click.
    const searching = !!searchKey(state.explore.q || "");
    const auto = searching && (cities.length < c.cities.length + c.linked.length || cities.length <= 3);
    const open = !collapsible || (searching ? auto !== state.searchToggled.has(c.id) : state.exploreOpen.has(c.id));
    let list;
    if (byArea) {
      const groups = new Map();
      for (const city of [...cities].sort((a, b) => order(groupOf(a), groupOf(b)))) {
        const g = groupOf(city);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(city);
      }
      list = `<p class="area-summary">${
        cities.filter((x) => x.country === c).length === c.cities.length && AREA_SUMMARY[c.id]
          ? `Places in ${AREA_SUMMARY[c.id]}`
          : `Places in ${new Set(cities.filter((x) => x.country === c && x.area).map((x) => x.area)).size} of ${new Set(c.cities.map((x) => x.area).filter(Boolean)).size} ${esc(AREA_NOUN[c.id] || c.areaTerm || "areas")}`
      }</p>
        <div class="area-groups">${[...groups]
          .map(
            ([area, list]) => `<section class="area-group"><h4>${esc(area)}</h4><ul class="city-list">${list.map((x) => exploreRow(x, c)).join("")}</ul></section>`
          )
          .join("")}</div>`;
    } else {
      list = `<ul class="city-list">${cities.map((x) => exploreRow(x, c, true)).join("")}</ul>`;
    }
    return `
      <article class="card${byArea && open ? " card--wide" : ""}" data-country="${c.id}"${byArea ? " data-wide" : ""}>
        <div class="card__head">
          <span class="card__flag" aria-hidden="true">${esc(c.flag)}</span>
          <div class="card__title"><h3>${esc(c.name)}</h3><div class="card__meta">${kindTag(c)}${c.kind === "territory" || c.kind === "micronation" ? `${esc(c.status)} · ` : ""}Best: ${esc(E.formatMonths(c.best))}</div></div>
          ${heart("country", c.id, c.name)}
        </div>
        <p class="card__blurb">${esc(c.blurb)}</p>
        ${monthStrip(c.best, state.explore.month)}
        <div class="facts">${costFact(c.cost)}<span class="fact">💱 ${esc(c.currency)}</span>${lgbtqFact(c)}${advisoryFact(c)}</div>
        ${relationsLine(c)}
        ${matchBlock(matches)}
        ${keyFacts(c)}
        ${cities.length ? (collapsible ? `${placesToggle(c, cities.length, open, searching)}<div class="places"${open ? "" : " hidden"}>${list}</div>` : list) : ""}
      </article>`;
  }

  // ---------- Shortlist ----------
  function renderShortlist() {
    const el = $("#view-shortlist");
    const cities = [...state.saved].filter((k) => k.startsWith("city:")).map(lookupSaved).filter(Boolean);
    const countries = [...state.saved].filter((k) => k.startsWith("country:")).map(lookupSaved).filter(Boolean);
    if (!cities.length && !countries.length) {
      el.innerHTML = `
        <div class="empty">
          <div class="empty__icon">♡</div>
          <h1 class="h1--sm">Your shortlist is empty</h1>
          <p>Tap the heart on any country or city to save it here and compare side by side.</p>
          <div class="row u-center">
            <button class="btn btn--primary" data-nav="plan">Find matches</button>
            <button class="btn btn--ghost" data-nav="explore">Browse places</button>
          </div>
        </div>`;
      return;
    }
    const scoreOf = (city) => {
      if (!state.results) return null;
      const r = state.results.cities.find((x) => x.city === city);
      return r ? r.score : null;
    };
    const month = state.prefs.month;
    const sortedCities = [...cities].sort((a, b) => (scoreOf(b) ?? 0) - (scoreOf(a) ?? 0));
    el.innerHTML = `
      <div class="results-head">
        <div>
          <p class="eyebrow">Shortlist</p>
          <h1 class="h1--sm">Compare your favourites</h1>
          <p class="muted">${state.results ? "Match scores reflect your latest answers." : "Answer the quiz to add match scores."}</p>
        </div>
        <div class="shortlist-actions">
          <div class="export-group" role="group" aria-label="Export shortlist">
            <span class="export-group__label">Export</span>
            <button class="btn btn--ghost btn--sm" data-action="export-shortlist" data-format="csv">CSV</button>
            <button class="btn btn--ghost btn--sm" data-action="export-shortlist" data-format="json">JSON</button>
            <button class="btn btn--ghost btn--sm" data-action="export-shortlist" data-format="txt">TXT</button>
          </div>
          <button class="btn btn--ghost btn--sm" data-action="clear-saved">Clear shortlist</button>
        </div>
      </div>
      ${
        sortedCities.length
          ? `<div class="compare-wrap"><table class="compare">
        <thead><tr><th>Place</th>${state.results ? "<th>Match</th>" : ""}<th>Best time</th><th>${month ? `${E.MONTHS[month - 1]} high` : "Typical high"}</th><th>${month ? `${E.MONTHS[month - 1]} low` : "Typical low"}</th><th>Daily cost (USD)</th><th>Great for</th><th><span class="sr-only">Remove</span></th></tr></thead>
        <tbody>${sortedCities
          .map((city) => {
            const t = E.tempFor(city, month);
            const lo = E.lowFor(city, month);
            const s = scoreOf(city);
            return `<tr>
              <td><button class="city-row__main" data-action="open-city" data-id="${city.id}"><span class="city-row__name">${esc(city.name)} ${placeTags(city)}</span><span class="city-row__blurb">${esc(city.country.flag)} ${placeWhere(city)}</span></button></td>
              ${state.results ? `<td data-label="Match">${s === null ? "–" : `${s}%`}</td>` : ""}
              <td data-label="Best time">${E.formatMonths(city.best).split(", ").map((r) => `<span class="nowrap">${esc(r)}</span>`).join(", ")}${month ? (city.best.includes(month) ? " ✓" : "") : ""}</td>
              <td data-label="${month ? `${E.MONTHS[month - 1]} high` : "Typical high"}">${E.fmtTemp(t)}</td>
              <td data-label="${month ? `${E.MONTHS[month - 1]} low` : "Typical low"}">${lo === null ? "–" : E.fmtTemp(lo)}</td>
              <td data-label="Daily cost (USD)">${E.COST_DAILY[city.country.cost].replace("–", "–\u2060")}</td>
              <td data-label="Great for">${esc(topStrengths(city).join(", ") || "All-rounder")}</td>
              <td>${heart("city", city.id, city.name)}</td>
            </tr>`;
          })
          .join("")}</tbody></table></div>`
          : ""
      }
      ${
        countries.length
          ? `<div class="section"><h3>Saved countries</h3><div class="cards">${countries.map((c) => exploreCountryCard(c, c.cities)).join("")}</div></div>`
          : ""
      }`;
  }

  // ---------- Detail dialog ----------
  function openCity(id) {
    const city = index.cityById[id];
    if (!city) return;
    const res = state.results ? state.results.cities.find((r) => r.city === city) : null;
    const month = state.prefs.month;
    const temps = city.temps || city.country.temps;
    const tMin = Math.min(...temps, 0);
    const tMax = Math.max(...temps);
    const liked = (t) => (state.prefs.interests[t] || 0) > 0;
    // Other places in the same country, nearest first; the first five show, the rest
    // sit behind a "Show more" toggle.
    const others = E.nearestPlaces(city, city.country.cities.concat(city.country.linked));
    const alsoChip = ({ city: o, km }, i) =>
      `<button class="chip" data-action="open-city" data-id="${o.id}"${i >= ALSO_STEP ? " hidden" : ""}>${esc(o.name)}${km !== null ? ` <span class="chip__dist">${E.fmtDistance(km)}</span>` : ""}</button>`;
    // "View on map" offers Apple Maps, Google Maps and OpenStreetMap. Apple Maps and
    // Google Maps search the place's name; OpenStreetMap pins its coordinates.
    const [lat, lon] = city.ll || [city.country.lat, city.country.lon];
    const label = `${city.name}, ${city.country.name}`;
    const maps = [
      ["Apple Maps", `https://maps.apple.com/?q=${encodeURIComponent(label)}`],
      ["Google Maps", `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label)}`],
      ["OpenStreetMap", `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=11/${lat}/${lon}`],
    ];
    $("#detail-body").innerHTML = `
      <button class="icon-btn detail__close" data-action="close-detail" aria-label="Close">✕</button>
      <div class="detail__hero">
        <span class="card__flag" aria-hidden="true">${esc(city.country.flag)}</span>
        <div class="u-grow">
          <h2 id="detail-title" class="u-m0">${esc(city.name)}</h2>
          <div class="card__meta">${city.area ? `${esc(city.area)} · ` : ""}${sameAsCountry(city) ? "" : `${esc(city.country.name)} · `}${esc(city.region.name)}${city.country.kind === "country" ? "" : `<br />${kindTag(city.country)}${esc(city.country.status)}`}</div>
        </div>
        ${res ? ring(res.score, "ring--lg") : ""}
      </div>
      <p class="u-m0">${esc(city.blurb)} <span class="muted">${esc(city.country.blurb)}</span></p>
      ${
        res
          ? `<ul class="reasons">${res.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}${res.warnings.map((x) => `<li class="warn">${esc(x)}</li>`).join("")}</ul>`
          : ""
      }
      ${
        city.unesco
          ? `<p class="unesco-line"><span class="unesco">WORLD HERITAGE</span> <b>${esc(city.unesco)}</b></p>`
          : ""
      }
      ${city.remote ? `<p class="unesco-line"><span class="ptag ptag--${city.remote}">${REMOTE_LABELS[city.remote][0]}</span> ${REMOTE_LABELS[city.remote][2]}</p>` : ""}
      ${city.geopark ? `<p class="unesco-line"><span class="ptag ptag--geopark">GEOPARK</span> <b>${esc(city.geopark)}</b></p>` : ""}
      ${city.biosphere ? `<p class="unesco-line"><span class="ptag ptag--biosphere">BIOSPHERE</span> <b>${esc(city.biosphere)}</b></p>` : ""}
      ${city.micronation ? `<p class="unesco-line"><span class="ptag ptag--micronation">MICRONATION</span> ${esc(city.micronation)}</p>` : ""}
      ${city.festivals
        .map((f) => `<p class="unesco-line"><span class="ptag ptag--festival">${f.pride ? "PRIDE" : f.market ? "CHRISTMAS MARKET" : "FESTIVAL"}</span> <b>${esc(f.name)}</b> <span class="muted">${esc(festivalWhen(f))} · ${esc(f.note)}</span></p>`)
        .join("")}
      ${city.alsoIn.length ? `<p class="unesco-line">🌍 Shared site, also listed under ${city.alsoIn.map((o) => `${esc(o.flag)} ${esc(o.name)}`).join(", ")}</p>` : ""}
      ${city.nationalParks.length ? `<p class="unesco-line"><span class="npark">NATIONAL PARK</span> ${esc(city.nationalParks.join(", "))}</p>` : ""}
      ${city.historicSites.length ? `<p class="unesco-line"><span class="ptag ptag--historic">HISTORIC SITE</span> ${esc(city.historicSites.join(", "))}</p>` : ""}
      ${city.family ? `<p class="unesco-line"><span class="family">FAMILY</span> Family friendly: <b>${esc(city.family)}</b></p>` : ""}
      ${city.metros
        .map(
          (m) =>
            `<p class="unesco-line">🏙️ ${
              METRO_SCOPE[m.country](m.rank)
            }: <b>${esc(m.name)}</b> (${
              m.population >= 1e6 ? `${(m.population / 1e6).toLocaleString(E.UNITS.locale, { maximumFractionDigits: 1 })} million` : E.num(Math.round(m.population / 1000) * 1000)
            } people)</p>`
        )
        .join("")}
      ${
        city.country.advisory
          ? `<div class="lgbtq-note lgbtq-note--caution advisory-note--${city.country.advisory.level}">
              <b>${city.country.advisory.level === "avoid" ? "⛔" : "⚠️"} ${ADVISORY_LABELS[city.country.advisory.level]}.</b> ${esc(city.country.advisory.note)}
              <span class="muted">Advisories change quickly. Check your government's current travel advice before planning anything.</span>
            </div>`
          : ""
      }
      ${
        city.country.lgbtq
          ? `<div class="lgbtq-note lgbtq-note--${city.country.lgbtq.level}">
              <b>${city.country.lgbtq.level === "caution" ? "⚠️" : "🏳️‍🌈"} ${LGBTQ_LABELS[city.country.lgbtq.level]}.</b> ${esc(city.country.lgbtq.note)}
              <span class="muted">Laws change, so check <a href="https://ilga.org/" target="_blank" rel="noopener">ILGA World</a>, <a href="https://www.equaldex.com/" target="_blank" rel="noopener">Equaldex</a> and your government's travel advice before you go.</span>
            </div>`
          : ""
      }
      <div class="facts">
        ${costFact(city.country.cost)}
        ${city.country.advisory && city.country.advisory.level === "avoid" ? "" : `<span class="fact">👥 ${POP_LABELS[city.pop]}</span>`}
        <span class="fact">💱 ${esc(city.country.currency)}</span>
        <span class="fact">🗣️ ${esc(city.country.language)}</span>
      </div>
      ${city.country.facts ? `<div><h3>About ${esc(city.country.name)}</h3>${keyFacts(city.country)}</div>` : ""}
      <div>
        <h3>What it's great for</h3>
        <div class="tagbars">
          ${E.TAG_ORDER.map(
            (t) =>
              `<span>${esc(interestLabel[t].icon)} ${esc(interestLabel[t].label)}</span><div class="tagbar ${liked(t) ? "is-liked" : ""}" role="img" aria-label="${city.tags[t]} out of 5"><span data-css="width:${city.tags[t] * 20}%"></span></div>`
          ).join("")}
        </div>
      </div>
      <div>
        <h3>Weather and best time</h3>
        <div class="temps" role="img" aria-label="Average daily highs by month. Best months: ${esc(E.formatMonths(city.best))}">
          ${temps
            .map((t, i) => {
              const h = 12 + ((t - tMin) / (tMax - tMin || 1)) * 70;
              return `<div class="temps__col ${city.best.includes(i + 1) ? "is-best" : ""} ${month === i + 1 ? "is-sel" : ""}" title="${E.MONTHS_LONG[i]}: ${E.fmtTemp(t)}">
                <span class="temps__val">${E.tempValue(t)}°<span class="u">${E.UNITS.temp === "F" ? "F" : "C"}</span></span><div class="temps__bar" data-css="height:${h}%"></div><span class="temps__m">${E.MONTHS[i][0]}</span></div>`;
            })
            .join("")}
        </div>
        <div class="legend u-mt8">
          <span><i class="swatch--best"></i>Best months (${esc(E.formatMonths(city.best))})</span>
          ${month ? `<span><i class="swatch--yours"></i>Your month</span>` : ""}
          <span>Average daily high in °${E.UNITS.temp === "F" ? "F" : "C"}</span>
        </div>
      </div>
      ${
        others.length
          ? `<div class="also-in"><h3>Also in ${esc(city.country.name)}</h3>${city.ll ? `<p class="also-in__note">Nearest first</p>` : ""}<div class="chips">${others.map(alsoChip).join("")}</div>${
              others.length > ALSO_STEP
                ? `<button class="linkish also-in__more" data-action="also-more">${alsoMoreLabel(ALSO_STEP, others.length - ALSO_STEP)}</button>`
                : ""
            }</div>`
          : ""
      }
      <div class="row">
        <button class="btn btn--primary" data-action="save" data-kind="city" data-id="${city.id}">${state.saved.has(`city:${city.id}`) ? "♥ Saved" : "♡ Save to shortlist"}</button>
        <details class="map-menu">
          <summary class="btn btn--ghost">View on map <span aria-hidden="true">▾</span></summary>
          <div class="map-menu__list" role="list">${maps
            .map(([name, url]) => `<a role="listitem" href="${url}" target="_blank" rel="noopener">${name} <span aria-hidden="true">↗</span></a>`)
            .join("")}</div>
        </details>
      </div>`;
    const dlg = $("#detail");
    if (!dlg.open) {
      if (typeof dlg.showModal === "function") dlg.showModal();
      else dlg.setAttribute("open", "");
    }
    $("#detail-body").scrollTop = 0;
    dlg.scrollTop = 0;
    if (PATHS && location.pathname !== `/place/${city.id}/`) {
      const depth = ((history.state && history.state.depth) || 0) + 1;
      history.pushState({ place: city.id, depth }, "", `/place/${city.id}/`);
    }
    document.title = SITE_TITLE;
  }

  // "Heard and McDonald Islands" in "Heard Island and McDonald Islands" is the same name.
  function sameName(a, b) {
    const k = (s) => searchKey(s).replace(/\b(the|island|islands|and|&)\b/g, "").replace(/[^a-z0-9]/g, "");
    return k(a) === k(b);
  }
  const sameAsCountry = (city) => sameName(city.name, city.country.name);

  function closeDetail() {
    const dlg = $("#detail");
    if (typeof dlg.close === "function") dlg.close();
    else dlg.removeAttribute("open");
  }

  // ---------- Actions ----------
  function toggleSaved(kind, id) {
    const key = `${kind}:${id}`;
    const item = lookupSaved(key);
    if (!item) return;
    if (state.saved.has(key)) {
      state.saved.delete(key);
      toast(`Removed ${item.name} from your shortlist`);
    } else {
      state.saved.add(key);
      toast(`Saved ${item.name} to your shortlist`);
    }
    persist();
    render();
    if ($("#detail").open && kind === "city") openCity(id);
  }

  function surprise() {
    let pool;
    if (state.results && state.results.cities.length) pool = state.results.cities.slice(0, 10).map((r) => r.city);
    else pool = index.cities;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    openCity(pick.id);
  }

  function shareUrl() {
    // When hosted inside a viewer frame, a meta tag names the public page URL.
    const meta = document.querySelector('meta[name="wtt:share-base"]');
    const base = meta ? meta.content : `${location.origin}${location.pathname}`;
    return `${base}#${E.encodePrefs(state.prefs, index)}`;
  }

  function share() {
    const url = shareUrl();
    const box = $("#share-box");
    if (box) {
      box.hidden = false;
      const input = $("#share-url");
      input.value = url;
      input.focus();
      input.select();
    }
    // Clipboard writes must start inside the click handler.
    try {
      navigator.clipboard
        .writeText(url)
        .then(() => toast("Link copied. Anyone with it sees these results."))
        .catch(() => toast("Select the link below and copy it."));
    } catch (_) {
      toast("Select the link below and copy it.");
    }
  }

  const ACTIONS = {
    // Reveal five more nearby places at a time; past twenty, reveal the rest at once.
    "to-top": () => {
      const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    },
    "region-more": (el) => {
      state.exploreShown.set(el.dataset.key, Number(el.dataset.shown) + cardsStep());
      renderExplore();
    },
    "toggle-places": (el) => {
      const card = el.closest(".card");
      const id = el.dataset.id;
      const open = el.getAttribute("aria-expanded") !== "true";
      // During a search a click flips that card's default; otherwise it sets the card's state.
      if (el.dataset.search === "true") {
        if (state.searchToggled.has(id)) state.searchToggled.delete(id);
        else state.searchToggled.add(id);
      } else if (open) state.exploreOpen.add(id);
      else state.exploreOpen.delete(id);
      card.querySelector(":scope > .places").hidden = !open;
      if (card.hasAttribute("data-wide")) card.classList.toggle("card--wide", open);
      el.setAttribute("aria-expanded", open);
      el.innerHTML = placesLabel(Number(el.textContent.match(/\d+/)[0]), open);
    },
    "terr-more": (el) => {
      const list = el.closest(".terr-list");
      [...list.querySelectorAll(".terr-item[hidden]")].slice(0, TERR_STEP).forEach((x) => (x.hidden = false));
      if (list.querySelector(".terr-item[hidden]")) el.textContent = terrMoreLabel(list);
      else el.remove();
    },
    "also-more": (el) => {
      const box = el.closest(".also-in");
      const hidden = [...box.querySelectorAll(".chips .chip[hidden]")];
      const shown = box.querySelectorAll(".chips .chip:not([hidden])").length;
      const n = shown >= ALSO_CAP ? hidden.length : Math.min(ALSO_STEP, hidden.length);
      hidden.slice(0, n).forEach((c) => (c.hidden = false));
      const left = hidden.length - n;
      if (left) el.textContent = alsoMoreLabel(shown + n, left);
      else el.remove();
    },
    start: () => {
      state.focusRegion = null;
      goStep(0);
    },
    next: () => goStep(state.step + 1),
    back: () => {
      if (state.step === 0) {
        if (state.editFrom) {
          state.prefs = E.normalizePrefs(JSON.parse(state.editFrom));
          state.editFrom = null;
          persist();
        } else if (state.results) runRecommend();
        state.stage = state.results ? "results" : "intro";
        renderPlan();
        syncHash();
      } else goStep(state.step - 1);
    },
    goto: (el) => {
      // Editing from the results: Cancel puts these answers back.
      if (state.stage === "results" && !state.editFrom) state.editFrom = JSON.stringify(state.prefs);
      setView("plan");
      goStep(Number(el.dataset.step));
    },
    "show-results": () => {
      state.editFrom = null;
      state.stage = "results";
      state.focusRegion = null;
      runRecommend();
      setView("plan");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    restart: () => {
      state.prefs = E.normalizePrefs({});
      state.results = null;
      state.focusRegion = null;
      state.stage = "intro";
      persist();
      renderPlan();
      syncHash();
    },
    interest: (el) => {
      const id = el.dataset.id;
      const next = ((state.prefs.interests[id] || 0) + 1) % 3;
      if (next) state.prefs.interests[id] = next;
      else delete state.prefs.interests[id];
      renderPlan();
      const again = document.querySelector(`[data-action="interest"][data-id="${id}"]`);
      if (again) again.focus();
    },
    set: (el) => {
      const key = el.dataset.key;
      const raw = el.dataset.value;
      state.prefs[key] = ["month", "budget"].includes(key) ? Number(raw) : raw;
      renderPlan();
      const again = document.querySelector(`[data-action="set"][data-key="${key}"][data-value="${raw}"]`);
      if (again) again.focus();
    },
    exclude: (el) => {
      const id = el.dataset.id;
      const ex = new Set(state.prefs.exclude);
      ex.has(id) ? ex.delete(id) : ex.add(id);
      state.prefs.exclude = [...ex];
      renderPlan();
      const again = document.querySelector(`[data-action="exclude"][data-id="${id}"]`);
      if (again) again.focus();
    },
    "focus-region": (el) => {
      const id = el.dataset.id || null;
      state.focusRegion = state.focusRegion === id ? null : id;
      renderPlan();
      const h = $("#h-countries");
      if (h && id) h.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    "open-city": (el) => openCity(el.dataset.id),
    "tile-pick": (el) => tilePick(el.dataset.tile),
    "open-country": (el) => {
      const c = index.countryById[el.dataset.id];
      if (c) openCity(c.cities[0].id);
    },
    "close-detail": closeDetail,
    save: (el) => toggleSaved(el.dataset.kind, el.dataset.id),
    "export-shortlist": (el) => exportShortlist(el.dataset.format),
    "clear-saved": (el) => {
      // Two-step confirmation inside the page (native confirm dialogs may be blocked).
      if (el.dataset.armed !== "1") {
        el.dataset.armed = "1";
        el.textContent = "Tap again to clear all";
        setTimeout(() => {
          if (el.isConnected) {
            el.dataset.armed = "";
            el.textContent = "Clear shortlist";
          }
        }, 4000);
        return;
      }
      state.saved.clear();
      persist();
      render();
    },
    "explore-goto": (el) => {
      state.explore = { q: el.dataset.name, region: "", month: 0, interest: "", cost: 5, kind: "", only: "", unesco: "", remote: "", lgbtq: "", advisory: "" };
      $("#view-explore").innerHTML = "";
      renderExplore();
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    // The ✕ in the search box empties it and keeps the other filters.
    "clear-search": () => {
      const input = $('[data-filter="q"]');
      state.explore.q = "";
      input.value = "";
      syncSearchClear(input);
      closeSuggest(input);
      renderExplore();
      input.focus();
    },
    "clear-filters": () => {
      state.explore = { q: "", region: "", month: 0, interest: "", cost: 5, kind: "", only: "", unesco: "", remote: "", lgbtq: "", advisory: "" };
      $("#view-explore").innerHTML = "";
      renderExplore();
    },
    "toggle-avoid": () => {
      state.includeAvoid = !state.includeAvoid;
      runRecommend();
      renderPlan();
    },
    surprise,
    share,
  };

  document.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-nav]");
    if (nav) {
      e.preventDefault();
      closeDetail();
      if (nav.dataset.nav === "plan" && nav.classList.contains("brand")) {
        state.stage = state.results ? "results" : "intro";
      }
      setView(nav.dataset.nav);
      return;
    }
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const fn = ACTIONS[el.dataset.action];
    if (fn) {
      e.preventDefault();
      fn(el);
    }
  });

  // Close the dialog when clicking the backdrop.
  $("#detail").addEventListener("click", (e) => {
    if (e.target.id === "detail") closeDetail();
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.pref === "home") {
      state.prefs.home = el.value;
      renderPlan();
      $("#home").focus();
    }
    if (el.dataset.filter && el.dataset.filter !== "q") {
      const k = el.dataset.filter;
      state.explore[k] = ["month", "cost"].includes(k) ? Number(el.value) : el.value;
      renderExplore();
    }
  });

  // Shows the search box's ✕ only while there is text to clear.
  function syncSearchClear(input) {
    const btn = input.parentElement.querySelector(".search-clear");
    if (btn) btn.hidden = !input.value;
  }

  // ---------- Search suggestions ----------
  // As the visitor types, a list under the search box offers destinations, places,
  // regions, festivals and parks or landmarks. Matching ignores accents and case: names
  // that start with the text come first, then names with a word that starts with it,
  // then (from three letters) names that contain it. Popular places rank higher.
  const SUGGEST_MAX = 8;
  let suggestIndex = null;
  function buildSuggestIndex() {
    const out = [];
    // `key` is the text matched; it differs from the label for other names ("usa").
    const add = (label, sub, icon, kind, act, pop = 0, key = label) => out.push({ label, sub, icon, kind, act, pop, key: searchKey(key) });
    for (const r of index.regions) add(r.name, "Region", r.icon, "Region", { region: r.id }, 5);
    for (const c of index.countries) {
      const sub = c.kind === "country" ? c.region.name : `${KIND_LABELS[c.kind]} · ${c.region.name}`;
      add(c.name, sub, c.flag, "Destination", { q: c.name }, 5);
      for (const a of c.aliases || []) if (searchKey(a) !== searchKey(c.name)) add(c.name, sub, c.flag, "Destination", { q: c.name }, 5, a);
    }
    const seen = new Set();
    const site = (name, c, kind) => {
      if (seen.has(kind + name)) return;
      seen.add(kind + name);
      add(name, `${c.name}, ${c.country.name}`, c.country.flag, kind, { q: name }, 1);
    };
    for (const c of index.cities) {
      add(c.name, [c.area, c.country.name].filter(Boolean).join(", "), c.country.flag, "Place", { city: c.id }, c.pop);
      for (const f of c.festivals) site(f.name, c, f.pride ? "Pride" : f.market ? "Christmas market" : "Festival");
      for (const n of c.nationalParks) site(n, c, "Park");
      if (c.unesco) site(c.unesco, c, "World Heritage");
    }
    return out;
  }
  function suggestionsFor(text) {
    const q = searchKey(text);
    if (!q) return [];
    suggestIndex = suggestIndex || buildSuggestIndex();
    const hits = [];
    for (const s of suggestIndex) {
      const i = s.key.indexOf(q);
      if (i < 0) continue;
      const rank = i === 0 ? 0 : /[^a-z0-9]/.test(s.key[i - 1]) ? 1 : q.length >= 3 ? 2 : -1;
      if (rank >= 0) hits.push({ s, rank });
    }
    hits.sort((a, b) => a.rank - b.rank || b.s.pop - a.s.pop || a.s.label.length - b.s.label.length || a.s.label.localeCompare(b.s.label));
    const shown = [];
    const keys = new Set();
    for (const { s } of hits) {
      const k = JSON.stringify(s.act); // one row per result, however many names matched
      if (keys.has(k)) continue;
      keys.add(k);
      shown.push(s);
      if (shown.length === SUGGEST_MAX) break;
    }
    return shown;
  }
  // Bolds the typed text inside a suggestion, matching without accents.
  function suggestLabel(label, text) {
    const q = searchKey(text);
    const plain = [...label].map((ch) => searchKey(ch) || ch);
    let at = -1;
    for (let i = 0, acc = ""; i < plain.length && at < 0; i++) {
      acc = plain.slice(i).join("");
      if (acc.startsWith(q)) at = i;
    }
    if (at < 0) return esc(label);
    let end = at, len = 0;
    while (end < plain.length && len < q.length) len += plain[end++].length;
    const chars = [...label];
    return `${esc(chars.slice(0, at).join(""))}<mark>${esc(chars.slice(at, end).join(""))}</mark>${esc(chars.slice(end).join(""))}`;
  }

  let suggestions = [];
  let suggestActive = -1;
  function closeSuggest(input = $('[data-filter="q"]')) {
    const list = $("#search-suggest");
    if (!list || list.hidden) return;
    list.hidden = true;
    list.textContent = "";
    suggestions = [];
    suggestActive = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
  function showSuggest(input) {
    const list = $("#search-suggest");
    if (!list) return;
    suggestions = suggestionsFor(input.value);
    suggestActive = -1;
    input.removeAttribute("aria-activedescendant");
    if (!suggestions.length) return closeSuggest(input);
    list.innerHTML = suggestions
      .map(
        (s, i) =>
          `<li class="search-suggest__item" id="search-suggest-${i}" role="option" aria-selected="false" data-suggest="${i}"><span class="search-suggest__icon" aria-hidden="true">${esc(s.icon || "")}</span><span class="search-suggest__text"><span class="search-suggest__label">${suggestLabel(s.label, input.value)}</span><span class="search-suggest__sub">${esc(s.sub)}</span></span><span class="search-suggest__kind">${esc(s.kind)}</span></li>`
      )
      .join("");
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }
  function moveSuggest(input, step) {
    if (!suggestions.length) return;
    suggestActive = (suggestActive + step + suggestions.length + 1) % (suggestions.length + 1);
    if (suggestActive === suggestions.length) suggestActive = -1;
    const items = $("#search-suggest").children;
    [...items].forEach((li, i) => li.setAttribute("aria-selected", String(i === suggestActive)));
    if (suggestActive < 0) input.removeAttribute("aria-activedescendant");
    else {
      input.setAttribute("aria-activedescendant", items[suggestActive].id);
      items[suggestActive].scrollIntoView({ block: "nearest" });
    }
  }
  // A place opens straight away; anything else fills the search box (a region sets the
  // Region filter instead).
  function pickSuggest(i) {
    const s = suggestions[i];
    const input = $('[data-filter="q"]');
    if (!s || !input) return;
    closeSuggest(input);
    if (s.act.region) {
      state.explore.region = s.act.region;
      state.explore.q = "";
      const sel = $('[data-filter="region"]');
      if (sel) sel.value = s.act.region;
    } else {
      state.explore.q = s.act.q || s.label;
    }
    input.value = state.explore.q;
    syncSearchClear(input);
    renderExplore();
    if (s.act.city) openCity(s.act.city);
    else input.focus();
  }

  document.addEventListener("input", (e) => {
    if (e.target.dataset.filter === "q") {
      state.explore.q = e.target.value;
      syncSearchClear(e.target);
      renderExplore();
      showSuggest(e.target);
    }
  });
  document.addEventListener("keydown", (e) => {
    const input = e.target;
    if (!input.dataset || input.dataset.filter !== "q") return;
    const open = !$("#search-suggest").hidden;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!open) showSuggest(input);
      e.preventDefault();
      moveSuggest(input, e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && open && suggestActive >= 0) {
      e.preventDefault();
      pickSuggest(suggestActive);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      closeSuggest(input);
    } else if (e.key === "Tab") closeSuggest(input);
  });
  // Pressing a suggestion keeps focus in the box (mousedown), then picks it on click.
  document.addEventListener("mousedown", (e) => {
    if (e.target.closest(".search-suggest")) e.preventDefault();
  });
  document.addEventListener("click", (e) => {
    const item = e.target.closest("[data-suggest]");
    if (item) return pickSuggest(Number(item.dataset.suggest));
    if (!e.target.closest(".search-field")) closeSuggest();
  });
  document.addEventListener("focusout", (e) => {
    if (e.target.dataset && e.target.dataset.filter === "q" && !(e.relatedTarget && e.relatedTarget.closest(".search-field"))) closeSuggest(e.target);
  });

  // ---------- Appearance ----------
  // The appearance button opens a menu for light, dark or system mode and for seasonal
  // or classic colors. Seasonal colors follow the season (flipped south of the equator)
  // or a holiday, from the device's own date and time zone.
  const themeBtn = $("#theme-toggle");
  // Season colors go in a constructed stylesheet: the Content-Security-Policy blocks
  // <style> elements added by script, but not stylesheets built through the CSSOM.
  const seasonStyle = (() => {
    if (typeof CSSStyleSheet === "function" && "adoptedStyleSheets" in document) {
      try {
        const sheet = new CSSStyleSheet();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        return { set: (css) => sheet.replaceSync(css) };
      } catch (_) {
        /* fall through to a <style> element */
      }
    }
    const el = document.createElement("style");
    el.id = "season-colors";
    document.head.appendChild(el);
    return { set: (css) => (el.textContent = css) };
  })();
  // The panel matches the All Trips Considered template: Mode (Auto, Light, Dark),
  // Color (Automatic, Classic, Seasons, Holidays) and Decorations. Choices apply at once
  // and the panel stays open until the visitor closes it.
  const appearance = document.createElement("div");
  appearance.className = "appearance-wrap";
  themeBtn.replaceWith(appearance);
  appearance.appendChild(themeBtn);
  themeBtn.setAttribute("aria-expanded", "false");
  themeBtn.setAttribute("aria-controls", "appearance-panel");
  appearance.insertAdjacentHTML(
    "beforeend",
    `<div id="appearance-panel" class="appearance-panel" role="dialog" aria-labelledby="appearance-title" hidden>
      <h2 id="appearance-title" class="appearance-title">Appearance</h2>
      <fieldset class="appearance-group">
        <legend>Mode</legend>
        <div class="segmented">
          <label><input type="radio" name="mode" value="auto"><span>Auto</span></label>
          <label><input type="radio" name="mode" value="light"><span>Light</span></label>
          <label><input type="radio" name="mode" value="dark"><span>Dark</span></label>
        </div>
        <p class="mode-hint" id="mode-hint"></p>
      </fieldset>
      <fieldset class="appearance-group">
        <legend>Color</legend>
        <div class="scheme-list" id="scheme-list"></div>
      </fieldset>
      <fieldset class="appearance-group">
        <legend>Decorations</legend>
        <label class="switch">
          <input type="checkbox" name="decorations" role="switch">
          <span class="switch__text">Show seasonal and holiday decorations</span>
          <span class="switch__track" aria-hidden="true"></span>
        </label>
        <p class="mode-hint">A colored stripe under the top bar and the season's or holiday's emoji on this button.</p>
      </fieldset>
    </div>`
  );
  const panel = $("#appearance-panel");
  const schemeList = $("#scheme-list");
  const modeHint = $("#mode-hint");
  const HALF_MOON = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg>`;

  function seasonCSS(id) {
    const s = E.SEASON_SCHEMES[id];
    const sel = `html:root[data-season="${id}"]`;
    const dark = `--accent: ${s.dark}; --accent-ink: #1a0f0a; --accent-soft: color-mix(in srgb, ${s.dark} 20%, #14161c);`;
    return `${sel} { --accent: ${s.light}; --accent-ink: #ffffff; --accent-soft: color-mix(in srgb, ${s.light} 14%, #ffffff); --season-stripe: ${s.stripe || "transparent"}; }
@media (prefers-color-scheme: dark) { ${sel}:not([data-theme="light"]) { ${dark} } }
${sel}[data-theme="dark"] { ${dark} }`;
  }

  // The scheme in use: today's for Seasonal, the picked one, or none for Classic.
  // A picked season gives way to a holiday while it lasts (Winter becomes Christmas in
  // December, then Winter again); a picked holiday or Classic stays as chosen.
  function activeScheme() {
    const today = E.seasonalScheme(new Date());
    if (state.colors === "seasonal") return today.id;
    if (SEASONS.includes(state.colors) && today.kind === "holiday") return today.id;
    return E.SEASON_SCHEMES[state.colors] ? state.colors : null;
  }

  // Colors the page with a scheme, or the classic colors for null. Decorations add the
  // stripe under the top bar and put the scheme's emoji on the Appearance button.
  function paintScheme(id) {
    const root = document.documentElement;
    if (id) {
      root.dataset.season = id;
      seasonStyle.set(seasonCSS(id));
    } else {
      delete root.dataset.season;
      seasonStyle.set("");
    }
    root.dataset.decor = state.decorations ? "on" : "off";
    if (state.decorations && id) themeBtn.textContent = E.SEASON_SCHEMES[id].icon;
    else themeBtn.innerHTML = HALF_MOON;
  }

  const SEASONS = ["winter", "spring", "summer", "autumn"];
  // Up to four colors for a row's swatch: the holiday stripe's colors, or the scheme's.
  function swatchColors(id) {
    const s = E.SEASON_SCHEMES[id];
    if (!s) return [];
    const stripe = (s.stripe || "").match(/#[0-9a-f]{6}/gi);
    return stripe ? [...new Set(stripe)].slice(0, 4) : [s.light];
  }
  function schemeRow(value, icon, name, now, colorsOf) {
    const colors = swatchColors(colorsOf);
    return `<label class="scheme-option">
        <input type="radio" name="scheme" value="${value}">
        <span class="scheme-flag" aria-hidden="true">${icon}</span>
        <span class="scheme-name">${esc(name)}${now ? `<small class="scheme-now">${esc(now)}</small>` : ""}</span>
        <span class="scheme-swatch" aria-hidden="true">${colors.map((c) => `<i data-css="background:${c}"></i>`).join("")}</span>
        <span class="scheme-check" aria-hidden="true">✓</span>
      </label>`;
  }
  function renderSchemes() {
    const today = E.seasonalScheme(new Date());
    const holidays = Object.keys(E.SEASON_SCHEMES).filter((k) => !SEASONS.includes(k));
    schemeList.innerHTML = [
      schemeRow("seasonal", today.icon, "Automatic (default)", `Now: ${today.label}${today.southern ? ", southern seasons" : ""}`, today.id),
      schemeRow("classic", "🎨", "Classic", "", null),
      `<p class="scheme-subhead">Seasons</p>`,
      ...SEASONS.map((k) => schemeRow(k, E.SEASON_SCHEMES[k].icon, E.SEASON_SCHEMES[k].label, "", k)),
      `<p class="scheme-subhead">Holidays</p>`,
      ...holidays.map((k) => schemeRow(k, E.SEASON_SCHEMES[k].icon, E.SEASON_SCHEMES[k].label, "", k)),
    ].join("");
  }

  const modeNow = () => document.documentElement.dataset.theme || "auto";
  const deviceDark = () => window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
  function syncPanel() {
    const mode = modeNow();
    for (const r of panel.querySelectorAll('input[name="mode"]')) r.checked = r.value === mode;
    for (const r of panel.querySelectorAll('input[name="scheme"]')) r.checked = r.value === state.colors;
    panel.querySelector('input[name="decorations"]').checked = state.decorations;
    const id = activeScheme();
    const held = SEASONS.includes(state.colors) && id !== state.colors;
    modeHint.textContent =
      mode === "auto"
        ? `Follows your device, which is set to ${deviceDark() ? "dark" : "light"} right now.`
        : mode === "light"
          ? "Always light, whatever your device is set to."
          : "Always dark, whatever your device is set to.";
    if (held) modeHint.textContent += ` ${E.SEASON_SCHEMES[id].label} colors show during the holiday, then ${E.SEASON_SCHEMES[state.colors].label} returns.`;
  }

  function applyAppearance() {
    const id = activeScheme();
    paintScheme(id);
    const mode = modeNow();
    const label = `Appearance: ${mode} mode, ${id ? `${E.SEASON_SCHEMES[id].label} colors` : "classic colors"}`;
    themeBtn.setAttribute("aria-label", label);
    themeBtn.title = label;
    if (!panel.hidden) syncPanel();
  }

  function openPanel() {
    renderSchemes();
    syncPanel();
    panel.hidden = false;
    themeBtn.setAttribute("aria-expanded", "true");
    const checked = panel.querySelector('input[name="mode"]:checked');
    if (checked) checked.focus();
  }
  function closePanel(returnFocus) {
    if (panel.hidden) return;
    endPreview();
    panel.hidden = true;
    themeBtn.setAttribute("aria-expanded", "false");
    if (returnFocus) themeBtn.focus();
  }

  themeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (panel.hidden) openPanel();
    else closePanel(true);
  });
  panel.addEventListener("click", (e) => e.stopPropagation());
  panel.addEventListener("change", (e) => {
    const root = document.documentElement;
    const t = e.target;
    if (t.name === "mode") {
      if (t.value === "auto") delete root.dataset.theme;
      else root.dataset.theme = t.value;
    }
    if (t.name === "scheme") {
      endPreview();
      state.colors = t.value;
    }
    if (t.name === "decorations") state.decorations = t.checked;
    persist();
    applyAppearance();
  });
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closePanel(true);
    }
  });
  panel.addEventListener("focusout", (e) => {
    if (e.relatedTarget && !appearance.contains(e.relatedTarget)) closePanel(false);
  });
  document.addEventListener("click", () => closePanel(false));
  if (window.matchMedia) matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => !panel.hidden && syncPanel());

  // With a mouse or trackpad, hovering a color previews it across the page; leaving the
  // list (or closing the panel) restores the colors in use. Touch screens pick on tap.
  const canHover = window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches;
  let previewing = false;
  function endPreview() {
    if (!previewing) return;
    previewing = false;
    paintScheme(activeScheme());
  }
  schemeList.addEventListener("pointerover", (e) => {
    if (!canHover || e.pointerType === "touch") return;
    const row = e.target.closest(".scheme-option");
    if (!row) return;
    const v = row.querySelector("input").value;
    previewing = true;
    paintScheme(v === "seasonal" ? E.seasonalScheme(new Date()).id : v === "classic" ? null : v);
  });
  schemeList.addEventListener("pointerleave", endPreview);
  // Pick up a new day or holiday when the visitor comes back, and once an hour.
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && applyAppearance());
  setInterval(applyAppearance, 60 * 60 * 1000);

  let closingBack = false;
  // Closing a place (button, Escape or backdrop) restores the view's title.
  // On the live site it also returns the address to the view's own.
  $("#detail").addEventListener("close", () => {
    document.title = pageTitle();
    if (!PATHS || !PLACE_PATH.test(location.pathname)) return;
    // Places opened in the app go back to the view they were opened from, so Back
    // then leaves it. A place address opened directly just becomes the view's address.
    const depth = history.state && history.state.depth;
    if (depth) {
      closingBack = true;
      history.go(-depth);
    }
    else history.replaceState(null, "", viewURL());
  });

  // Back and Forward move between places and views.
  window.addEventListener("popstate", () => {
    if (!PATHS) return;
    // Our own step back after closing a place: the view is already on screen.
    if (closingBack) {
      closingBack = false;
      if (!PLACE_PATH.test(location.pathname)) return;
    }
    const m = location.pathname.match(PLACE_PATH);
    if (m && index.cityById[m[1]]) openCity(m[1]);
    else if ($("#detail").open) {
      // Back from a place: the view it was opened over is still on screen, with its
      // open lists, scroll position and focus, so only the place closes.
      closeDetail();
    } else {
      readHash();
      setView(state.view);
    }
  });

  // The share link box selects its link when clicked (the CSP blocks inline handlers).
  document.addEventListener("click", (e) => {
    if (e.target && e.target.id === "share-url") e.target.select();
  });

  window.addEventListener("hashchange", () => {
    readHash();
    setView(state.view);
  });

  // ---------- Styles without style attributes ----------
  // The Content-Security-Policy blocks style="" attributes in rendered HTML, so markup
  // carries computed values (a bar's height, a swatch color) in data-css instead, and
  // they are applied here through the CSSOM, which the policy allows. Only property
  // names made of letters and hyphens are set.
  function applyDataCss(root) {
    const els = root.querySelectorAll ? [...(root.matches && root.matches("[data-css]") ? [root] : []), ...root.querySelectorAll("[data-css]")] : [];
    for (const el of els) {
      for (const decl of el.getAttribute("data-css").split(";")) {
        const i = decl.indexOf(":");
        if (i < 1) continue;
        const prop = decl.slice(0, i).trim();
        if (/^(--)?[a-z][a-z-]*$/.test(prop)) el.style.setProperty(prop, decl.slice(i + 1).trim());
      }
      el.removeAttribute("data-css");
    }
  }
  applyDataCss(document.body);
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) applyDataCss(n);
  }).observe(document.body, { childList: true, subtree: true });

  // ---------- Boot ----------
  // Keep the copyright year current.
  document.querySelectorAll("[data-year]").forEach((el) => (el.textContent = new Date().getFullYear()));
  load();
  applyAppearance();
  readHash();
  setView(state.view);
  // A place page (/place/<id>/) opens that place. An old id moves to the new address.
  if (PATHS) {
    const m = location.pathname.match(PLACE_PATH);
    const moved = m && index.renamed[m[1]];
    if (moved) history.replaceState(null, "", location.pathname.replace(PLACE_PATH, `/place/${moved}/`));
    if (m && index.cityById[moved || m[1]]) openCity(moved || m[1]);
  }

  // Back-to-top button, shown once the page has scrolled past about one screen.
  document.body.insertAdjacentHTML(
    "beforeend",
    `<button class="to-top" type="button" data-action="to-top" aria-label="Back to top" title="Back to top"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`
  );
  const toTop = $(".to-top");
  const showToTop = () => toTop.classList.toggle("is-on", window.scrollY > Math.max(400, window.innerHeight * 0.8));
  window.addEventListener("scroll", showToTop, { passive: true });
  // Crossing between phone and desktop widths changes how many cards each region shows.
  if (window.matchMedia) {
    const mq = window.matchMedia("(max-width: 860px)");
    const rerender = () => state.view === "explore" && renderExplore();
    if (mq.addEventListener) mq.addEventListener("change", rerender);
  }
  showToTop();
})();
