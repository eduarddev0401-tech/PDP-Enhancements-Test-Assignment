import { ThemeEvents } from "@theme/events";

const TABLIST_SELECTOR = ".product-benefits-ingredients__tablist";
const TAB_SELECTOR = ".product-benefits-ingredients__tab";
const PANEL_SELECTOR = ".product-benefits-ingredients__panel";
const LIVE_SELECTOR = ".product-benefits-ingredients__live";

class ProductBenefitsIngredients extends HTMLElement {
  /** @type {AbortController | null} */
  #abortController = null;

  /** @type {string | null} */
  #activeTab = null;

  connectedCallback() {
    const sectionId = this.dataset.sectionId;
    const productId = this.dataset.productId;
    const productHandle = this.dataset.productHandle;
    if (!sectionId || !productId || !productHandle) return;

    this.#activeTab = this.#getInitialActiveTab();
    this.#bindTabs();

    this.#abortController = new AbortController();
    const { signal } = this.#abortController;
    document.addEventListener(
      ThemeEvents.variantUpdate,
      this.#onVariantUpdate,
      { signal }
    );
  }

  disconnectedCallback() {
    this.#abortController?.abort();
  }

  #getInitialActiveTab() {
    const active = this.querySelector(`${TAB_SELECTOR}[aria-selected="true"]`);
    return active instanceof HTMLElement ? active.dataset.tab ?? null : null;
  }

  #bindTabs() {
    this.addEventListener("click", this.#onClick);
    this.addEventListener("keydown", this.#onKeydown);
  }

  /** @param {MouseEvent} e */
  #onClick = (e) => {
    if (!(e.target instanceof Element)) return;
    const tab = e.target.closest(TAB_SELECTOR);
    if (!(tab instanceof HTMLElement)) return;
    const tabKey = tab.dataset.tab;
    if (!tabKey) return;
    e.preventDefault();
    this.#selectTab(tabKey);
  };

  /** @param {KeyboardEvent} e */
  #onKeydown = (e) => {
    const tablist = this.querySelector(TABLIST_SELECTOR);
    const tabs = Array.from(this.querySelectorAll(TAB_SELECTOR));
    if (!tablist || !tabs.length) return;

    if (!(e.target instanceof Element)) return;
    const current = e.target.closest(TAB_SELECTOR);
    if (!current || !tabs.includes(current)) return;

    let next = null;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowUp":
        e.preventDefault();
        next = tabs[tabs.indexOf(current) - 1] ?? tabs[tabs.length - 1];
        break;
      case "ArrowRight":
      case "ArrowDown":
        e.preventDefault();
        next = tabs[tabs.indexOf(current) + 1] ?? tabs[0];
        break;
      case "Home":
        e.preventDefault();
        next = tabs[0];
        break;
      case "End":
        e.preventDefault();
        next = tabs[tabs.length - 1];
        break;
      default:
        return;
    }
    if (next instanceof HTMLElement) {
      next.focus();
      const tabKey = next.dataset.tab;
      if (tabKey) {
        this.#selectTab(tabKey);
      }
    }
  };

  /**
   * @param {string} tabKey
   */
  #selectTab(tabKey) {
    const tabs = this.querySelectorAll(TAB_SELECTOR);
    const panels = this.querySelectorAll(PANEL_SELECTOR);
    tabs.forEach((tab) => {
      if (!(tab instanceof HTMLElement)) return;
      const isActive = tab.dataset.tab === tabKey;
      tab.setAttribute("aria-selected", isActive ? "true" : "false");
      tab.setAttribute("tabindex", isActive ? "0" : "-1");
      tab.classList.toggle(
        "product-benefits-ingredients__tab--active",
        isActive
      );
    });
    panels.forEach((panel) => {
      if (!(panel instanceof HTMLElement)) return;
      const isActive = panel.dataset.panel === tabKey;
      panel.classList.toggle(
        "product-benefits-ingredients__panel--active",
        isActive
      );
      panel.hidden = !isActive;
    });
    this.#activeTab = tabKey;
  }

  /** @param {CustomEvent} e */
  #onVariantUpdate = async (e) => {
    const productId = this.dataset.productId;
    const sectionId = this.dataset.sectionId;
    const productHandle = this.dataset.productHandle;
    if (!productId || !sectionId || !productHandle) return;
    if (e.detail?.data?.productId !== productId) return;

    const variant = e.detail?.resource;
    const variantId = variant?.id;
    if (!variantId) return;

    let newWrapper = null;
    if (e.detail?.data?.html) {
      newWrapper = e.detail.data.html.querySelector(
        `product-benefits-ingredients[data-section-id="${sectionId}"]`
      );
    }

    if (!newWrapper) {
      const url = `${window.location.origin}/products/${productHandle}?variant=${variantId}&section_id=${sectionId}`;
      this.#abortController?.abort();
      this.#abortController = new AbortController();

      try {
        const res = await fetch(url, { signal: this.#abortController.signal });
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        newWrapper = doc.querySelector(
          `product-benefits-ingredients[data-section-id="${sectionId}"]`
        );
      } catch (err) {
        if (err?.name === "AbortError") return;
        console.error(
          "Product benefits & ingredients: failed to update content",
          err
        );
        return;
      }
    }

    if (!newWrapper) return;

    const container = this;
    const newContent = newWrapper.innerHTML;
    const previousActive = this.#activeTab;

    container.innerHTML = newContent;
    this.#bindTabs();

    const tabs = this.querySelectorAll(TAB_SELECTOR);
    const tabKeys = [];
    for (const tab of tabs) {
      if (tab instanceof HTMLElement && tab.dataset.tab) {
        tabKeys.push(tab.dataset.tab);
      }
    }
    const activeTab =
      previousActive && tabKeys.includes(previousActive)
        ? previousActive
        : tabKeys[0] ?? null;
    if (activeTab) {
      this.#selectTab(activeTab);
    }

    const live = this.querySelector(LIVE_SELECTOR);
    if (live instanceof HTMLElement) {
      live.hidden = false;
      live.textContent = live.dataset.updatedText ?? "Content updated";
      setTimeout(() => {
        live.hidden = true;
      }, 500);
    }
  };
}

if (!customElements.get("product-benefits-ingredients")) {
  customElements.define(
    "product-benefits-ingredients",
    ProductBenefitsIngredients
  );
}
