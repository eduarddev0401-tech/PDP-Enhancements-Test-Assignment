import { Component } from '@theme/component';
import { ThemeEvents, QuantitySelectorUpdateEvent } from '@theme/events';
import { morph } from '@theme/morph';
import { onAnimationEnd, parseIntOrDefault } from '@theme/utilities';

/**
 * @typedef {Object} ProductVariant
 * @property {string|number} [id] - Variant ID
 * @property {string} [title] - Variant title
 * @property {string} [name] - Variant name
 * @property {boolean} [available] - Whether variant is available
 * @property {Object} [featured_media] - Featured media object
 * @property {Object} [featured_media.preview_image] - Preview image data
 * @property {string} [featured_media.preview_image.src] - Image source URL
 * @property {string} [featured_media.alt] - Alt text for the image
 */

/**
 * @typedef {HTMLElement & {
 *   source: Element,
 *   destination: Element,
 *   useSourceSize: string | boolean
 * }} FlyToCart
 */

/**
 * @typedef {Object} StickyAddToCartRefs
 * @property {HTMLElement} stickyBar - The floating bar container
 * @property {HTMLButtonElement} addToCartButton - Sticky bar's button
 * @property {HTMLElement} quantityDisplay - Quantity display container
 * @property {HTMLElement} quantityNumber - Quantity number element
 * @property {HTMLImageElement} productImage - Product image element
 */

/**
 * A custom element that manages a sticky add-to-cart bar.
 * Shows when the main buy buttons scroll out of view.
 *
 * @extends {Component<StickyAddToCartRefs>}
 */
class StickyAddToCartComponent extends Component {
  requiredRefs = ['stickyBar', 'addToCartButton', 'quantityDisplay', 'quantityNumber'];

  /** @type {IntersectionObserver | null} */
  #buyButtonsIntersectionObserver = null;

  /** @type {IntersectionObserver | null} */
  #mainBottomObserver = null;

  /** @type {number | undefined} */
  #resetTimeout;

  /** @type {boolean} */
  #isStuck = false;

  /** @type {number | null} */
  #animationTimeout = null;

  /** @type {AbortController} */
  #abortController = new AbortController();

  /** @type {HTMLButtonElement | null} */
  #targetAddToCartButton = null;

  /** @type {number} */
  #currentQuantity = 1;

  /** @type {boolean} */
  #hiddenByBottom = false;

