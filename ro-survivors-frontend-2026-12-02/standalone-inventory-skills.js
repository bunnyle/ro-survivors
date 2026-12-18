// The character panel owns the inventory, native sorting, and item interactions.
// This view projects those same item instances into skill groups without writing to the stash.
const ANY = "*";
const BASIC = "basic";
const NONE = "-";
const PAGE_SIZE = 48;
const GROUP_LIMIT = 5;

export function skillCatalogue(jobs, lineage, skillsFor, skillInfo, basicName) {
  const catalogue = new Map();
  const mine = new Set(lineage);
  // A shared skill belongs to the player's branch if any of their jobs supplies it.
  const ordered = [...jobs].sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)));
  for (const job of ordered) {
    for (const id of skillsFor(job.id)) {
      if (id === BASIC || catalogue.has(id)) continue;
      const info = skillInfo(id);
      if (info) catalogue.set(id, { id, ...info, job: job.name, own: mine.has(job.id) });
    }
  }
  catalogue.set(BASIC, { id: BASIC, name: basicName, own: false });
  return catalogue;
}

export function itemBonuses(item, rules) {
  const values = new Map();
  function add(id, damage) {
    if (!id || !Number.isFinite(damage)) return;
    values.set(id, (values.get(id) ?? 0) + damage);
  }
  for (const { skill, dmg } of rules.affixes(item)) add(skill, dmg);
  if (item.jewels?.length) {
    const slots = rules.socketCount(item.tier, item.quality);
    for (const key of item.jewels.slice(0, slots)) {
      const gem = key && rules.parseJewel(key);
      if (!gem || (gem.color !== "r" && gem.color !== "y")) continue;
      const skill = gem.what.startsWith("basic-") ? BASIC : gem.what;
      // Yellow jewels modify utility (e.g. area). Include the skill but never
      // add a range or pierce value to its damage badge.
      add(skill, gem.color === "r" ? rules.jewelValue(gem, item) : 0);
    }
  }
  return values;
}

export function indexInventory(items, catalogue, rules, excluded = new Set()) {
  const bonuses = new Map(), buckets = new Map(), boosted = [], plain = [];
  const included = [];
  for (const item of items) {
    const values = itemBonuses(item, rules);
    bonuses.set(item, values);
    if (excluded.size && [...values.keys()].some(id => excluded.has(id))) continue;
    included.push(item);
    if (!values.size) { plain.push(item); continue; }
    boosted.push(item);
    for (const id of values.keys()) {
      if (!buckets.has(id)) buckets.set(id, []);
      buckets.get(id).push(item);
    }
  }
  const groups = [];
  for (const [id, info] of catalogue) {
    if (buckets.has(id)) groups.push({ ...info, items: buckets.get(id) });
  }
  // Legacy saves can have skills no longer present in the current job tables.
  for (const [id, list] of buckets) {
    if (!catalogue.has(id)) groups.push({ id, name: String(id), items: list, own: false });
  }
  return { items: included, bonuses, buckets, boosted, plain, groups };
}

function filtered(index, filter) {
  if (filter === NONE) return index.plain;
  if (filter === ANY) return index.boosted;
  return filter ? index.buckets.get(filter) ?? [] : index.items;
}

export function inventoryPages(index, filter, grouped, plainName) {
  const matches = filtered(index, filter);
  if (!grouped) {
    const pages = [];
    for (let i = 0; i < matches.length; i += PAGE_SIZE) {
      pages.push([{ items: matches.slice(i, i + PAGE_SIZE) }]);
    }
    return { matches, pages };
  }
  const groups = index.groups.filter(g => !filter || filter === ANY || g.id === filter);
  if ((!filter || filter === NONE) && index.plain.length) groups.push({ id: "", name: plainName, items: index.plain });
  const pages = [];
  let page = [], cells = 0;
  for (const group of groups) {
    for (let offset = 0; offset < group.items.length; offset += PAGE_SIZE) {
      const items = group.items.slice(offset, offset + PAGE_SIZE);
      // Keep a group together unless it exceeds an entire page by itself.
      if (page.length === GROUP_LIMIT || cells + items.length > PAGE_SIZE) {
        pages.push(page);
        page = [];
        cells = 0;
      }
      page.push({ group, items, offset });
      cells += items.length;
    }
  }
  if (page.length) pages.push(page);
  return { matches, pages };
}

