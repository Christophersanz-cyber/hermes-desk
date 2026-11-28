/** Keep Pack settings cards inside their grid cell in the Your Imagination webview. */
export const IMAGINATION_PACK_CSS = `
[data-mybot-pack-panel] {
  min-width: 0 !important;
  overflow: auto !important;
  box-sizing: border-box !important;
}
[data-mybot-pack-grid] {
  display: grid !important;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)) !important;
  gap: 12px !important;
  align-items: stretch !important;
  min-width: 0 !important;
  width: 100% !important;
  box-sizing: border-box !important;
}
[data-mybot-pack-card] {
  display: flex !important;
  flex-direction: column !important;
  gap: 8px !important;
  min-width: 0 !important;
  max-width: 100% !important;
  overflow: hidden !important;
  box-sizing: border-box !important;
  position: relative !important;
}
[data-mybot-pack-card] > * {
  min-width: 0 !important;
  max-width: 100% !important;
}
[data-mybot-pack-actions] {
  display: flex !important;
  flex-wrap: wrap !important;
  align-items: center !important;
  justify-content: flex-end !important;
  gap: 8px !important;
  margin-top: auto !important;
  min-width: 0 !important;
  max-width: 100% !important;
  position: static !important;
  right: auto !important;
  top: auto !important;
}
[data-mybot-pack-actions] button,
[data-mybot-pack-actions] a {
  flex: none !important;
  position: static !important;
}
`.trim();

export const IMAGINATION_PACK_SCRIPT = `(() => {
  const mark = (node, name) => { if (node && node.setAttribute) node.setAttribute(name, ""); };
  const looksLikeCard = (node) => {
    if (!(node instanceof HTMLElement)) return false;
    const text = (node.innerText || "").replace(/\\s+/g, " ").trim();
    if (text.length < 8 || text.length > 900) return false;
    const buttons = [...node.querySelectorAll("button, a")].map((el) => (el.textContent || "").trim());
    return buttons.some((label) => /^open$/i.test(label)) || /\\binstalled\\b/i.test(text);
  };
  const apply = () => {
    const heading = [...document.querySelectorAll("h1, h2, h3, h4, header, div, section")].find((el) => {
      const text = (el.childNodes.length ? [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent || "").join("") : el.textContent || "").replace(/\\s+/g, " ").trim();
      return /^pack settings$/i.test(text) || (text.startsWith("Pack settings") && text.length < 28);
    });
    const panel = heading instanceof HTMLElement
      ? heading.closest("aside, dialog, [role='dialog'], section, div")
      : null;
    if (!(panel instanceof HTMLElement)) return;
    mark(panel, "data-mybot-pack-panel");
    const cards = [...panel.querySelectorAll("article, li, section, div")].filter(looksLikeCard);
    if (!cards.length) return;
    let grid = cards[0].parentElement;
    if (grid instanceof HTMLElement) mark(grid, "data-mybot-pack-grid");
    for (const card of cards) {
      if (!(card instanceof HTMLElement)) continue;
      mark(card, "data-mybot-pack-card");
      const actionHost = [...card.querySelectorAll("div, footer, p")].find((el) => {
        const labels = [...el.querySelectorAll("button, a, span")].map((item) => (item.textContent || "").trim());
        return labels.some((label) => /^(open|installed)$/i.test(label));
      }) || card;
      if (actionHost instanceof HTMLElement) mark(actionHost, "data-mybot-pack-actions");
    }
  };
  apply();
  if (!window.__mybotPackWatch) {
    window.__mybotPackWatch = new MutationObserver(() => apply());
    window.__mybotPackWatch.observe(document.documentElement, { childList: true, subtree: true });
  }
})();`;

export function imaginationPackFix(): { css: string; script: string } {
  return { css: IMAGINATION_PACK_CSS, script: IMAGINATION_PACK_SCRIPT };
}