  connectedCallback() {
    super.connectedCallback();

    this.#setupIntersectionObserver();

    const { signal } = this.#abortController;
    const target = this.closest('.shopify-section');
    target?.addEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate, { signal });
    target?.addEventListener(ThemeEvents.variantSelected, this.#handleVariantSelected, { signal });

    document.addEventListener(ThemeEvents.cartUpdate, this.#handleCartAddComplete, { signal });
    document.addEventListener(ThemeEvents.cartError, this.#handleCartAddComplete, { signal });
    document.addEventListener(ThemeEvents.quantitySelectorUpdate, this.#handleQuantityUpdate, { signal });

    this.#setupStickyQuantityListeners(signal);
    this.#getInitialQuantity();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#buyButtonsIntersectionObserver?.disconnect();
    this.#mainBottomObserver?.disconnect();
    this.#abortController.abort();
    if (this.#animationTimeout) {
      clearTimeout(this.#animationTimeout);
    }
  }

  /**
   * Sets up the IntersectionObserver to watch the buy buttons visibility
   */
  #setupIntersectionObserver() {
    const productForm = this.#getProductForm();
    if (!productForm) return;

    const buyButtonsBlock = productForm.closest('.buy-buttons-block');
    if (!buyButtonsBlock) return;

    // In themes migrated from 2.0, the footer element doesn't exist
    const footer = document.querySelector('footer') ?? document.querySelector('[class*="footer-group"]');
    if (!footer) return;

    // Observer for buy buttons visibility
    this.#buyButtonsIntersectionObserver = new IntersectionObserver((entries) => {
      const [entry] = entries;
      if (!entry) return;

      // Only show sticky bar if buy buttons have been scrolled past (above viewport)
      if (!entry.isIntersecting && !this.#isStuck) {
        // Check if the element is above the viewport (scrolled past) or below (not yet reached)
        const rect = entry.target.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top < 0) {
          // Element is above viewport - show sticky bar
          this.#showStickyBar();
        }
        // If rect.top >= 0, element is below viewport - don't show sticky bar yet
      } else if (entry.isIntersecting && this.#isStuck) {
        this.#hiddenByBottom = false;
        this.#hideStickyBar();
      }
    });

    // Observer for footer visibility - hides sticky bar at page bottom
    this.#mainBottomObserver = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (!entry) return;

        if (entry.isIntersecting && this.#isStuck) {
          this.#hiddenByBottom = true;
          this.#hideStickyBar();
        } else if (!entry.isIntersecting && this.#hiddenByBottom) {
          // Footer out of view - check if we should show sticky bar again
          const rect = buyButtonsBlock.getBoundingClientRect();
          // Only show if buy buttons are above the viewport (scrolled past)
          if (rect.bottom < 0 || rect.top < 0) {
            this.#hiddenByBottom = false;
            this.#showStickyBar();
          }
        }
      },
      {
        rootMargin: '200px 0px 0px 0px',
      }
    );

    this.#buyButtonsIntersectionObserver.observe(buyButtonsBlock);
    this.#mainBottomObserver.observe(footer);
    this.#targetAddToCartButton = productForm.querySelector('[ref="addToCartButton"]');
  }

  // Public action handlers
  /**
   * Handles the add to cart button click in the sticky bar
   */
  handleAddToCartClick = async () => {
    if (!this.#targetAddToCartButton) return;
    this.#targetAddToCartButton.dataset.puppet = 'true';
    this.#targetAddToCartButton.click();
    const cartIcon = document.querySelector('.header-actions__cart-icon');

    if (this.refs.addToCartButton.dataset.added !== 'true') {
      this.refs.addToCartButton.dataset.added = 'true';
    }

    const productImage = this.querySelector('.sticky-add-to-cart__image-img') ?? this.refs.productImage;
    if (!cartIcon || !this.refs.addToCartButton || !productImage) return;
    if (this.#resetTimeout) clearTimeout(this.#resetTimeout);

    const flyToCartElement = /** @type {FlyToCart} */ (document.createElement('fly-to-cart'));
    const sourceStyles = getComputedStyle(this.refs.productImage);

    flyToCartElement.classList.add('fly-to-cart--sticky');
    flyToCartElement.style.setProperty('background-image', `url(${productImage.src})`);
    flyToCartElement.useSourceSize = 'true';
    flyToCartElement.source = productImage;
    flyToCartElement.destination = cartIcon;

    document.body.appendChild(flyToCartElement);

    await onAnimationEnd([this.refs.addToCartButton, flyToCartElement]);
    this.#resetTimeout = setTimeout(() => {
      this.refs.addToCartButton.removeAttribute('data-added');
    }, 800);
  };

  /**
   * Handles variant update events
   * @param {CustomEvent} event - The variant update event
   */
  #handleVariantUpdate = (event) => {
    if (event.detail.data.productId !== this.dataset.productId) return;

    const variant = event.detail.resource;

    // Get the new sticky add to cart HTML from the server response
    const newStickyAddToCart = event.detail.data.html.querySelector('sticky-add-to-cart');
    if (!newStickyAddToCart) return;

    const newStickyBar = newStickyAddToCart.querySelector('[ref="stickyBar"]');
    if (!newStickyBar) return;

    // Store current visibility state before morphing
    const currentStuck = this.refs.stickyBar.getAttribute('data-stuck') || 'false';
    const variantAvailable = newStickyAddToCart.dataset.variantAvailable;

    // Morph the entire sticky bar content
    morph(this.refs.stickyBar, newStickyBar, { childrenOnly: true });

    // Restore visibility state after morphing
    this.refs.stickyBar.setAttribute('data-stuck', currentStuck);
    this.dataset.variantAvailable = variantAvailable;

    // Update the dataset attributes with new variant info
    if (variant && variant.id) {
      this.dataset.currentVariantId = variant.id;
    }

    // Re-cache the target add to cart button after morphing
    const productForm = this.#getProductForm();
    if (productForm) {
      this.#targetAddToCartButton = productForm.querySelector('[ref="addToCartButton"]');
    }

    if (variant == null) {
      this.#handleVariantUnavailable();
    }
    const stickyInput = this.#getStickyQuantityInput();
    if (stickyInput) {
      const qty = parseIntOrDefault(stickyInput.value, 1);
      this.#currentQuantity = qty;
      const mainInput = this.#getMainFormQuantityInput();
      if (mainInput) mainInput.value = String(qty);
    }
    this.#updateButtonText();
  };

  /**
   * Handles variant selected events
   * @param {CustomEvent} event - The variant selected event
   */
  #handleVariantSelected = (event) => {
    // The variant update event will follow and handle all updates via morph
    // We just update the dataset here for tracking
    const variantId = event.detail.resource?.id;
    if (!variantId) return;
    this.dataset.currentVariantId = variantId;
  };

  /**
   * Updates the variant title based on selected options when the variant is unavailable
   */
  #handleVariantUnavailable = () => {
    this.dataset.currentVariantId = '';
    const variantTitleElement = this.querySelector('.sticky-add-to-cart__variant');
    const productId = this.dataset.productId;
    const variantPicker = document.querySelector(`variant-picker[data-product-id="${productId}"]`);
    if (!variantTitleElement || !variantPicker) return;

    const selectedOptions = Array.from(variantPicker.querySelectorAll('input:checked'))
      .map((option) => /** @type {HTMLInputElement} */ (option).value)
      .filter((value) => value !== '')
      .join(' / ');
    if (!selectedOptions) return;
    variantTitleElement.textContent = selectedOptions;
  };

  /**
   * Handles cart add complete (success or error) - resets puppet flag
   * @param {CustomEvent} _event - The cart event (unused)
   */
  #handleCartAddComplete = (_event) => {
    // Reset the puppet flag after cart operation
    if (this.#targetAddToCartButton) {
      this.#targetAddToCartButton.dataset.puppet = 'false';
    }
  };

  /**
   * Handles quantity selector update events (from main form quantity selector)
   * @param {QuantitySelectorUpdateEvent} event - The quantity update event
   */
  #handleQuantityUpdate = (event) => {
    // Only respond to product page quantity selector updates, not cart drawer
    if (event.detail.cartLine) return;

    this.#currentQuantity = event.detail.quantity;
    const stickyInput = this.#getStickyQuantityInput();
    if (stickyInput) {
      stickyInput.value = String(this.#currentQuantity);
    }
    this.#updateButtonText();
  };

  /**
   * Sets up event delegation for sticky bar quantity controls (survives morph)
   * @param {AbortSignal} signal
   */
  #setupStickyQuantityListeners(signal) {
    this.addEventListener(
      'click',
      (e) => {
        const btn = e.target?.closest?.('.sticky-add-to-cart__quantity-btn');
        if (!btn || !this.contains(btn)) return;
        const step = btn.classList.contains('quantity-plus') ? 1 : -1;
        this.#applyStickyQuantityDelta(step);
      },
      { signal }
    );
    this.addEventListener(
      'change',
      (e) => {
        if (e.target?.classList?.contains('sticky-add-to-cart__quantity-input')) {
          this.#applyStickyQuantityFromInput(/** @type {HTMLInputElement} */ (e.target));
        }
      },
      { signal }
    );
  }

  /**
   * Returns the current sticky quantity wrapper (safe after morph)
   * @returns {HTMLElement | null}
   */
  #getStickyQuantityWrapper() {
    return this.querySelector('.sticky-add-to-cart__quantity.quantity-selector-wrapper');
  }

  /**
   * Returns the current sticky quantity input (safe after morph)
   * @returns {HTMLInputElement | null}
   */
  #getStickyQuantityInput() {
    return this.querySelector('.sticky-add-to-cart__quantity-input');
  }

  /**
   * Reads min, step, max from sticky quantity wrapper data attributes
   * @returns {{ min: number, step: number, max: number | null }}
   */
  #getStickyConstraints() {
    const wrapper = this.#getStickyQuantityWrapper();
    const min = parseIntOrDefault(wrapper?.dataset?.min, 1);
    const step = parseIntOrDefault(wrapper?.dataset?.step, 1);
    const max = wrapper?.dataset?.max != null ? parseIntOrDefault(wrapper.dataset.max, null) : null;
    return { min, step, max };
  }

  /**
   * Gets the main product form's quantity input so add-to-cart uses the same quantity
   * @returns {HTMLInputElement | null}
   */
  #getMainFormQuantityInput() {
    const form = this.#getProductForm();
    return form?.querySelector?.('input[name="quantity"]') ?? null;
  }

  /**
   * Applies a quantity change by delta (e.g. +1 or -1) from sticky minus/plus
   * @param {number} delta
   */
  #applyStickyQuantityDelta(delta) {
    const constraints = this.#getStickyConstraints();
    const input = this.#getStickyQuantityInput();
    if (!input) return;
    const current = parseIntOrDefault(input.value, constraints.min);
    const effectiveMax = constraints.max ?? Infinity;
    const next = Math.min(effectiveMax, Math.max(constraints.min, current + constraints.step * delta));
    const value = Math.round(next);
    this.#applyStickyQuantity(value);
  }

  /**
   * Applies quantity from sticky input (on change/blur): validate, clamp, sync
   * @param {HTMLInputElement} input
   */
  #applyStickyQuantityFromInput(input) {
    const constraints = this.#getStickyConstraints();
    const raw = parseInt(input.value, 10);
    const value = Number.isNaN(raw) ? constraints.min : raw;
    const effectiveMax = constraints.max ?? Infinity;
    let clamped = Math.min(effectiveMax, Math.max(constraints.min, value));
    if ((clamped - constraints.min) % constraints.step !== 0) {
      clamped = constraints.min + Math.round((clamped - constraints.min) / constraints.step) * constraints.step;
      clamped = Math.min(effectiveMax, Math.max(constraints.min, clamped));
    }
    this.#applyStickyQuantity(clamped);
  }

  /**
   * Sets quantity across sticky input, main form, internal state, and dispatches event
   * @param {number} quantity
   */
  #applyStickyQuantity(quantity) {
    const stickyInput = this.#getStickyQuantityInput();
    const mainInput = this.#getMainFormQuantityInput();
    if (stickyInput) stickyInput.value = String(quantity);
    if (mainInput) mainInput.value = String(quantity);
    this.#currentQuantity = quantity;
    this.#updateButtonText();
    this.dispatchEvent(new QuantitySelectorUpdateEvent(quantity, undefined));
  }

  /**
   * Shows the sticky bar with animation
   */
  #showStickyBar() {
    const { stickyBar } = this.refs;
    this.#isStuck = true;
    stickyBar.dataset.stuck = 'true';
  }

  /**
   * Hides the sticky bar with animation
   */
  #hideStickyBar() {
    const { stickyBar } = this.refs;
    this.#isStuck = false;
    stickyBar.dataset.stuck = 'false';
  }

  // Helper methods
  /**
   * Gets the product form element
   * @returns {HTMLElement | null}
   */
  #getProductForm() {
    const productId = this.dataset.productId;
    if (!productId) return null;

    const sectionElement = this.closest('.shopify-section');
    if (!sectionElement) return null;

    const sectionId = sectionElement.id.replace('shopify-section-', '');
    return document.querySelector(
      `#shopify-section-${sectionId} product-form-component[data-product-id="${productId}"]`
    );
  }

  /**
   * Gets the initial quantity from the data attribute
   */
  #getInitialQuantity() {
    this.#currentQuantity = parseInt(this.dataset.initialQuantity || '1') || 1;
    this.#updateButtonText();
  }

  /**
   * Updates the button text to include quantity (queries current DOM so it works after morph)
   */
  #updateButtonText() {
    const bar = this.refs.stickyBar;
    const quantityDisplay = bar?.querySelector('.sticky-add-to-cart__quantity-badge-wrap') ?? this.refs.quantityDisplay;
    const quantityNumber = bar?.querySelector('.sticky-add-to-cart__quantity-badge') ?? this.refs.quantityNumber;
    const addToCartButton = bar?.querySelector('.sticky-add-to-cart__button') ?? this.refs.addToCartButton;

    if (!addToCartButton || !quantityDisplay || !quantityNumber) return;

    const available = !addToCartButton.disabled;

    quantityNumber.textContent = this.#currentQuantity.toString();

    if (available && this.#currentQuantity > 1) {
      quantityDisplay.style.display = 'inline';
    } else {
      quantityDisplay.style.display = 'none';
    }
  }
}

if (!customElements.get('sticky-add-to-cart')) {
  customElements.define('sticky-add-to-cart', StickyAddToCartComponent);
}
