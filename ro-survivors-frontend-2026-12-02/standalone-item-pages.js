// Keep only one page of icons and their event handlers in the DOM. The caller
// still owns the complete filtered list and any selections across pages.
export function createItemPages(grid, translate, size = 48) {
  const bar = document.createElement("div");
  bar.id = grid.id + "-pages";
  bar.className = "item-pages";
  bar.hidden = true;
  bar.innerHTML = `<button type="button" class="inv-chip" data-prev>‹</button>
    <select></select>
    <button type="button" class="inv-chip" data-next>›</button>`;
  document.getElementById(bar.id)?.remove();
  grid.before(bar);
  const [prev, select, next] = bar.children;
  prev.setAttribute("aria-label", translate("Página anterior", "Previous page", "上一頁", "Página anterior", "前のページ"));
  next.setAttribute("aria-label", translate("Página siguiente", "Next page", "下一頁", "Próxima página", "次のページ"));
  select.setAttribute("aria-label", translate("Página", "Page", "頁碼", "Página", "ページ"));
  let page = 0, previousScope, pageCount = 0, paint;

  function move(index) {
    if (index < 0 || index >= pageCount || index === page) return false;
    page = index;
    grid.scrollTop = 0;
    paint();
    return true;
  }
  prev.onclick = () => move(page - 1);
  next.onclick = () => move(page + 1);
  select.onchange = () => move(select.selectedIndex);

  function showPages(count, scope, render) {
    if (scope !== previousScope || page >= count) {
      page = scope !== previousScope ? 0 : Math.max(0, count - 1);
      grid.scrollTop = 0;
      previousScope = scope;
    }
    if (count !== pageCount) {
      pageCount = count;
      bar.hidden = count <= 1;
      select.replaceChildren();
      if (count > 1) {
        for (let n = 1; n <= count; n++) select.add(new Option(`${n} / ${count}`));
      }
    }
    paint = () => {
      prev.disabled = page === 0;
      next.disabled = page + 1 >= count;
      select.selectedIndex = page;
      render(page);
    };
    paint();
  }
  function show(items, scope, render) {
    showPages(Math.ceil(items.length / size), scope, index => render(items.slice(index * size, (index + 1) * size)));
  }
  return {show, showPages, step: delta => move(page + delta), get multiple() { return pageCount > 1; }};
}
