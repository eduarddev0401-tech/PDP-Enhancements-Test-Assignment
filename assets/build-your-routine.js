import { ThemeEvents, CartAddEvent, CartErrorEvent } from "@theme/events";
import { onAnimationEnd } from "@theme/utilities";

const STORAGE_KEY_PREFIX = "routine_";

/**
 * @param {number} cents
 * @param {string} [currencySymbol]
 */
function formatMoney(cents, currencySymbol = "") {
  const value = (cents / 100).toFixed(2);
  return currencySymbol ? `${currencySymbol}${value}` : value;
}

class BuildYourRoutine extends HTMLElement {
  /** @type {{ productId: string, currency: string, currencySymbol: string, steps: Array<any>, discount_type?: string, discount_value?: number } | null} */
  #config = null;

  /** @type {Map<string, Array<{ productHandle: string, variantId: number, quantity: number, price: number }>>} */
  #selections = new Map();

  /** @type {AbortController | null} */
  #addAbort = null;

  connectedCallback() {
    const sectionId = this.dataset.sectionId;
    const productId = this.dataset.productId;
    if (!sectionId || !productId) return;

    const scriptEl = document.getElementById(`routine-config-${sectionId}`);
    if (!scriptEl?.textContent) return;

    try {
      this.#config = JSON.parse(scriptEl.textContent);
    } catch {
      return;
    }

    this.#loadPersistedSelections();
    this.#bindInputs();
    this.#bindVariantSelects();
    this.#bindAddButton();
    this.#syncUIFromDOM();
    this.#validateAndUpdateSummary();

    const section = this.closest(".shopify-section");
    if (section) {
      section.addEventListener(ThemeEvents.variantUpdate, () => {
        this.#persistSelections();
      });
    }
  }

  disconnectedCallback() {
    this.#addAbort?.abort();
  }

  #loadPersistedSelections() {
    if (!this.#config?.productId) return;
    try {
      const raw = sessionStorage.getItem(
        STORAGE_KEY_PREFIX + this.#config.productId
      );
      if (!raw) return;
      const parsed = JSON.parse(raw);
      this.#selections = new Map(Object.entries(parsed));
    } catch {
    }
  }

  #persistSelections() {
    if (!this.#config?.productId) return;
    try {
      const obj = Object.fromEntries(this.#selections);
      sessionStorage.setItem(
        STORAGE_KEY_PREFIX + this.#config.productId,
        JSON.stringify(obj)
      );
    } catch {
    }
  }

  #bindInputs() {
    this.addEventListener("change", (e) => {
      if (!(e.target instanceof Element)) return;
      const input = e.target.closest("[data-routine-select]");
      if (!(input instanceof HTMLElement)) return;
      const stepId = input.dataset.stepId;
      const productHandle = input.dataset.productHandle;
      if (!stepId || !productHandle) return;
      const variantId = parseInt(input.dataset.variantId || "0", 10);
      const price = parseInt(input.dataset.price || "0", 10) || 0;
      if (!variantId) return;

      if (!this.#config) return;
      const stepConfig = this.#config.steps.find((s) => s.id === stepId);
      if (!stepConfig) return;

      const isMulti = stepConfig.selection_mode === "multi";
      const isChecked =
        input instanceof HTMLInputElement ? input.checked : false;

      if (isMulti) {
        if (isChecked) {
          this.#addSelection(stepId, {
            productHandle,
            variantId,
            quantity: 1,
            price,
          });
        } else {
          this.#removeSelection(stepId, productHandle);
        }
      } else {
        if (isChecked) {
          this.#setSingleSelection(stepId, {
            productHandle,
            variantId,
            quantity: 1,
            price,
          });
        } else {
          this.#removeSelection(stepId, productHandle);
        }
      }

