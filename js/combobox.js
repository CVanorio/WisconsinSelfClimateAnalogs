// A text box with a dropdown list. Press the arrow to see every option, or type
// to narrow the list. Replaces <datalist>, which cannot be opened on demand in
// Firefox or Safari.

/**
 * @param {object} parts   {input, toggle, list} elements from the page
 * @param {function} onPick called with the value of the option chosen
 * @param {function} [normalize] how typed text is matched against labels
 */
export function createCombobox({ input, toggle, list, onPick, normalize = defaultNormalize }) {
  let options = []; // [{ value, label }]
  let shown = [];
  let activeIndex = -1;
  let selected = null;

  function labelFor(value) {
    return options.find((option) => option.value === value)?.label ?? "";
  }

  function draw() {
    list.replaceChildren(
      ...shown.map((option, i) => {
        const item = document.createElement("li");
        item.className = "combo-option" + (i === activeIndex ? " is-active" : "");
        item.id = `${list.id}-opt-${i}`;
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(option.value === selected));
        item.textContent = option.label;
        // Keep focus on the input, so blur does not close the list first.
        item.addEventListener("mousedown", (e) => e.preventDefault());
        item.addEventListener("click", () => pick(option));
        return item;
      })
    );
    const active = shown[activeIndex];
    input.setAttribute("aria-activedescendant", active ? `${list.id}-opt-${activeIndex}` : "");
    const activeItem = list.children[activeIndex];
    if (activeItem?.scrollIntoView) activeItem.scrollIntoView({ block: "nearest" });
  }

  /** Open showing everything, or only what matches `filter`. */
  function open(filter = "") {
    const query = normalize(filter);
    shown = query ? options.filter((o) => normalize(o.label).includes(query)) : options.slice();
    activeIndex = shown.findIndex((o) => o.value === selected);
    if (activeIndex < 0 && shown.length) activeIndex = 0;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    draw();
  }

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-activedescendant", "");
    activeIndex = -1;
  }

  function revert() {
    input.value = labelFor(selected);
  }

  function pick(option) {
    close();
    if (!option) {
      revert();
      return;
    }
    const changed = option.value !== selected;
    selected = option.value;
    input.value = option.label;
    if (changed) onPick(option.value);
  }

  /** What a typed string means: an exact label, or the only thing it matches. */
  function resolve(text) {
    const query = normalize(text);
    if (!query) return null;
    const exact = options.find((o) => normalize(o.label) === query);
    if (exact) return exact;
    const matches = options.filter((o) => normalize(o.label).includes(query));
    return matches.length === 1 ? matches[0] : null;
  }

  function move(step) {
    if (list.hidden) return open(input.value);
    if (!shown.length) return;
    activeIndex = (activeIndex + step + shown.length) % shown.length;
    draw();
  }

  input.addEventListener("input", () => open(input.value));
  input.addEventListener("click", () => (list.hidden ? open() : null));

  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") return e.preventDefault(), move(1);
    if (e.key === "ArrowUp") return e.preventDefault(), move(-1);
    if (e.key === "Enter") {
      e.preventDefault();
      pick(shown[activeIndex] ?? resolve(input.value));
      return;
    }
    if (e.key === "Escape") {
      close();
      revert();
    }
  });

  // Leaving the box takes whatever was typed if it is unambiguous.
  input.addEventListener("blur", () => {
    close();
    pick(resolve(input.value));
  });

  toggle.addEventListener("mousedown", (e) => e.preventDefault());
  toggle.addEventListener("click", () => {
    if (list.hidden) open();
    else close();
    input.focus();
  });

  return {
    /** Replace the option list and say which one is current. */
    setOptions(next, value) {
      options = next;
      selected = value;
      input.value = labelFor(value);
      if (!list.hidden) open(input.value);
    },
    /** Move the selection without firing onPick. */
    setValue(value) {
      selected = value;
      input.value = labelFor(value);
    },
  };
}

function defaultNormalize(text) {
  return text.trim().toLowerCase();
}
