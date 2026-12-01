/* Admin dashboard: live notice preview and delete confirmation. */
(function () {
  "use strict";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const NEW_FOR_DAYS = 7;

  document.querySelectorAll("form[data-confirm]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
    });
  });

  const form = document.querySelector("[data-notice-form]");
  if (!form) return;
  const $ = (name) => document.querySelector(`[data-preview-${name}]`);
  const title = form.elements.title, category = form.elements.category, date = form.elements.published_on;
  const localToday = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

  function update() {
    const text = title.value.trim();
    $("title").textContent = text || "The notice title appears here";
    $("title").classList.toggle("placeholder", !text);
    $("tag").textContent = category.options[category.selectedIndex].text;
    $("tag").dataset.category = category.value;
    const value = /^\d{4}-\d{2}-\d{2}$/.test(date.value) ? date.value : localToday();
    const [, m, d] = value.split("-");
    $("day").textContent = d;
    $("month").textContent = MONTHS[+m - 1];
    const age = Math.round((Date.parse(localToday()) - Date.parse(value)) / 86400000);
    $("new").hidden = !(age >= 0 && age < NEW_FOR_DAYS);
    $("when").textContent = age < 0
      ? `Hidden until ${+d} ${MONTHS[+m - 1]}. It appears on the notice board that morning.`
      : age < NEW_FOR_DAYS ? `Shows on the notice board and the home page with a “New” tag.` : `Shows on the notice board without the “New” tag.`;
  }
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  update();
})();