      this.#syncInputsFromState();
      this.#validateAndUpdateSummary();
      this.#persistSelections();
    });
  }

  /**
   * @param {string} stepId
   * @param {{ productHandle: string, variantId: number, quantity: number, price: number }} item
   */
  #addSelection(stepId, item) {
    const list = this.#selections.get(stepId) ?? [];
    if (list.some((i) => i.productHandle === item.productHandle)) return;
    list.push(item);
    this.#selections.set(stepId, list);
  }

  /**
   * @param {string} stepId
   * @param {string} productHandle
   */
  #removeSelection(stepId, productHandle) {
    const list = this.#selections.get(stepId) ?? [];
    this.#selections.set(
      stepId,
      list.filter((i) => i.productHandle !== productHandle)
    );
  }

  /**
   * @param {string} stepId
   * @param {{ productHandle: string, variantId: number, quantity: number, price: number }} item
   */
  #setSingleSelection(stepId, item) {
    this.#selections.set(stepId, [item]);
  }

  #syncInputsFromState() {
    this.querySelectorAll("[data-routine-select]").forEach((input) => {
      if (!(input instanceof HTMLElement)) return;
      const stepId = input.dataset.stepId;
      const productHandle = input.dataset.productHandle;
      if (!stepId || !productHandle) return;
      const list = this.#selections.get(stepId) ?? [];
      const selected = list.some((i) => i.productHandle === productHandle);
      if (input instanceof HTMLInputElement) {
        input.checked = selected;
      }
      if (selected) {
        const item = list.find((i) => i.productHandle === productHandle);
        if (item) {
          input.dataset.variantId = String(item.variantId);
          input.dataset.price = String(item.price);
        }
      }
    });
  }

  #bindVariantSelects() {
    this.addEventListener("change", (e) => {
      if (!(e.target instanceof Element)) return;
      const select = e.target.closest("[data-routine-variant-select]");
      if (!(select instanceof HTMLSelectElement)) return;
      const card = select.closest(".routine-product-card");
      if (!(card instanceof HTMLElement)) return;
      const option = select.options[select.selectedIndex];
      if (!option) return;
      const variantId = parseInt(option.value, 10);
      const price = parseInt(option.dataset.price || "0", 10) || 0;
      const available = option.dataset.available === "true";
      const input = card.querySelector("[data-routine-select]");
      if (input instanceof HTMLElement) {
        input.dataset.variantId = String(variantId);
        input.dataset.price = String(price);
        if (
          input instanceof HTMLInputElement ||
          input instanceof HTMLButtonElement
        ) {
          input.disabled = !available;
          if (!available && input instanceof HTMLInputElement) {
            input.checked = false;
          }
        }
      }
      const priceContainer = card.querySelector("[data-price-container]");
      this.#syncStateFromDOM();
      this.#validateAndUpdateSummary();
      this.#persistSelections();
    });
  }

  #syncStateFromDOM() {
    this.#selections.clear();
    this.querySelectorAll("[data-routine-select]:checked").forEach((input) => {
      if (!(input instanceof HTMLElement)) return;
      const stepId = input.dataset.stepId;
      const productHandle = input.dataset.productHandle;
      if (!stepId || !productHandle) return;
      const variantId = parseInt(input.dataset.variantId || "0", 10);
      const price = parseInt(input.dataset.price || "0", 10) || 0;
      if (!variantId) return;
      if (!this.#config) return;
      const stepConfig = this.#config.steps.find((s) => s.id === stepId);
      if (!stepConfig) return;
      if (stepConfig.selection_mode === "single") {
        this.#selections.set(stepId, [
          { productHandle, variantId, quantity: 1, price },
        ]);
      } else {
        const list = this.#selections.get(stepId) ?? [];
        list.push({ productHandle, variantId, quantity: 1, price });
        this.#selections.set(stepId, list);
      }
    });
  }

  #syncUIFromDOM() {
    this.querySelectorAll("[data-routine-select]").forEach((input) => {
      if (!(input instanceof HTMLElement)) return;
      const stepId = input.dataset.stepId;
      const productHandle = input.dataset.productHandle;
      if (!stepId || !productHandle) return;
      const list = this.#selections.get(stepId) ?? [];
      const item = list.find((i) => i.productHandle === productHandle);
      if (item) {
        if (input instanceof HTMLInputElement) {
          input.checked = true;
        }
        input.dataset.variantId = String(item.variantId);
        input.dataset.price = String(item.price);
      }
    });
  }

  #validate() {
    if (!this.#config?.steps) return false;
    const symbol = this.#config.currencySymbol ?? "";

    for (const step of this.#config.steps) {
      const list = this.#selections.get(step.id) ?? [];
      if (step.required && list.length === 0) return false;
      if (step.selection_mode === "single" && list.length > 1) return false;
      for (const item of list) {
        /** @type {any} */
        const product = step.products?.find(
          /** @param {any} p */(p) => p.handle === item.productHandle
        );
        /** @type {any} */
        const variant = product?.variants?.find(
          /** @param {any} v */(v) => v.id === item.variantId
        );
        if (!variant || !variant.available) return false;
      }
    }
    return true;
  }

  #validateAndUpdateSummary() {
    const valid = this.#validate();
    const btn = this.querySelector("[data-routine-add-button]");
    if (btn instanceof HTMLButtonElement || btn instanceof HTMLInputElement) {
      btn.disabled = !valid;
    }

    let subtotalCents = 0;
    this.#selections.forEach((list) => {
      list.forEach((item) => {
        subtotalCents += item.price * item.quantity;
      });
    });

    if (!this.#config) return;
    const discountType =
      /** @type {string} */ (this.#config.discount_type) || "";
    const discountValue = Number(this.#config.discount_value) || 0;
    let discountCents = 0;
    if (discountType === "percentage" && discountValue > 0) {
      discountCents = Math.round((subtotalCents * discountValue) / 100);
    } else if (discountType === "fixed" && discountValue > 0) {
      discountCents = Math.round(discountValue * 100);
    }
    if (discountCents > subtotalCents) discountCents = subtotalCents;

    const totalCents = subtotalCents - discountCents;
    const symbol = this.#config.currencySymbol ?? "";

    const subtotalEl = this.querySelector("[data-subtotal-display]");
    if (subtotalEl instanceof HTMLElement) {
      subtotalEl.textContent = formatMoney(subtotalCents, symbol);
    }
    const discountEl = this.querySelector("[data-discount-display]");
    if (discountEl instanceof HTMLElement) {
      if (discountCents > 0) {
        discountEl.textContent = `-${formatMoney(discountCents, symbol)}`;
        const discountContainer = discountEl.closest("[data-routine-discount]");
        if (discountContainer instanceof HTMLElement) {
          discountContainer.classList.remove("hidden");
        }
      } else {
        const discountContainer = discountEl.closest("[data-routine-discount]");
        if (discountContainer instanceof HTMLElement) {
          discountContainer.classList.add("hidden");
        }
      }
    }
    const totalEl = this.querySelector("[data-total-display]");
    if (totalEl instanceof HTMLElement) {
      totalEl.textContent = formatMoney(totalCents, symbol);
    }
  }

  #bindAddButton() {
    const btn = this.querySelector("[data-routine-add-button]");
    if (!(btn instanceof HTMLElement)) return;
    btn.addEventListener("click", () => this.#addRoutineToCart());
  }

  async #addRoutineToCart() {
    /** @type {Array<{ id: number, quantity: number }>} */
    const items = [];
    this.#selections.forEach((list) => {
      list.forEach((item) => {
        items.push({ id: item.variantId, quantity: item.quantity });
      });
    });
    if (items.length === 0) return;

    const addBtn = this.querySelector("[data-routine-add-button]");
    const errorEl = this.querySelector("[data-routine-error]");
    if (
      addBtn instanceof HTMLButtonElement ||
      addBtn instanceof HTMLInputElement
    ) {
      addBtn.disabled = true;
    }
    if (errorEl) {
      errorEl.classList.add("build-your-routine__error--hidden");
      errorEl.textContent = "";
    }

    this.#addAbort?.abort();
    this.#addAbort = new AbortController();

    try {
      /** @type {any} */
      const win = window;
      const cartAddUrl = win.Theme?.routes?.cart_add_url ?? "/cart/add.js";
      const res = await fetch(cartAddUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
        signal: this.#addAbort.signal,
      });
      const data = await res.json();

      if (!res.ok) {
        const message =
          data.message || data.description || "Unable to add routine to cart.";
        if (errorEl) {
          errorEl.textContent = message;
          errorEl.classList.remove("build-your-routine__error--hidden");
        }
        const btnId = addBtn instanceof HTMLElement ? addBtn.id ?? "" : "";
        this.dispatchEvent(
          new CartErrorEvent(btnId, message, data.description, data.errors)
        );
        if (
          addBtn instanceof HTMLButtonElement ||
          addBtn instanceof HTMLInputElement
        ) {
          addBtn.disabled = false;
        }
        return;
      }

      const cartRes = await fetch("/cart.js");
      const cart = await cartRes.json();
      const btnId = addBtn instanceof HTMLElement ? addBtn.id ?? "" : "";
      this.dispatchEvent(
        new CartAddEvent(cart, btnId, {
          source: "build-your-routine",
        })
      );

      const cartIcon = document.querySelector(".header-actions__cart-icon");
      const firstSelectedInput = this.querySelector(
        "[data-routine-select]:checked"
      );
      const firstSelectedCard =
        firstSelectedInput instanceof HTMLElement
          ? firstSelectedInput.closest(".routine-product-card")
          : null;
      const productImage =
        firstSelectedCard instanceof HTMLElement
          ? firstSelectedCard.querySelector(".routine-product-card__image")
          : null;
      const imageUrl =
        productImage instanceof HTMLImageElement && productImage.src
          ? productImage.src
          : "";

      if (addBtn instanceof HTMLElement && cartIcon instanceof HTMLElement) {
        if (addBtn.dataset.added !== "true") addBtn.dataset.added = "true";

        const flyToCartElement =
          /** @type {HTMLElement & { source: Element; destination: Element }} */ (
            document.createElement("fly-to-cart")
          );
        flyToCartElement.classList.add("fly-to-cart--main");
        if (imageUrl) {
          flyToCartElement.style.setProperty(
            "background-image",
            `url(${imageUrl})`
          );
        }
        flyToCartElement.style.setProperty("--start-opacity", "0");
        flyToCartElement.source = addBtn;
        flyToCartElement.destination = cartIcon;
        document.body.appendChild(flyToCartElement);

        await onAnimationEnd([addBtn, flyToCartElement]);
        setTimeout(() => {
          if (addBtn instanceof HTMLElement) {
            addBtn.removeAttribute("data-added");
          }
        }, 800);
      }

      if (
        addBtn instanceof HTMLButtonElement ||
        addBtn instanceof HTMLInputElement
      ) {
        addBtn.disabled = false;
      }
      this.#validateAndUpdateSummary();
    } catch (err) {
      if (err?.name === "AbortError") return;
      const message = err?.message || "Network error. Please try again.";
      if (errorEl instanceof HTMLElement) {
        errorEl.textContent = message;
        errorEl.classList.remove("build-your-routine__error--hidden");
      }
      if (
        addBtn instanceof HTMLButtonElement ||
        addBtn instanceof HTMLInputElement
      ) {
        addBtn.disabled = false;
      }
    }
  }
}

if (!customElements.get("build-your-routine")) {
  customElements.define("build-your-routine", BuildYourRoutine);
}
