// Presentation adapter: original selects remain the source of values and change events.
let opened = null;
let sequence = 0;

export function enhanceSelect(select) {
  if (!(select instanceof HTMLSelectElement) || typeof HTMLElement.prototype.showPopover !== "function") return;
  let wrapper = select.closest(".ui-select");
  if (!wrapper) {
    wrapper = document.createElement("span");
    wrapper.className = "ui-select";
    select.before(wrapper);
    wrapper.append(select);
  }
  if (wrapper.classList.contains("is-enhanced")) return;
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "ui-select-trigger";
  trigger.id = `${select.id || "ui-select"}-trigger`;
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  const value = document.createElement("span");
  value.className = "ui-select-value";
  trigger.append(value);
  const menu = document.createElement("div");
  menu.id = `ui-select-options-${++sequence}`;
  menu.className = "ui-select-menu";
  menu.setAttribute("role", "listbox");
  menu.setAttribute("popover", "manual");
  menu.hidden = true;
  const optionsPane = document.createElement("div");
  optionsPane.className = "ui-select-options";
  optionsPane.setAttribute("role", "presentation");
  menu.append(optionsPane);
  wrapper.append(menu);
  trigger.setAttribute("aria-controls", menu.id);
  wrapper.append(trigger);
  if (!wrapper.querySelector(".ui-select-arrow")) {
    const arrow = document.createElement("img");
    arrow.className = "ui-select-arrow";
    arrow.src = new URL("../assets/smartisan/chevron-right.svg", import.meta.url).href;
    arrow.alt = "";
    arrow.setAttribute("aria-hidden", "true");
    wrapper.append(arrow);
  }
  wrapper.classList.add("is-enhanced");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  let active = 0;
  let prefix = "";
  let typedAt = 0;

  function sync() {
    value.textContent = select.selectedOptions[0]?.textContent || "";
    trigger.disabled = select.disabled;
    const labelCopy = (select.labels?.[0] || select.closest("label"))?.cloneNode(true);
    labelCopy?.querySelectorAll("select, button, .ui-select").forEach(node => node.remove());
    const label = labelCopy?.textContent.trim()
      || select.closest("section")?.querySelector("h2")?.textContent || "";
    trigger.setAttribute("aria-label", select.getAttribute("aria-label") || label.trim());
    menu.setAttribute("aria-label", trigger.getAttribute("aria-label"));
  }

  function close(focus = false) {
    if (menu.matches(":popover-open")) menu.hidePopover();
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
    if (opened?.trigger === trigger) opened = null;
    if (focus) trigger.focus({ preventScroll: true });
  }

  function position() {
    const rect = trigger.getBoundingClientRect();
    if (!rect.width || rect.bottom < 0 || rect.top >= window.innerHeight) { close(); return; }
    const top = rect.bottom + 6;
    const availableWidth = Math.max(0, window.innerWidth - 16);
    menu.style.width = "max-content";
    menu.style.minWidth = `${Math.min(rect.width, availableWidth)}px`;
    menu.style.maxWidth = `${availableWidth}px`;
    const width = menu.getBoundingClientRect().width;
    menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
    menu.style.top = `${top}px`;
    optionsPane.style.maxHeight = `${Math.max(0, Math.min(240, window.innerHeight - top - 22))}px`;
  }

  function highlight(index, reveal = true) {
    const options = [...optionsPane.children];
    if (!options.length) return;
    active = Math.max(0, Math.min(index, options.length - 1));
    options.forEach((option, i) => option.classList.toggle("is-highlighted", i === active));
    trigger.setAttribute("aria-activedescendant", options[active].id);
    if (reveal) options[active].scrollIntoView({ block: "nearest" });
  }

  function choose(index) {
    const option = select.options[index];
    if (!option || option.disabled || select.disabled) return;
    const changed = select.selectedIndex !== index;
    select.value = option.value;
    sync();
    close(true);
    if (changed) {
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function open() {
    if (select.disabled) return;
    opened?.close();
    sync();
    optionsPane.replaceChildren();
    const style = getComputedStyle(wrapper);
    for (const token of ["surface", "border", "text", "muted", "accent", "highlight"]) {
      menu.style.setProperty(`--select-${token}`, style.getPropertyValue(`--select-${token}`));
    }
    [...select.options].forEach((option, index) => {
      const item = document.createElement("div");
      item.id = `${menu.id}-${index}`;
      item.className = "ui-select-option";
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(index === select.selectedIndex));
      item.setAttribute("aria-disabled", String(option.disabled));
      const label = document.createElement("span");
      label.className = "ui-select-option-label";
      label.textContent = option.textContent;
      const check = document.createElement("span");
      check.className = "ui-select-check";
      check.setAttribute("aria-hidden", "true");
      item.append(label, check);
      item.addEventListener("pointermove", () => { if (!option.disabled) highlight(index, false); });
      item.addEventListener("pointerdown", e => e.preventDefault());
      item.addEventListener("click", event => {
        event.preventDefault();
        choose(index);
      });
      optionsPane.append(item);
    });
    if (window.innerHeight - trigger.getBoundingClientRect().bottom < 100) {
      trigger.scrollIntoView({ block: "center", behavior: "instant" });
    }
    menu.hidden = false;
    menu.showPopover();
    position();
    trigger.setAttribute("aria-expanded", "true");
    opened = { trigger, menu, close, position };
    highlight(Math.max(0, select.selectedIndex));
  }

  trigger.addEventListener("click", e => {
    e.preventDefault(); // Do not activate the native select through its enclosing label.
    if (opened?.trigger === trigger) close(); else open();
  });
  trigger.addEventListener("keydown", e => {
    const isOpen = opened?.trigger === trigger;
    if (["ArrowDown", "ArrowUp", "Home", "End", "Enter", " ", "Escape", "Tab"].includes(e.key)) {
      if (e.key === "Tab") { close(); return; }
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") { close(true); return; }
      if (!isOpen) { open(); return; }
      if (e.key === "Enter" || e.key === " ") { choose(active); return; }
      const step = e.key === "ArrowUp" ? -1 : 1;
      let next = e.key === "Home" ? 0 : e.key === "End" ? select.options.length - 1 : active + step;
      while (select.options[next]?.disabled) next += step;
      highlight(next);
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (!isOpen) open();
      prefix = Date.now() - typedAt > 600 ? e.key : prefix + e.key;
      typedAt = Date.now();
      const index = [...select.options].findIndex(o => !o.disabled && o.textContent.trim().toLowerCase().startsWith(prefix.toLowerCase()));
      if (index >= 0) highlight(index);
    }
  });
  // Keep native scrollbar clicks from activating the enclosing form label.
  menu.addEventListener("click", event => event.preventDefault());
  select.addEventListener("click", e => {
    e.preventDefault();
    trigger.focus({ preventScroll: true });
    if (opened?.trigger === trigger) close(); else open();
  });
  select.addEventListener("change", sync);
  // Existing settings code assigns .value directly during startup and storage updates.
  for (const property of ["value", "selectedIndex"]) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, property);
    Object.defineProperty(select, property, {
      configurable: true,
      get() { return descriptor.get.call(this); },
      set(next) { descriptor.set.call(this, next); sync(); }
    });
  }
  new MutationObserver(() => { sync(); if (opened?.trigger === trigger) close(); })
    .observe(select, { subtree: true, childList: true, characterData: true, attributes: true });
  sync();
}

// Call again after inserting dynamically rendered selects. Existing instances are skipped.
let listenersAttached = false;
export function initSelects(root = document) {
  if (typeof HTMLElement.prototype.showPopover !== "function") return;
  if (root.matches?.("select[data-ui-select], .ui-select > select")) enhanceSelect(root);
  root.querySelectorAll("select[data-ui-select], .ui-select > select").forEach(enhanceSelect);
  if (listenersAttached) return;
  listenersAttached = true;
  document.addEventListener("pointerdown", e => {
    if (opened && !opened.trigger.contains(e.target) && !opened.menu.contains(e.target)) opened.close();
  }, true);
  document.addEventListener("focusin", e => {
    if (opened && !opened.trigger.contains(e.target) && !opened.menu.contains(e.target)) opened.close();
  });
  document.addEventListener("scroll", e => {
    if (opened && !opened.menu.contains(e.target)) opened.close();
  }, true);
  window.addEventListener("resize", () => opened?.close());
}

if (typeof document !== "undefined") initSelects();