function labels(tr) {
  return {
    skill: tr("Habilidad", "Skill", "技能", "Habilidade", "スキル"),
    filter: tr("Filtrar", "Filter", "篩選", "Filtrar", "絞り込み"),
    all: tr("Todas las habilidades", "All skills", "全部技能", "Todas as habilidades", "全スキル"),
    boosted: tr("Con bonificación", "With skill bonuses", "有技能加成", "Com bônus", "スキル強化あり"),
    plain: tr("Sin bonificación de habilidad", "No skill bonuses", "無技能加成", "Sem bônus de habilidade", "スキル強化なし"),
    mine: tr("Mis habilidades", "My skill set", "我的技能組", "Minhas habilidades", "自分のスキル"),
    other: tr("Otras", "Other", "其他", "Outras", "その他"),
    search: tr("Buscar habilidad", "Search skills", "搜尋技能名稱", "Buscar habilidade", "スキル名を検索"),
    clear: tr("Quitar filtro de habilidad", "Clear skill filter", "清除技能篩選", "Limpar filtro de habilidade", "スキル絞り込みを解除"),
    close: tr("Cerrar", "Close", "收合", "Fechar", "閉じる"),
    empty: tr("Sin resultados", "No matches", "找不到相符的技能", "Sem resultados", "一致するスキルなし"),
    exclude: tr("Excluir habilidad", "Exclude skill", "排除技能", "Excluir habilidade", "除外するスキル"),
    excluded: tr("Excluidas", "Excluded", "已排除", "Excluídas", "除外中"),
    restore: tr("Incluir", "Include", "取消排除", "Incluir", "除外を解除"),
    count: n => n === 1 ? tr("1 objeto", "1 item", "1 件", "1 item", "1個") :
      tr(`${n} objetos`, `${n} items`, `${n} 件`, `${n} itens`, `${n}個`),
    skills: n => n === 1 ? tr("1 habilidad", "1 skill", "1 種技能", "1 habilidade", "1スキル") :
      tr(`${n} habilidades`, `${n} skills`, `${n} 種技能`, `${n} habilidades`, `${n}スキル`),
  };
}

function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function icon(src) {
  const img = element("img", "inv-skill-icon");
  img.src = src;
  img.alt = "";
  return img;
}

function action(cls, text, click, label) {
  const button = element("button", cls, text);
  button.type = "button";
  button.onclick = click;
  if (label) button.setAttribute("aria-label", label);
  return button;
}

