(function () {
  "use strict";
  const app = document.getElementById("app");
  // Everything is in the #fragment (d=day, k=key, t=kind, n=name): it never leaves the browser.
  let params = new URLSearchParams(location.hash.slice(1));
  let data = null;
  let focusName = "";
  const KIND = { company: "공급업체", org: "수요기관" };

  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => Number(v || 0).toLocaleString("ko-KR");
  function won(v) {
    v = Number(v || 0);
    if (Math.abs(v) >= 1e8) return (v / 1e8).toFixed(2) + "억원";
    if (Math.abs(v) >= 1e4) return Math.round(v / 1e4).toLocaleString("ko-KR") + "만원";
    return num(v) + "원";
  }
  const day = (d) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d || "");
  const keyParam = () => params.get("k") || "";
  const link = (d, t, n) => `#d=${encodeURIComponent(d)}&k=${encodeURIComponent(keyParam())}` +
    (t && n ? `&t=${t}&n=${encodeURIComponent(n)}` : "");
  const isFocus = (name) => !!focusName && String(name).includes(focusName);
  const bar = (v, top) => `<div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, Math.round((v / (top || 1)) * 100))}%"></div></div>`;

  async function getJSON(path) {
    const res = await fetch(path, { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    return res.json();
  }

  const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));

  async function decrypt(box, key) {
    const cryptoKey = await crypto.subtle.importKey("raw", b64(key), "AES-GCM", false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(box.iv) }, cryptoKey, b64(box.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  function applyBrand(brand) {
    if (!brand) return;
    if (brand.logo) {
      const a = document.getElementById("brandLink");
      document.getElementById("brandLogo").src = brand.logo;
      document.getElementById("brandLogo").alt = brand.name || "";
      if (brand.href) a.href = brand.href;
      a.hidden = false;
    }
    document.getElementById("brandFoot").textContent = brand.footer || "";
  }

  function rankTable(rows, opts) {
    const top = Math.max(1, ...rows.map((r) => r.amount));
    const head = `<tr><th class="no">순위</th><th>${esc(opts.nameHead)}</th>${opts.extraHead || ""}<th class="bar"></th><th class="num">금액</th>${opts.countHead ? '<th class="num">건수</th>' : ""}</tr>`;
    const body = rows.map((r, i) => {
      const href = opts.href && opts.href(r);
      const name = href ? `<a href="${href}">${esc(r.name)}</a>` : esc(r.name);
      const hl = opts.highlight && opts.highlight(r) ? ' class="hl"' : "";
      return `<tr${hl}><td class="no${i < 3 ? " lead" : ""}">${i + 1}</td><td>${name}</td>${opts.extra ? opts.extra(r) : ""}` +
        `<td class="bar">${bar(r.amount, top)}</td><td class="num">${won(r.amount)}</td>${opts.countHead ? `<td class="num">${num(r.count)}건</td>` : ""}</tr>`;
    }).join("");
    return `<div class="scroll"><table class="rank">${head}${body}</table></div>`;
  }

  function overview(data) {
    const focus = data.focus;
    const card = (kind, title) => `<section class="card"><h2>${title}<span class="note">이름을 누르면 세부 내역</span></h2>` +
      rankTable(data.top[kind], { nameHead: "명칭", href: (r) => link(data.key, kind, r.name), highlight: (r) => isFocus(r.name) }) + "</section>";
    app.innerHTML =
      `<div class="hero"><span class="kind">DAILY</span><span class="label">종합쇼핑몰 납품 요약</span>` +
      `<h1>${won(data.total.amount)}</h1><div class="rank">납품요구 ${num(data.total.count)}건 · ${esc(data.label)}</div></div>` +
      (focus ? `<p class="crumb"><a href="${link(data.key, "company", focus)}">${esc((data.brand && data.brand.name) || focus)} 납품 세부 내역 보기 →</a></p>` : "") +
      `<div class="grid2">${card("company", "공급업체 납품금액 TOP 10")}${card("org", "수요기관 납품금액 TOP 10")}</div>`;
  }

  function itemTable(items) {
    if (!items.length) return '<div class="spec" style="margin-top:8px;color:#a3adbb;">품목 정보가 아직 수집되지 않았습니다.</div>';
    const rows = items.map((it) => `<tr><td><b>${esc(it.name)}</b>${it.spec ? `<div class="spec">${esc(it.spec)}</div>` : ""}</td>` +
      `<td>${esc(it.maker || "-")}<div class="spec">${esc(it.model || "")}</div></td>` +
      `<td class="num">${num(it.qty)}${esc(it.unit)}</td><td class="num hide-sm">${won(it.price)}</td>` +
      `<td class="num"><b>${won(it.amount)}</b></td><td class="num hide-sm">${esc(it.due || "-")}</td></tr>`).join("");
    return `<div class="scroll"><table class="items"><tr><th>품목</th><th>제조사 · 모델</th><th class="num">수량</th><th class="num hide-sm">단가</th>` +
      `<th class="num">금액</th><th class="num hide-sm">납품기한</th></tr>${rows}</table></div>`;
  }

  // 펼친 거래처 아래의 납품요구 한 건: 번호·날짜·금액이 먼저, 사업명은 보조 정보로.
  function requestBlock(c) {
    const meta = [day(c.date), c.request_no ? `납품요구 <b>${esc(c.request_no)}</b>` : "납품요구", c.region ? esc(c.region) : ""]
      .filter(Boolean).join(" · ");
    return `<div class="req"><div class="req-head"><div class="req-meta">${meta}` +
      `${c.category ? ` <span class="tag">${esc(c.category)}</span>` : ""}</div>` +
      `<div class="req-amt${c.amount < 0 ? " neg" : ""}">${won(c.amount)}</div></div>` +
      `<div class="req-title">사업명 · ${esc(c.title)}</div>${itemTable(c.items)}</div>`;
  }

  function partnerAccordion(data, kind, e) {
    const partnerKind = kind === "company" ? "org" : "company";
    const field = kind === "company" ? "org" : "company";
    const top = Math.max(1, ...e.partners.map((p) => Math.abs(p.amount)));
    const groups = e.partners.map((p, i) => {
      const page = data[partnerKind] && data[partnerKind][p.name]
        ? ` <a class="goto" href="${link(data.key, partnerKind, p.name)}" title="${KIND[partnerKind]} 세부 페이지로 이동">${KIND[partnerKind]} 페이지 ↗</a>` : "";
      const hl = isFocus(p.name) ? " hl" : "";
      return `<tbody class="acc${hl}" data-i="${i}"><tr class="acc-head" tabindex="0" role="button" aria-expanded="false">` +
        `<td class="no${i < 3 ? " lead" : ""}">${i + 1}</td>` +
        `<td class="nm"><span class="chev">▸</span><span class="pn">${esc(p.name)}</span>${page}</td>` +
        `<td class="bar">${bar(Math.abs(p.amount), top)}</td>` +
        `<td class="num${p.amount < 0 ? " neg" : ""}">${won(p.amount)}</td><td class="num">${num(p.count)}건</td></tr>` +
        `<tr class="acc-body"><td colspan="5"></td></tr></tbody>`;
    }).join("");
    const html = `<div class="scroll"><table class="acc-table"><thead><tr><th class="no">순위</th>` +
      `<th>${KIND[partnerKind]} <span class="hint">이름을 누르면 납품요구·품목이 펼쳐집니다</span></th>` +
      `<th class="bar"></th><th class="num">금액</th><th class="num">건수</th></tr></thead>${groups}</table></div>`;

    function bind(root) {
      const toggle = (body, open) => {
        const p = e.partners[Number(body.dataset.i)];
        const cell = body.querySelector(".acc-body > td");
        if (open && !cell.innerHTML) {
          cell.innerHTML = e.cases.filter((c) => c[field] === p.name).map(requestBlock).join("");
        }
        body.classList.toggle("open", open);
        body.querySelector(".acc-head").setAttribute("aria-expanded", String(open));
      };
      root.querySelectorAll("tbody.acc").forEach((body) => {
        const head = body.querySelector(".acc-head");
        const flip = (ev) => { if (ev.target.closest("a")) return; toggle(body, !body.classList.contains("open")); };
        head.addEventListener("click", flip);
        head.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); flip(ev); } });
      });
      const all = root.querySelector(".toggle-all");
      if (all) {
        all.addEventListener("click", () => {
          const open = all.dataset.open !== "1";
          root.querySelectorAll("tbody.acc").forEach((body) => toggle(body, open));
          all.dataset.open = open ? "1" : "0";
          all.textContent = open ? "모두 접기" : "모두 펼치기";
        });
      }
      // 거래처가 하나뿐이면 바로 펼쳐 둡니다.
      if (e.partners.length === 1) toggle(root.querySelector("tbody.acc"), true);
    }
    return { html, bind };
  }

  function entity(data, kind, e) {
    const partnerTitle = kind === "company" ? "수요기관별 납품금액" : "공급업체별 납품금액";
    const itemCount = e.cases.reduce((s, c) => s + c.items.length, 0);
    const acc = partnerAccordion(data, kind, e);
    const items = e.items.length ? rankTable(e.items.slice(0, 10), {
      nameHead: "품목", countHead: true,
      extraHead: "<th>주요 제조사</th>", extra: (r) => `<td class="makers">${esc(r.makers.join(", ") || "-")}</td>`,
    }) : '<div class="empty" style="margin:0;border:0;">품목 정보가 없습니다.</div>';

    app.innerHTML =
      `<p class="crumb"><a href="${link(data.key)}">← ${esc(data.label)} 요약</a></p>` +
      `<div class="hero"><span class="kind">${KIND[kind]}</span><span class="label">종합쇼핑몰 납품 세부 내역</span>` +
      `<h1>${esc(e.name)}</h1><div class="rank">${e.rank ? `${KIND[kind]} 납품금액 ${e.rank}위 · ` : ""}${esc(data.label)}</div></div>` +
      `<div class="kpis">` +
      `<div class="kpi"><div class="k">납품금액 합계</div><div class="v">${won(e.amount)}</div></div>` +
      `<div class="kpi"><div class="k">납품요구</div><div class="v">${num(e.count)}<small>건</small></div></div>` +
      `<div class="kpi"><div class="k">${kind === "company" ? "거래 수요기관" : "거래 공급업체"}</div><div class="v">${num(e.partners.length)}<small>곳</small></div></div>` +
      `<div class="kpi"><div class="k">품목</div><div class="v">${num(itemCount)}<small>개</small></div></div></div>` +
      `<section class="card mt" id="partners"><h2 class="with-btn"><span>${partnerTitle}</span>` +
      `${e.partners.length > 1 ? '<button type="button" class="toggle-all">모두 펼치기</button>' : ""}</h2>${acc.html}</section>` +
      `<section class="card mt"><h2>품목별 금액</h2>${items}</section>`;
    acc.bind(document.getElementById("partners"));
    document.title = `${e.name} · 조달 데일리 리포트`;
  }

  function fail(message) {
    app.innerHTML = `<div class="empty">${message}</div>`;
    if (!data) document.getElementById("period").textContent = "";
  }

  function render() {
    const t = params.get("t"), n = params.get("n");
    document.title = "조달 데일리 리포트 · 세부 내역";
    if (t && n && KIND[t]) {
      const e = data[t] && data[t][n];
      if (!e) {
        return fail(`${esc(day(data.key))}에는 <b>${esc(n)}</b>의 세부 내역이 없습니다.<br>` +
          `<a href="${link(data.key)}" style="color:#2563eb;font-weight:700;">이 날짜 요약 보기</a>`);
      }
      return entity(data, t, e);
    }
    overview(data);
  }

  async function main() {
    const key = params.get("d");
    if (!key || !keyParam()) return fail("메일의 링크로 열어 주세요.");
    let box;
    try { box = await getJSON(`data/${encodeURIComponent(key)}.json`); }
    catch (_) { return fail("해당 날짜의 세부 내역이 없습니다.<br>보관 기간이 지났거나 아직 게시되지 않았습니다."); }
    try { data = await decrypt(box, keyParam()); }
    catch (_) { return fail("링크가 올바르지 않습니다. 메일의 링크를 다시 눌러 주세요."); }
    focusName = data.focus || "";
    applyBrand(data.brand);
    document.getElementById("period").textContent = `${data.label} 기준`;
    render();
    // Links inside the page only change the #fragment: re-render the same day without reloading.
    window.addEventListener("hashchange", () => {
      const next = new URLSearchParams(location.hash.slice(1));
      if (next.get("d") !== data.key) { location.reload(); return; }
      params = next;
      render();
      window.scrollTo(0, 0);
    });
  }

  main().catch(() => fail("내역을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요."));
})();
