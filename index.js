export function setup(ctx) {
  if (typeof window.__spindleModelLinkerCleanup === "function") {
    try {
      window.__spindleModelLinkerCleanup();
    } catch (_) {}
  }

  const MAP_KEY = "spindle_model_auto_linker_v1";
  let isApplying = false;
  let lastProfileId = "";
  let lastTriggerTime = 0;

  function loadMap() {
    try {
      const data = JSON.parse(localStorage.getItem(MAP_KEY) || "{}");
      return data && typeof data === "object" ? data : {};
    } catch (_) {
      return {};
    }
  }

  function saveMap(map) {
    try {
      localStorage.setItem(MAP_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  function showToast(msg, duration = 3200) {
    let toast = document.getElementById("spindle-ml-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "spindle-ml-toast";
      toast.style.cssText = `
        position: fixed; bottom: 84px; left: 50%; transform: translateX(-50%);
        z-index: 2147483647; background: rgba(24, 24, 32, 0.96); color: #f3f4f6;
        border: 1px solid rgba(167, 139, 250, 0.5); border-radius: 999px;
        padding: 8px 16px; font-size: 12px; font-weight: 600;
        box-shadow: 0 8px 24px rgba(0,0,0,0.5); pointer-events: none;
        transition: opacity 0.2s; max-width: 92vw; text-align: center;
      `;
      document.documentElement.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.opacity = "1";
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      toast.style.opacity = "0";
    }, duration);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || "").replace(/\s+/g, "").toLowerCase();

  function setReactSelectValue(sel, value) {
    if (!sel) return false;
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
    if (nativeSetter) {
      nativeSetter.call(sel, value);
    } else {
      sel.value = value;
    }
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function getReactProps(el) {
    if (!el) return null;
    const pk = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
    return pk ? el[pk] : null;
  }

  function findClickableWrapper(el) {
    if (!el) return null;
    let cur = el;
    while (cur && cur !== document.body) {
      const props = getReactProps(cur);
      const hasHandler =
        props &&
        (typeof props.onClick === "function" ||
          typeof props.onPointerDown === "function" ||
          typeof props.onMouseDown === "function" ||
          typeof props.onTouchStart === "function" ||
          typeof props.onTouchEnd === "function");
      if (
        hasHandler ||
        cur.tagName === "BUTTON" ||
        cur.getAttribute("role") === "combobox" ||
        cur.getAttribute("role") === "button" ||
        cur.getAttribute("role") === "option" ||
        cur.hasAttribute("aria-haspopup")
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return el;
  }

  function triggerNativeTap(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const cx = Math.max(1, rect.left + rect.width / 2);
    const cy = Math.max(1, rect.top + rect.height / 2);

    let cur = el;
    let invoked = false;
    while (cur && cur !== document.body) {
      const props = getReactProps(cur);
      if (props) {
        const fakeEvent = {
          preventDefault() {},
          stopPropagation() {},
          target: cur,
          currentTarget: cur,
          button: 0,
          buttons: 1,
          type: "click",
          nativeEvent: new MouseEvent("click", { bubbles: true, clientX: cx, clientY: cy })
        };
        if (typeof props.onTouchStart === "function") {
          try { props.onTouchStart({ ...fakeEvent, type: "touchstart" }); invoked = true; } catch (_) {}
        }
        if (typeof props.onPointerDown === "function") {
          try { props.onPointerDown({ ...fakeEvent, type: "pointerdown" }); invoked = true; } catch (_) {}
        }
        if (typeof props.onMouseDown === "function") {
          try { props.onMouseDown({ ...fakeEvent, type: "mousedown" }); invoked = true; } catch (_) {}
        }
        if (typeof props.onTouchEnd === "function") {
          try { props.onTouchEnd({ ...fakeEvent, type: "touchend" }); invoked = true; } catch (_) {}
        }
        if (typeof props.onClick === "function") {
          try { props.onClick(fakeEvent); invoked = true; } catch (_) {}
        }
        if (invoked) break;
      }
      cur = cur.parentElement;
    }

    try {
      if (typeof Touch === "function" && typeof TouchEvent === "function") {
        const touchObj = new Touch({
          identifier: Date.now(),
          target: el,
          clientX: cx,
          clientY: cy,
          pageX: cx + window.scrollX,
          pageY: cy + window.scrollY,
          radiusX: 4,
          radiusY: 4,
          rotationAngle: 0,
          force: 1
        });
        el.dispatchEvent(new TouchEvent("touchstart", {
          bubbles: true, cancelable: true, view: window,
          touches: [touchObj], targetTouches: [touchObj], changedTouches: [touchObj]
        }));
        el.dispatchEvent(new TouchEvent("touchend", {
          bubbles: true, cancelable: true, view: window,
          touches: [], targetTouches: [], changedTouches: [touchObj]
        }));
      }
    } catch (_) {}

    try {
      const common = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
      el.dispatchEvent(new PointerEvent("pointerdown", { ...common, pointerId: 1, pointerType: "touch", isPrimary: true }));
      el.dispatchEvent(new MouseEvent("mousedown", { ...common, buttons: 1 }));
      el.dispatchEvent(new PointerEvent("pointerup", { ...common, pointerId: 1, pointerType: "touch", isPrimary: true }));
      el.dispatchEvent(new MouseEvent("mouseup", { ...common, buttons: 0 }));
      el.click();
    } catch (_) {}

    return invoked;
  }

  function getBottomTextarea() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const textareas = Array.from(document.querySelectorAll("textarea")).filter((el) => {
      if (el.closest("#spindle-ghost-panel, #spindle-ghost-cfg-modal, #spindle-lumitalk-overlay, #spindle-ml-overlay")) {
        return false;
      }
      if (el.offsetParent === null && window.getComputedStyle(el).position !== "fixed") return false;
      const r = el.getBoundingClientRect();
      return r.width > 120 && r.height > 0 && r.top > vh * 0.4 && r.bottom <= vh + 10 && r.left >= -5 && r.right <= vw + 5;
    });
    if (textareas.length === 0) return null;
    textareas.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    return textareas[textareas.length - 1];
  }

  function isSettingsDrawerOpen() {
    return Boolean(
      Array.from(document.querySelectorAll("*")).find((el) => {
        if (el.closest("#spindle-ml-overlay")) return false;
        if (el.children.length > 0) return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const t = (el.textContent || "").trim();
        return t === "Weaver" || t === "Council";
      })
    );
  }

  async function ensureSettingsModalOpen() {
    if (isSettingsDrawerOpen()) return false;

    const topButtons = Array.from(document.querySelectorAll("button, [role='button']")).filter((btn) => {
      if (btn.closest("#spindle-ml-btn, #spindle-lumitalk-btn, #spindle-ps-btn, #spindle-ml-overlay")) return false;
      const r = btn.getBoundingClientRect();
      return r.width > 0 && r.top >= 0 && r.top <= 64 && r.left >= window.innerWidth * 0.84;
    });

    if (topButtons.length > 0) {
      triggerNativeTap(topButtons[topButtons.length - 1]);
      for (let i = 0; i < 12; i++) {
        await sleep(100);
        if (isSettingsDrawerOpen()) return true;
      }
    }
    return false;
  }

  async function clickSettingsTopTab(tabLabel) {
    const allLeaves = Array.from(document.querySelectorAll("*")).filter((el) => {
      if (el.closest("#spindle-ml-overlay")) return false;
      if (el.children.length > 0) return false;
      return (el.textContent || "").trim() === tabLabel;
    });

    for (const leaf of allLeaves) {
      const btn = leaf.closest("button, [role='tab'], [role='button']") || leaf;
      const r = btn.getBoundingClientRect();
      if (r.top >= 0 && r.top <= 135) {
        let p = btn.parentElement;
        while (p && p !== document.body) {
          if (p.scrollWidth > p.clientWidth) {
            p.scrollLeft = Math.max(0, btn.offsetLeft - 40);
            break;
          }
          p = p.parentElement;
        }
        await sleep(80);
        triggerNativeTap(btn);
        await sleep(360);
        return true;
      }
    }
    return false;
  }

  async function pickFromOpenedSheet(keywords, beforeNodes, triggerEl) {
    const kws = keywords.map(norm).filter(Boolean);
    if (kws.length === 0) return false;

    for (let attempt = 0; attempt < 12; attempt++) {
      const selects = Array.from(document.querySelectorAll("select")).filter(
        (s) => !s.closest("#spindle-ml-overlay")
      );
      for (const sel of selects) {
        const opt = Array.from(sel.options).find((o) =>
          kws.some((kw) => norm(o.text).includes(kw))
        );
        if (opt) {
          setReactSelectValue(sel, opt.value);
          await sleep(220);
          return true;
        }
      }

      const leafMatches = Array.from(document.querySelectorAll("*")).filter((el) => {
        if (el.closest("#spindle-ml-overlay")) return false;
        if (triggerEl && (el === triggerEl || triggerEl.contains(el))) return false;
        if (beforeNodes.has(el)) return false;
        if (el.children.length > 0) return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const txt = norm(el.textContent || "");
        return kws.some((kw) => txt.includes(kw));
      });

      if (leafMatches.length > 0) {
        leafMatches.sort((a, b) => (a.textContent || "").length - (b.textContent || "").length);
        triggerNativeTap(findClickableWrapper(leafMatches[0]));
        await sleep(320);
        return true;
      }

      await sleep(140);
    }
    return false;
  }

  async function switchLoomPreset(presetName) {
    if (!presetName || !presetName.trim()) return null;
    const tabOk = await clickSettingsTopTab("프리셋");
    if (!tabOk) return false;

    const kw = norm(presetName);

    for (let i = 0; i < 8; i++) {
      const selects = Array.from(document.querySelectorAll("select")).filter(
        (s) => !s.closest("#spindle-ml-overlay")
      );

      for (const sel of selects) {
        const opts = Array.from(sel.options);
        const isPresetSelect = opts.some((o) => /\(블록\s*\d+개\)/.test(o.text || ""));
        if (isPresetSelect) {
          const targetOpt = opts.find((o) => norm(o.text).includes(kw));
          if (targetOpt) {
            setReactSelectValue(sel, targetOpt.value);
            await sleep(250);
            return true;
          }
        }
      }

      for (const sel of selects) {
        const targetOpt = Array.from(sel.options).find((o) => norm(o.text).includes(kw));
        if (targetOpt) {
          setReactSelectValue(sel, targetOpt.value);
          await sleep(250);
          return true;
        }
      }

      await sleep(120);
    }

    const blockLeaf = Array.from(document.querySelectorAll("*")).find((el) => {
      if (el.closest("#spindle-ml-overlay")) return false;
      if (el.children.length > 1) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      return /\(블록\s*\d+개\)/.test(el.textContent || "");
    });

    if (!blockLeaf) return false;
    if (norm(blockLeaf.textContent || "").includes(kw)) return true;

    const trigger = findClickableWrapper(blockLeaf);
    if (!trigger) return false;

    const beforeNodes = new Set(document.querySelectorAll("*"));
    triggerNativeTap(trigger);
    await sleep(280);

    return await pickFromOpenedSheet([presetName], beforeNodes, trigger);
  }

  async function switchSummaryProfile(profileName, profileModel) {
    if (!profileName || !profileName.trim()) return null;
    const tabOk = await clickSettingsTopTab("요약");
    if (!tabOk) return false;

    const kw = norm(profileName);

    const hasConnLabel = () =>
      Array.from(document.querySelectorAll("*")).some(
        (el) => !el.closest("#spindle-ml-overlay") && el.children.length === 0 && (el.textContent || "").trim() === "연결 프로필"
      );

    if (!hasConnLabel()) {
      const dedicatedLeaf = Array.from(document.querySelectorAll("*")).find(
        (el) => !el.closest("#spindle-ml-overlay") && el.children.length === 0 && (el.textContent || "").trim() === "전용 연결"
      );
      if (dedicatedLeaf) {
        triggerNativeTap(findClickableWrapper(dedicatedLeaf));
        await sleep(340);
      }
    }

    const selects = Array.from(document.querySelectorAll("select")).filter(
      (s) => !s.closest("#spindle-ml-overlay")
    );
    for (const sel of selects) {
      const opt = Array.from(sel.options).find((o) => norm(o.text).includes(kw));
      if (opt) {
        setReactSelectValue(sel, opt.value);
        await sleep(250);
        return true;
      }
    }

    const lbl = Array.from(document.querySelectorAll("*")).find(
      (el) => !el.closest("#spindle-ml-overlay") && el.children.length === 0 && (el.textContent || "").trim() === "연결 프로필"
    );
    if (!lbl) return false;

    lbl.scrollIntoView?.({ block: "center", inline: "nearest" });
    await sleep(140);
    const lblRect = lbl.getBoundingClientRect();

    const underElements = Array.from(document.querySelectorAll("*")).filter((el) => {
      if (el.closest("#spindle-ml-overlay")) return false;
      if (el === lbl || el.contains(lbl)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 8 && r.height > 8 && r.top >= lblRect.bottom && r.top <= lblRect.bottom + 85;
    });

    if (underElements.length === 0) return false;
    underElements.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

    const trigger = findClickableWrapper(underElements[0]);
    if (!trigger) return false;

    if (norm(trigger.innerText || trigger.textContent || "").includes(kw)) {
      return true;
    }

    const beforeNodes = new Set(document.querySelectorAll("*"));
    triggerNativeTap(trigger);
    await sleep(280);

    if (document.querySelectorAll("*").length === beforeNodes.size) {
      const innerSvg = trigger.querySelector("svg:last-of-type") || underElements[0];
      if (innerSvg) {
        triggerNativeTap(innerSvg);
        await sleep(240);
      }
    }

    if (document.querySelectorAll("*").length === beforeNodes.size) {
      trigger.focus?.();
      for (const key of ["Enter", " ", "ArrowDown"]) {
        trigger.dispatchEvent(new KeyboardEvent("keydown", { key, code: key === " " ? "Space" : key, bubbles: true }));
        await sleep(140);
        if (document.querySelectorAll("*").length > beforeNodes.size) break;
      }
    }

    return await pickFromOpenedSheet([profileName, profileModel], beforeNodes, trigger);
  }

  async function applyRuleForModel(modelName, rule) {
    if (!rule || (!rule.presetName && !rule.summaryProfileId)) return;
    if (isApplying) return;
    isApplying = true;
    lastTriggerTime = Date.now();
    showToast(`🔗 [${modelName}] 프리셋 · 요약 자동 전환 중...`, 2200);

    try {
      const profiles = (await ctx.connections?.list().catch(() => [])) || [];
      const status = [];
      const openedByUs = await ensureSettingsModalOpen();

      if (rule.presetName) {
        const okPreset = await switchLoomPreset(rule.presetName);
        status.push(`프리셋:${okPreset ? rule.presetName : "실패"}`);
      }

      if (rule.summaryProfileId) {
        const sumTarget = profiles.find((p) => p.id === rule.summaryProfileId);
        if (sumTarget) {
          const okSum = await switchSummaryProfile(sumTarget.name, sumTarget.model);
          status.push(`요약:${okSum ? sumTarget.name : "실패"}`);
        }
      }

      if (openedByUs) {
        const closeBtn = Array.from(document.querySelectorAll("button")).find((btn) => {
          if (btn.closest("#spindle-ml-overlay")) return false;
          const r = btn.getBoundingClientRect();
          const txt = (btn.textContent || "").trim();
          return (
            r.width > 0 &&
            r.top >= 80 &&
            r.top <= 170 &&
            r.left >= window.innerWidth * 0.8 &&
            (txt === "✕" || txt === "×" || btn.querySelector("svg"))
          );
        });
        if (closeBtn) triggerNativeTap(closeBtn);
        else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
      }

      showToast(`✅ [${modelName}] ${status.join(" · ")}`, 3600);
    } catch (err) {
      showToast(`❌ 연동 실패: ${err?.message || err}`);
    } finally {
      isApplying = false;
    }
  }

  async function watchConnectionChange() {
    if (isApplying) return;
    try {
      const active = await ctx.connections?.getActive?.().catch(() => null);
      const curId = active?.id || "";
      if (!curId) return;

      if (!lastProfileId) {
        lastProfileId = curId;
        return;
      }

      if (curId === lastProfileId) return;
      lastProfileId = curId;

      if (Date.now() - lastTriggerTime < 2000) return;

      const map = loadMap();
      const rule = map[curId];
      if (!rule || (!rule.presetName && !rule.summaryProfileId)) return;

      await applyRuleForModel(active?.name || "선택 모델", rule);
    } catch (_) {}
  }

  const onUserSelectCard = async (e) => {
    if (isApplying) return;
    if (Date.now() - lastTriggerTime < 1500) return;
    const target = e.target;
    if (!target || target.closest("#spindle-ml-overlay, #spindle-ml-btn, #spindle-ml-card-btn, #spindle-ps-overlay")) return;

    const map = loadMap();
    const entries = Object.entries(map);
    if (entries.length === 0) return;

    let box = target;
    for (let i = 0; i < 6 && box && box !== document.body; i++) {
      const txt = norm(box.innerText || box.textContent || "");
      if (txt.length > 5 && txt.length < 180) {
        const profiles = (await ctx.connections?.list().catch(() => [])) || [];
        for (const [profId, rule] of entries) {
          const p = profiles.find((x) => x.id === profId);
          if (!p) continue;
          const nameMatch = txt.includes(norm(p.name));
          const modelMatch = p.model && txt.includes(norm(p.model));
          if (nameMatch && modelMatch) {
            lastProfileId = profId;
            lastTriggerTime = Date.now();
            setTimeout(() => {
              void applyRuleForModel(p.name, rule);
            }, 400);
            return;
          }
        }
      }
      box = box.parentElement;
    }
  };

  function injectStyles() {
    if (document.getElementById("spindle-ml-style")) return;
    const style = document.createElement("style");
    style.id = "spindle-ml-style";
    style.textContent = `
      #spindle-ml-btn {
        position: relative;
        background: transparent;
        border: 1px solid transparent;
        border-radius: 8px;
        width: 32px;
        height: 32px;
        padding: 0;
        margin-right: 4px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        vertical-align: middle;
        cursor: pointer;
        flex-shrink: 0;
        touch-action: manipulation;
        transition: background 0.15s;
      }
      #spindle-ml-btn:active {
        background: rgba(139, 92, 246, 0.25);
      }
      #spindle-ml-card-btn {
        margin-left: 8px;
        background: rgba(139, 92, 246, 0.25);
        border: 1px solid rgba(139, 92, 246, 0.55);
        color: #ddd6fe;
        border-radius: 8px;
        padding: 4px 9px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        vertical-align: middle;
        touch-action: manipulation;
      }
      #spindle-ml-overlay {
        position: fixed !important;
        inset: 0 !important;
        z-index: 2147483647 !important;
        background: rgba(10, 10, 14, 0.82) !important;
        backdrop-filter: blur(6px) !important;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
        box-sizing: border-box;
      }
      #spindle-ml-modal {
        width: 100%;
        max-width: 380px;
        max-height: 86vh;
        background: #1b1a22;
        border: 1px solid rgba(255,255,255,0.12);
        border-radius: 18px;
        padding: 18px;
        color: #f3f4f6;
        display: flex;
        flex-direction: column;
        gap: 12px;
        overflow-y: auto;
        font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif;
        box-shadow: 0 20px 50px rgba(0,0,0,0.7);
      }
      .sml-box {
        background: #24222e;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 13px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .sml-lbl {
        font-size: 11px;
        color: #9ca3af;
        margin-bottom: -3px;
      }
      .sml-select, .sml-input {
        width: 100%;
        box-sizing: border-box;
        background: #1a1822;
        border: 1px solid rgba(255,255,255,0.14);
        border-radius: 9px;
        padding: 8px 10px;
        color: #ffffff;
        font-size: 12.5px;
        outline: none;
      }
      .sml-select:focus, .sml-input:focus { border-color: #8b5cf6; }
      .sml-btn {
        border: none;
        background: #8b5cf6;
        color: #ffffff;
        border-radius: 8px;
        padding: 8px 12px;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
      }
      .sml-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        background: #1a1822;
        border: 1px solid rgba(255,255,255,0.08);
        padding: 8px 10px;
        border-radius: 9px;
        font-size: 12px;
        gap: 8px;
      }
    `;
    document.head.appendChild(style);
  }

  function ensureModal() {
    if (document.getElementById("spindle-ml-overlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "spindle-ml-overlay";
    overlay.innerHTML = `
      <div id="spindle-ml-modal">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-size:16px; font-weight:700;">🔗 연결 모델별 프리셋 · 요약 연동</span>
          <button type="button" id="sml-close-btn" style="background:transparent; border:none; color:#9ca3af; font-size:20px; cursor:pointer; padding:4px 8px;">✕</button>
        </div>

        <div style="font-size:12px; color:#9ca3af; line-height:1.45;">
          아래에서 모델별 규칙을 저장해 두면, 이후 <b>채팅창 하단 툴바에서 대화 모델을 바꾸기만 해도</b> 프리셋과 요약 모델이 자동으로 함께 바뀝니다.
        </div>

        <div class="sml-box">
          <span class="sml-lbl">1. 대상 대화 모델 프로필</span>
          <select class="sml-select" id="sml-target-profile">
            <option value="">불러오는 중...</option>
          </select>

          <span class="sml-lbl">2. 연동할 Loom 프리셋 이름 (일부만 적어도 일치)</span>
          <input class="sml-input" id="sml-preset-name" placeholder="예: 커스텀 프리셋" />

          <span class="sml-lbl">3. 연동할 요약 전용 연결 프로필</span>
          <select class="sml-select" id="sml-sum-profile">
            <option value="">불러오는 중...</option>
          </select>

          <button type="button" class="sml-btn" id="sml-save-rule" style="margin-top:3px;">
            💾 이 모델 연동 규칙 저장
          </button>
        </div>

        <div class="sml-box">
          <span style="font-size:12.5px; font-weight:700; color:#e5e7eb;">저장된 모델별 연동 목록</span>
          <div id="sml-rule-list" style="display:flex; flex-direction:column; gap:6px;"></div>
        </div>
      </div>
    `;
    document.documentElement.appendChild(overlay);

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.style.display = "none";
    });
    overlay.querySelector("#sml-close-btn").addEventListener("click", () => {
      overlay.style.display = "none";
    });

    const targetSelect = overlay.querySelector("#sml-target-profile");
    const presetInput = overlay.querySelector("#sml-preset-name");
    const sumSelect = overlay.querySelector("#sml-sum-profile");

    targetSelect.addEventListener("change", () => {
      const rule = loadMap()[targetSelect.value];
      presetInput.value = rule?.presetName || "";
      sumSelect.value = rule?.summaryProfileId || "";
    });

    const renderList = (profiles) => {
      const box = overlay.querySelector("#sml-rule-list");
      const map = loadMap();
      const entries = Object.entries(map);
      if (entries.length === 0) {
        box.innerHTML = `<span style="font-size:11.5px; color:#6b7280;">아직 등록된 연동 규칙이 없습니다.</span>`;
        return;
      }
      box.innerHTML = "";
      entries.forEach(([profId, rule]) => {
        const pObj = profiles.find((p) => p.id === profId);
        const sObj = profiles.find((p) => p.id === rule.summaryProfileId);
        const row = document.createElement("div");
        row.className = "sml-row";
        row.innerHTML = `
          <div style="display:flex; flex-direction:column; gap:2px; min-width:0;">
            <span style="font-weight:700; color:#ddd6fe;">${pObj?.name || profId.slice(0, 8)}</span>
            <span style="font-size:11px; color:#9ca3af;">프리셋: ${rule.presetName || "변경안함"} · 요약: ${sObj?.name || "변경안함"}</span>
          </div>
          <button type="button" class="sml-del-rule" style="border:none; background:rgba(255,255,255,0.08); color:#9ca3af; border-radius:6px; padding:4px 8px; font-size:11px; cursor:pointer; flex-shrink:0;">✕</button>
        `;
        row.querySelector(".sml-del-rule").addEventListener("click", () => {
          const cur = loadMap();
          delete cur[profId];
          saveMap(cur);
          renderList(profiles);
        });
        box.appendChild(row);
      });
    };

    overlay.querySelector("#sml-save-rule").addEventListener("click", async () => {
      const targetId = targetSelect.value;
      const presetName = presetInput.value.trim();
      const summaryProfileId = sumSelect.value;

      if (!targetId) {
        showToast("대상 대화 모델을 먼저 선택해 주세요.");
        return;
      }
      if (!presetName && !summaryProfileId) {
        showToast("연동할 프리셋 이름이나 요약 모델 중 하나 이상 입력해 주세요.");
        return;
      }

      const map = loadMap();
      map[targetId] = { presetName, summaryProfileId };
      saveMap(map);

      const profiles = (await ctx.connections?.list().catch(() => [])) || [];
      renderList(profiles);
      showToast("💾 연동 규칙이 저장되었습니다!");
    });

    overlay._refresh = async () => {
      const profiles = (await ctx.connections?.list().catch(() => [])) || [];
      const active = await ctx.connections?.getActive?.().catch(() => null);

      const buildOptions = (selectedId, emptyLabel) => {
        let html = `<option value="">${emptyLabel}</option>`;
        profiles.forEach((p) => {
          const sel = p.id === selectedId ? "selected" : "";
          html += `<option value="${p.id}" ${sel}>${p.name} (${p.model})</option>`;
        });
        return html;
      };

      const defaultTarget = active?.id || (profiles[0]?.id || "");
      targetSelect.innerHTML = buildOptions(defaultTarget, "-- 대상 대화 모델 선택 --");
      const existingRule = loadMap()[defaultTarget];
      presetInput.value = existingRule?.presetName || "";
      sumSelect.innerHTML = buildOptions(existingRule?.summaryProfileId || "", "-- 연동할 요약 모델 선택 --");
      renderList(profiles);
    };
  }

  // 모달창부터 즉시 화면에 표시한 뒤 비동기로 데이터 채움
  function openModal() {
    injectStyles();
    ensureModal();
    const overlay = document.getElementById("spindle-ml-overlay");
    if (overlay) {
      overlay.style.display = "flex";
      void overlay._refresh?.();
    }
  }

  function injectIntoExtensionCard() {
    if (document.getElementById("spindle-ml-card-btn")) return;
    const titleLeaf = Array.from(document.querySelectorAll("*")).find((el) => {
      if (el.closest("#spindle-ml-overlay")) return false;
      if (el.children.length > 0) return false;
      return (el.textContent || "").trim() === "Spindle Model Auto Linker";
    });
    if (!titleLeaf || !titleLeaf.parentElement) return;

    const cardBtn = document.createElement("button");
    cardBtn.id = "spindle-ml-card-btn";
    cardBtn.type = "button";
    cardBtn.textContent = "⚙️ 모델별 연동 설정";
    const handler = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openModal();
    };
    cardBtn.addEventListener("click", handler);
    cardBtn.addEventListener("touchend", handler);
    titleLeaf.parentElement.appendChild(cardBtn);
  }

  function injectIntoTopHeader() {
    injectStyles();
    injectIntoExtensionCard();

    const existingBtn = document.getElementById("spindle-ml-btn");
    if (existingBtn) {
      const er = existingBtn.getBoundingClientRect();
      const parentTxt = (existingBtn.parentElement?.innerText || "").trim();
      const isInsideDrawerTabs = /배경화면|정규식|테마|확장/.test(parentTxt);
      const isInsideMessage = Boolean(existingBtn.closest("article, [data-message-id], [class*='message' i]"));
      if (!isInsideDrawerTabs && !isInsideMessage && er.width > 0 && er.top >= 0 && er.top <= 58) {
        return;
      }
      existingBtn.remove();
    }

    if (!getBottomTextarea()) return;

    const talkBtn = document.getElementById("spindle-lumitalk-btn");
    let anchorNode = null;
    let iconColor = "#9ca3af";

    if (talkBtn && talkBtn.parentElement) {
      anchorNode = talkBtn;
      iconColor = talkBtn.style.color || window.getComputedStyle(talkBtn).color || "#9ca3af";
    } else {
      const topSvgs = Array.from(document.querySelectorAll("svg")).filter((svg) => {
        if (svg.closest("#spindle-ml-btn, #spindle-ps-btn, #spindle-ml-overlay, textarea")) return false;
        if (svg.closest("article, [data-message-id], [class*='message' i]")) return false;
        const btnParent = svg.closest("button, [role='button'], a");
        if (btnParent && (btnParent.innerText || "").trim().length > 0) return false;
        const r = svg.getBoundingClientRect();
        return r.width >= 12 && r.width <= 32 && r.height >= 12 && r.height <= 32 && r.top >= 2 && r.top <= 56 && r.left >= window.innerWidth * 0.42;
      });
      if (topSvgs.length < 2) return;

      topSvgs.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      const rightmostY = topSvgs[topSvgs.length - 1].getBoundingClientRect().top;
      const sameRowSvgs = topSvgs.filter((svg) => Math.abs(svg.getBoundingClientRect().top - rightmostY) <= 14);
      if (sameRowSvgs.length < 2) return;

      const firstSvg = sameRowSvgs[0];
      let iconBox = firstSvg;
      while (iconBox.parentElement) {
        const pr = iconBox.parentElement.getBoundingClientRect();
        if (pr.width > 0 && pr.width <= 56 && pr.height > 0 && pr.height <= 56) {
          iconBox = iconBox.parentElement;
        } else {
          break;
        }
      }
      anchorNode = iconBox;
      iconColor = window.getComputedStyle(firstSvg).color || "#9ca3af";
    }

    const parent = anchorNode?.parentElement;
    if (!parent || parent.getBoundingClientRect().height > 72) return;
    if (/배경화면|정규식|테마|확장/.test(parent.innerText || "")) return;

    const btn = document.createElement("button");
    btn.id = "spindle-ml-btn";
    btn.type = "button";
    btn.title = "연결 모델별 프리셋·요약 연동 규칙 설정";
    btn.style.color = iconColor;
    btn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24"
           fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
      </svg>
    `;

    const openHandler = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openModal();
    };
    btn.addEventListener("click", openHandler);
    btn.addEventListener("touchend", openHandler);

    parent.insertBefore(btn, anchorNode);
  }

  let timer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(injectIntoTopHeader, 160);
  });

  const pollTimer = setInterval(() => {
    void watchConnectionChange();
  }, 450);

  document.addEventListener("click", onUserSelectCard, true);
  injectIntoTopHeader();
  observer.observe(document.body, { childList: true, subtree: true });

  window.__spindleModelLinkerCleanup = () => {
    clearTimeout(timer);
    clearInterval(pollTimer);
    document.removeEventListener("click", onUserSelectCard, true);
    observer.disconnect();
    document.getElementById("spindle-ml-btn")?.remove();
    document.getElementById("spindle-ml-card-btn")?.remove();
    document.getElementById("spindle-ml-overlay")?.remove();
    document.getElementById("spindle-ml-style")?.remove();
    document.getElementById("spindle-ml-toast")?.remove();
  };
}