export function createInventorySkills({ root, translate, catalogue, rules, redraw, allowExclude = false }) {
  const l = labels(translate);
  let filter = "", index, excluding = false;
  const excluded = new Set();
  const row = element("div", "inv-sort inv-skill-row");
  const picker = action("inv-chip inv-skill-picker", "", () => menu.hidden || excluding ? open() : close(true));
  const clear = action("inv-chip inv-skill-clear", "×", () => choose(""), l.clear);
  const count = element("span", "inv-skill-count");
  count.setAttribute("role", "status");
  const menu = element("div", "inv-skill-menu");
  menu.id = root.id + "-menu";
  menu.hidden = true;
  picker.setAttribute("aria-controls", menu.id);
  picker.setAttribute("aria-expanded", "false");
  const search = element("input", "inv-skill-search");
  search.type = "search";
  search.placeholder = l.search;
  search.autocomplete = "off";
  search.setAttribute("aria-label", l.search);
  const header = element("div", "inv-skill-searchbar");
  header.append(search, action("inv-chip", l.close, () => close(true)));
  const choices = element("div", "inv-skill-choices");
  const list = element("div", "inv-skill-list");
  menu.append(header, choices, list);
  row.append(element("span", "inv-sort-label", l.filter), picker, clear);
  const exclude = action("inv-chip inv-skill-picker inv-skill-exclude", l.exclude,
    () => excluding && !menu.hidden ? close(true) : open(true));
  const excludedList = element("div", "inv-skill-excluded");
  if (allowExclude) {
    exclude.setAttribute("aria-controls", menu.id);
    exclude.setAttribute("aria-expanded", "false");
    row.append(exclude);
  }
  row.append(count, menu);
  if (allowExclude) row.append(excludedList);

  root.replaceChildren(row);

  function choose(value) {
    if (excluding && !menu.hidden && value) {
      excluded.add(value);
      if (filter === value) filter = "";
    } else {
      filter = value;
    }
    close(true);
    redraw();
  }

  function option(id, name, n, src) {
    const selected = !excluding && filter === id;
    const btn = action(id === ANY || id === NONE || !id ? "inv-chip" : "inv-skill-option", name, () => choose(id));
    btn.dataset.skill = id;
    btn.classList.toggle("active", selected);
    btn.setAttribute("aria-pressed", String(selected));
    if (src) btn.prepend(icon(src));
    btn.append(element("small", "", n));
    return btn;
  }

  const collapsed = new Set();
  function listSkills() {
    const query = search.value.trim().toLocaleLowerCase();
    choices.hidden = excluding || !!query;
    const sections = new Map();
    for (const group of index.groups) {
      const key = group.own ? l.mine : group.job || l.other;
      if (query && ![group.name, key, group.job].some(s => s?.toLocaleLowerCase().includes(query))) continue;
      if (!sections.has(key)) sections.set(key, []);
      sections.get(key).push(group);
    }
    list.replaceChildren();
    if (!sections.size) list.append(element("div", "empty-note", l.empty));
    for (const [key, groups] of sections) {
      const section = element("details");
      section.open = !!query || groups.some(g => g.id === filter) ||
        (!collapsed.has(key) && (key === l.mine || !list.childElementCount));
      const summary = element("summary", "", key);
      const unique = new Set(groups.flatMap(g => g.items));
      summary.append(element("small", "", l.count(unique.size)));
      const options = element("div", "inv-skill-options");
      for (const g of groups) options.append(option(g.id, g.name, g.items.length, g.icon));
      section.append(summary, options);
      section.ontoggle = () => {
        if (query || !section.isConnected) return;
        if (section.open) collapsed.delete(key);
        else collapsed.add(key);
      };
      list.append(section);
    }
    list.scrollTop = 0;
  }

  function outside(event) {
    if (!row.contains(event.target)) close();
  }

  function close(focus = false) {
    menu.hidden = true;
    picker.setAttribute("aria-expanded", "false");
    exclude.setAttribute("aria-expanded", "false");
    exclude.classList.remove("active");
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("focusin", outside, true);
    if (focus) (excluding ? exclude : picker).focus({ preventScroll: true });
  }

  function open(excludeMode = false) {
    excluding = excludeMode;
    search.value = "";
    menu.hidden = false;
    picker.setAttribute("aria-expanded", String(!excluding));
    exclude.setAttribute("aria-expanded", String(excluding));
    exclude.classList.toggle("active", excluding);
    search.placeholder = excluding ? l.exclude : l.search;
    search.setAttribute("aria-label", search.placeholder);
    choices.replaceChildren(option("", l.all, index.items.length), option(ANY, l.boosted, index.boosted.length),
      option(NONE, l.plain, index.plain.length));
    listSkills();
    const selected = list.querySelector(".inv-skill-option.active");
    if (selected) {
      const bottom = selected.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
      if (bottom > 0) list.scrollTop = bottom + 4;
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    if (matchMedia("(pointer:fine)").matches) search.focus({ preventScroll: true });
    menu.scrollIntoView({ block: "nearest" });
  }

  search.oninput = listSkills;
  row.onkeydown = event => {
    if (menu.hidden || event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.target === search && ["Enter", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const first = list.querySelector("details[open] button");
      if (event.key === "Enter") first?.click();
      else first?.focus();
    }
  };

  function refresh(items, hidden = false) {
    close();
    root.hidden = hidden;
    index = indexInventory(items, catalogue, rules, excluded);
    const matches = filtered(index, filter);
    const info = catalogue.get(filter);
    picker.textContent = filter === NONE ? l.plain : filter === ANY ? l.boosted : info?.name || filter || l.all;
    if (info?.icon) picker.prepend(icon(info.icon));
    picker.classList.toggle("active", !!filter);
    clear.hidden = !filter;
    count.textContent = filter ? l.count(matches.length + " / " + index.items.length) :
      l.skills(index.groups.length) + " · " + l.count(index.items.length);
    if (allowExclude) {
      excludedList.replaceChildren();
      if (excluded.size) excludedList.append(l.excluded);
      for (const id of excluded) {
        const name = catalogue.get(id)?.name ?? id;
        excludedList.append(action("inv-chip", name + " ×", () => {
          excluded.delete(id);
          redraw();
          exclude.focus({ preventScroll: true });
        }, l.restore + " " + name));
      }
    }
    return matches;
  }

  function renderBag({ items, grouped, grid, pager, scope, cell, afterRender }) {
    refresh(items);
    const { pages } = inventoryPages(index, filter, grouped, l.plain);
    grid.classList.toggle("inv-grouped", grouped);
    pager.showPages(pages.length, scope, page => {
      grid.replaceChildren();
      for (const { group, items: entries, offset } of pages[page] ?? []) {
        let target = grid;
        if (group) {
          const section = element("section", "inv-skill-section");
          section.dataset.skill = group.id;
          const title = element("div", "inv-skill-heading", group.name);
          if (group.icon) title.prepend(icon(group.icon));
          const quantity = group.items.length > entries.length
            ? (offset + 1) + "–" + (offset + entries.length) + " / " + group.items.length
            : group.items.length;
          title.append(element("small", "", l.count(quantity)));
          if (group.own || group.job) {
            title.append(element("span", group.own ? "inv-skill-own" : "inv-skill-job", group.own ? l.mine : group.job));
          }
          target = element("div", "item-grid");
          section.append(title, target);
          grid.append(section);
        }
        target.innerHTML = entries.map(item => {
          const value = index.bonuses.get(item).get(group?.id || filter);
          const badge = value > 0 ? "+" + Math.round(value * 1000) / 10 + "%" : "";
          return cell(item, badge);
        }).join("");
      }
      afterRender();
    });
  }

  return {
    refresh, renderBag, close, sortLabel: l.skill,
    hide() { close(); root.hidden = true; },
    isExcluded(item) {
      if (!excluded.size) return false;
      const bonuses = index.bonuses.get(item) ?? itemBonuses(item, rules);
      return [...bonuses.keys()].some(id => excluded.has(id));
    },
    matches(item) {
      if (!filter) return true;
      const bonuses = index.bonuses.get(item) ?? itemBonuses(item, rules);
      return filter === NONE ? !bonuses.size : filter === ANY ? !!bonuses.size : bonuses.has(filter);
    },
    get active() { return !!filter; },
    get scope() { return [filter, ...excluded].join("/"); },
  };
}
