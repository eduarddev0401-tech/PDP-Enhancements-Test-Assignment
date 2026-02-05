# PDP Enhancement Features

Hey! This repo contains three features I built for the product detail page. They're all working together and use Shopify's metafields/metaobjects to drive the content, so everything's data-driven and manageable through the admin.

## What's Included

### 1. Build Your Routine
An accordion-style bundle builder where customers can pick products for each step of their routine. Supports single/multi-select per step, required/optional steps, and shows a running total with discount support.

**Files:**
- `sections/build-your-routine.liquid`
- `snippets/routine-product-card.liquid`
- `assets/build-your-routine.js`

### 2. Variant-Aware Benefits & Ingredients
A tabbed panel that updates automatically when variants change. Shows benefits, ingredients, and how-to-use content that can be different per variant.

**Files:**
- `sections/product-benefits-ingredients.liquid`
- `assets/product-benefits-ingredients.js`

### 3. Sticky Add-to-Cart Bar
The existing sticky bar already had most of what we needed, but I enhanced it to sync quantity changes with the main form and handle variant updates properly.

**Files:**
- `sections/product-information.liquid` (already existed, enhanced)
- `assets/sticky-add-to-cart.js` (already existed, enhanced)

## Setup

### Adding Sections to Product Template

The sections are already added to `templates/product.json`, but if you need to add them manually:

1. Open `templates/product.json`
2. Add these sections in the `sections` object:

```json
"product-benefits-ingredients": {
  "type": "product-benefits-ingredients",
  "settings": {
    "heading": "Product details",
    "heading_size": "h2"
  }
},
"build-your-routine": {
  "type": "build-your-routine",
  "settings": {
    "heading": "Build your routine",
    "add_button_label": "Add routine to cart"
  }
}
```

The sticky add-to-cart is part of the `product-information` section, so it's already there.

### Metafields Setup

#### Build Your Routine

You'll need to create two metaobject definitions in Shopify Admin:

**1. `routine` metaobject:**
- `steps` (list of `routine_step`)
- `discount_type` (single line text) - optional, values: "percentage" or "fixed"
- `discount_value` (number) - optional

**2. `routine_step` metaobject:**
- `order` (number) - for sorting steps
- `title` (single line text)
- `description` (multi-line text) - optional
- `products` (list of product references)
- `selection_mode` (single line text) - "single" or "multi"
- `required` (boolean) - defaults to true

**3. Product metafield:**
- Namespace: `custom`
- Key: `build_your_routine`
- Type: `metaobject_reference` → reference to `routine`

Then create a routine entry, add your steps, and link it to products via the metafield.

#### Benefits & Ingredients

These are simpler - just create metafields on products and/or variants:

**Product/Variant metafields:**
- `custom.benefits` (rich text)
- `custom.ingredients` (rich text)
- `custom.how_to_use` (rich text)

The section checks variant metafields first, then falls back to product metafields. Tabs only show if content exists, so if a variant doesn't have ingredients, that tab won't appear.

**Pro tip:** Use rich text metafields, not single line text. The Liquid uses `metafield_tag` which handles rich text properly. If you use `.value` you'll get JSON, which is annoying.

## How It Works

### Build Your Routine

The routine state is stored in `sessionStorage` keyed by product ID, so selections persist if someone navigates away and comes back. When they click "Add routine to cart", it batches all selected items into one `/cart/add.js` call.

The discount calculation happens client-side and is shown in the UI, but Shopify doesn't apply discounts to individual items in the cart - you'd need Shopify Functions for that. So the cart will show individual item prices, not the discounted bundle price. This is a known limitation.

### Variant Updates

Both the benefits panel and sticky bar listen for `variant:update` events. The benefits panel tries to use the HTML that's already fetched by the variant picker (smart, right?) so it updates instantly without another network request. Falls back to fetching if needed.

The sticky bar uses morphing to update content, which is pretty slick - no full re-render needed.

### State Management

- **Routine selections:** `sessionStorage` (survives navigation, cleared on browser close)
- **Variant state:** Managed by existing theme components, we just listen to events
- **Cart state:** Standard Shopify cart, we dispatch events so other components can react

## Assumptions I Made

1. **Metafield structure:** Assumed metaobjects follow Shopify's standard structure. The Liquid handles both `.value` and direct property access because Shopify's API can be inconsistent.

2. **Theme events:** Relied on the existing `ThemeEvents.variantUpdate` system. If your theme doesn't have this, you'll need to add it or modify the listeners.

3. **Cart drawer:** The fly-to-cart animation assumes there's a `.header-actions__cart-icon` element. If your theme uses a different selector, update it in `build-your-routine.js`.

4. **Browser support:** Used modern JS (classes, async/await, Map). Should work in all modern browsers, but IE11 is out.

5. **Accessibility:** Added ARIA labels, keyboard navigation for tabs, and screen reader announcements. Should be pretty solid, but always test with actual screen readers.

## Known Limitations & Tradeoffs

**Discount display vs. cart reality:**
The routine shows a discounted total, but Shopify adds items at their regular prices. To actually apply discounts, you'd need Shopify Functions (Scripts are deprecated). I chose to show the discount in the UI anyway because it's useful feedback, even if the cart doesn't reflect it.

**Why routine prices can differ from cart prices:**
The routine displays each product's price from Liquid at page render (e.g. $37.00). When items are added to the cart, Shopify applies any **cart-level or checkout-level discounts** (automatic discounts, discount codes, or apps). So the cart may show a lower price (e.g. $27.75) per item. That's expected: we can't know the final discounted price until the cart is calculated. If your store uses cart discounts, add a short "Price disclaimer" in the Build Your Routine section settings (e.g. "Final price may include discounts at checkout") so customers aren't surprised.

**Session storage:**
Selections persist in `sessionStorage`, which is great for UX but means they're lost if someone closes the browser. Could use `localStorage` instead, but then you'd need cleanup logic for old data.

**Variant update HTML reuse:**
The benefits panel tries to reuse HTML from variant picker fetches. This works great when the variant picker fetches the full page, but if it only fetches specific sections, the fallback fetch kicks in. Not a problem, just slightly less optimal.

**No server-side validation:**
All validation happens client-side. If someone bypasses the JS (unlikely but possible), invalid selections could be added. The cart API will reject unavailable variants, so worst case is a failed add-to-cart.

**Price formatting:**
Uses a simple `formatMoney` function. If your store needs complex currency formatting, you might want to use Shopify's `money` filter or a more robust formatter.

## Testing

To test everything:

1. **Build Your Routine:**
   - Create a product with a routine metafield
   - Add some products to routine steps
   - Try single-select vs multi-select steps
   - Test required vs optional steps
   - Check that selections persist after navigation
   - Verify the fly-to-cart animation works

2. **Benefits & Ingredients:**
   - Add metafields to a product with variants
   - Switch variants and watch the tabs update
   - Test with variants that have different content
   - Try keyboard navigation (arrow keys, Home, End)

3. **Sticky Add-to-Cart:**
   - Scroll down on a product page
   - Change quantity in sticky bar, verify main form updates
   - Change quantity in main form, verify sticky bar updates
   - Switch variants and verify sticky bar updates

## Code Organization

Everything follows the existing theme structure:
- Sections in `sections/`
- Snippets in `snippets/`
- JS in `assets/`
- Styles are embedded in section files (keeps things together)

The JS uses ES6 classes and follows the existing theme patterns. I tried to match the code style of the existing theme files, so it should feel consistent.