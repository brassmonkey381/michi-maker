/**
 * stripe-checkout — creates Stripe-hosted surfaces for the signed-in user:
 *
 *  POST { action: 'checkout', lookupKey, returnUrl, binderId? } → { url }
 *    A Checkout Session for one of our catalog lookup_keys (michi_pro_monthly, michi_pro_yearly,
 *    michi_vip_monthly, michi_vip_yearly, michi_binder_pdf). Subscription vs one-time mode is
 *    derived from the price. Carries client_reference_id = the Supabase user id; subscriptions
 *    also get metadata so renewal webhooks can resolve the user without a DB lookup.
 *
 *  POST { action: 'change_plan', lookupKey } → { ok, charged, invoiceUrl }
 *    Moves the EXISTING subscription onto a new price and charges exactly the previewed
 *    whole-month figure (invoice item + proration_behavior 'none'). Charges BEFORE switching, so
 *    a declined card never yields a free upgrade. Upgrades only; downgrades go to the portal.
 *
 *  POST { action: 'preview_change', lookupKey } → { preview }
 *    READ-ONLY: what moving the user's existing subscription onto that price costs today, after
 *    proration. `preview: null` whenever there's nothing to quote. Persists nothing.
 *
 *  POST { action: 'portal', returnUrl } → { url }
 *    A Customer Portal session (manage / cancel / payment method) for the user's mapped Stripe
 *    customer (billing_customers, written by the payments-webhook on first checkout).
 *
 * Auth: default JWT verification is ON for this function; we additionally resolve the user via
 * the Supabase client and reject ANONYMOUS (guest) sessions — only real accounts can buy.
 * Secrets: STRIPE_SECRET_KEY (supabase secrets). Deployed per docs/PAYMENTS.md.
 */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@18.5.0';
import { createClient } from 'npm:@supabase/supabase-js@2';
// THE money maths — one implementation, shared with the app and payments-webhook. Deno resolves
// this relative .ts at bundle time (verified: the deployed function boots, i.e. the import
// resolves). Extension is required by Deno's resolver. Never reimplement these here — a mid-term
// upgrade once quoted the right price while granting a fresh year of prints because copies drifted.
import {
  monthsElapsed,
  termPrintAllocation,
  upgradeQuoteMinor,
} from '../../../src/data/proration.ts';
// Bundle-discount eligibility, same shared-module discipline as the proration maths above.
import { bundleQualifies, bundleSiblingsFor } from '../../../src/data/bundle.ts';
import { promoActive } from '../../../src/data/promo.ts';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import { mintPrintCodes } from '../_shared/printCodes.ts';
import { holidayEligible } from '../_shared/holiday.ts';
import { referralCounts, reusableReferralId } from '../_shared/referralRule.ts';
import { HOLIDAY_CANCEL_NOTE, holidayTrialEnd } from '../../../src/data/holiday.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/** Catalog lookup keys this function will sell — anything else is rejected. Spans BOTH apps
 *  (they share this project + the entitlements ledger): michi sells the tcgscan keys in its
 *  bundle cross-sell and vice-versa. See docs/SYNERGY.md. */
const SELLABLE = new Set([
  'michi_pro_monthly',
  'michi_pro_yearly',
  'michi_binder_pdf',
  'tcgscan_pro_monthly',
  'tcgscan_pro_yearly',
  // THE 2026-09 TIER REWORK (tcgscan-app docs/TIER-REWORK.md). VIP is no longer sold in either app
  // (its keys are gone from this set, so a stale client cannot buy it). Founder is a one-time
  // lifetime PRO; the bundle is one subscription that grants PRO in both apps.
  'michi_pro_founder',
  'tcgscan_pro_founder',
  'bundle_pro_monthly',
  'bundle_pro_yearly',
]);

/** A Founder key: one-time payment, lifetime PRO. */
const isFounderKey = (k: string) => k === 'michi_pro_founder' || k === 'tcgscan_pro_founder';
/** The web bundle: one subscription, PRO in both apps. */
const isBundleKey = (k: string) => k.startsWith('bundle_pro');
/** michi-maker sells 100 Founder memberships, counted from the ledger. TCGScan's has no limit. */
const MICHI_FOUNDER_LIMIT = 100;
/** The old 60% cross-app discount is replaced by the bundle; a client that still asks gets none. */
const CROSS_DISCOUNT_RETIRED = true;

/** Origins checkout may return to (success/cancel URLs are validated against these).
 *  Includes the sibling app — tcgscan launches checkouts against this same function. */
const ALLOWED_RETURN_ORIGINS = new Set([
  'https://www.michi-maker.com',
  'https://michi-maker.com',
  'https://www.tcgscan.ai',
  'https://tcgscan.ai',
  // BiBo's domain (TCGScan's new name, owner 2026-11-05). Live before launch, so checkout from
  // either address returns home; tcgscan.ai becomes a redirect at launch and stays listed.
  'https://www.biboscan.com',
  'https://biboscan.com',
  // legacy tcgscan domain — kept while it still serves/redirects
  'https://www.idontgitit.com',
  'https://idontgitit.com',
  'http://localhost:8081',
]);

/** michi lookup key → the entitlement product the shared print maths keys on. */
function tierProductFromLookupKey(lookupKey: string | null | undefined): string | null {
  if (!lookupKey) return null;
  if (lookupKey.startsWith('michi_vip')) return 'tier_vip';
  if (lookupKey.startsWith('michi_pro')) return 'tier_pro';
  return null;
}

/**
 * The upgrade price in minor units — a thin Stripe-shape adapter over the shared
 * `upgradeQuoteMinor`. BOTH the `preview_change` quote and the `change_plan` charge call this, so
 * the number shown is provably the number billed.
 */
function monthlyUpgradeMinor(
  fromPrice: Stripe.Price | null | undefined,
  toPrice: Stripe.Price | null | undefined,
  periodStartSec: number | null,
): number | null {
  return upgradeQuoteMinor({
    fromAmountMinor: fromPrice?.unit_amount,
    fromInterval: fromPrice?.recurring?.interval,
    toAmountMinor: toPrice?.unit_amount,
    toInterval: toPrice?.recurring?.interval,
    periodStartSec,
    nowMs: Date.now(),
  });
}

/**
 * Included prints for the whole term after a plan change — Stripe-shape adapter over the shared
 * `termPrintAllocation`, so the confirm dialog's print promise matches what the webhook writes to
 * the ledger. Requires the OUTGOING plan to be a michi tier (this is a change, not a fresh buy).
 */
function termPrintsAfterChange(
  fromKey: string | null | undefined,
  toKey: string | null | undefined,
  toInterval: string | null | undefined,
  periodStartSec: number | null,
): number | null {
  const fromProduct = tierProductFromLookupKey(fromKey);
  const toProduct = tierProductFromLookupKey(toKey);
  if (!fromProduct || !toProduct) return null;
  return termPrintAllocation(fromProduct, toProduct, toInterval, periodStartSec, Date.now());
}

/**
 * Which APP a tier lookup key belongs to. A bundle customer holds TWO separate subscriptions on
 * one Stripe customer (michi + tcgscan), so every plan-change lookup must be scoped to the family
 * of the requested key — otherwise changing a tcgscan plan would find and mutate the michi
 * subscription. Returns null for one-time products, which have no plan to change.
 */
type AppFamily = 'michi' | 'tcgscan';
function appFamilyOf(lookupKey: string): AppFamily | null {
  if (lookupKey.startsWith('michi_pro') || lookupKey.startsWith('michi_vip')) return 'michi';
  if (lookupKey.startsWith('tcgscan_pro') || lookupKey.startsWith('tcgscan_vip')) return 'tcgscan';
  return null;
}

/**
 * EVERY entitlement product a tier lookup key grants. The bundle grants BOTH apps' PRO from one
 * subscription, so it is a list, not a value — mirrors payments-webhook's
 * `tierProductsFromLookupKey`.
 *
 * DERIVED FROM THE LOOKUP KEY, NOT FROM STRIPE PRODUCT METADATA, and that is the point. The rest
 * of this function reads `michi_product` off the Stripe Product, and the bundle product has no
 * such metadata field set — it is `null` in the live catalog. Anything keyed on that metadata
 * silently treats a bundle purchase as "no product at all", which is exactly how a bundle
 * checkout stopped preserving a live trial (see the trial_end block below). A lookup key is in
 * this repo and cannot be edited out from under the code by a change in the Stripe dashboard.
 */
function tierProductsFor(lookupKey: string): string[] {
  if (isBundleKey(lookupKey)) return ['tier_pro', 'tcgscan_pro'];
  const one = tierProductFor(lookupKey);
  return one ? [one] : [];
}

/** The entitlement product a tier lookup key grants (mirrors the webhook's map). */
function tierProductFor(lookupKey: string): string | null {
  if (lookupKey.startsWith('michi_vip')) return 'tier_vip';
  if (lookupKey.startsWith('michi_pro')) return 'tier_pro';
  if (lookupKey.startsWith('tcgscan_vip')) return 'tcgscan_vip';
  if (lookupKey.startsWith('tcgscan_pro')) return 'tcgscan_pro';
  return null;
}

/**
 * THE CARD STATEMENT SUFFIX (MIC-050, owner 2026-11-17). The shared Stripe account's shortened
 * descriptor is MICHIMAKER, so a one-time card payment reads "MICHIMAKER* MICHI" or
 * "MICHIMAKER* BIBO" (17 and 16 of the 22 characters). Stripe takes a dynamic suffix only on a
 * PaymentIntent, so it is set for `mode: 'payment'` checkouts (Founder, binder PDF). Subscription
 * charges cannot carry one from here: Stripe reads their descriptor from the Product or the
 * invoice, which is a Stripe-side setting, not this function's. The bundle covers both apps and
 * keeps the account's plain descriptor.
 */
function statementSuffixFor(lookupKey: string): 'MICHI' | 'BIBO' | null {
  if (lookupKey.startsWith('michi_')) return 'MICHI';
  if (lookupKey.startsWith('tcgscan_')) return 'BIBO';
  return null;
}

/** Human app name for customer-facing copy. */
const APP_LABEL: Record<AppFamily, string> = { michi: 'michi-maker', tcgscan: 'TCGScan' };

/** The caller's active subscription IN ONE APP FAMILY (PRO or VIP), or null. */
async function activeSubscriptionFor(
  stripe: Stripe,
  customerId: string,
  family: AppFamily,
): Promise<Stripe.Subscription | null> {
  const subs = await stripe.subscriptions.list({ customer: customerId, status: 'active', limit: 10 });
  return (
    subs.data.find((s) => {
      const k = s.items?.data?.[0]?.price?.lookup_key ?? '';
      return appFamilyOf(k) === family;
    }) ?? null
  );
}

/**
 * WHICH CUSTOMER-PORTAL CONFIGURATION THIS CUSTOMER SHOULD GET, or undefined for the account
 * default. Returning undefined is the SAFE answer: the default configuration has
 * `subscription_update` disabled, so the customer still gets cancel, payment method and invoices —
 * just no plan switch.
 *
 * WHY NOT THE ACCOUNT DEFAULT. Not because the API refuses it — `subscription_update.products`
 * stores fine anywhere; it is merely "not returned by default" and needs
 * `expand[]=features.subscription_update.products` to read back, which is a trap this codebase
 * fell into twice. The reason is the LIST ITSELF: the two-app bundle must never be switchable,
 * because a customer holding michi PRO *and* TCGScan Pro could move one onto it and pay for both,
 * and the portal bypasses every duplicate guard in this function. Keeping one configuration per
 * app family, built by `scripts/stripe-portal-config.mjs` and tagged in metadata, makes that
 * exclusion a reviewable fact in the repo instead of a dashboard checkbox.
 *
 * CHOSEN BY WHAT THE CUSTOMER HOLDS, not by which app asked. Two of the three outcomes are the
 * point:
 *   - exactly one app family's subscription  -> that family's configuration; they can move between
 *     yearly and monthly of the plan they already have.
 *   - the two-app BUNDLE                     -> undefined, so no switch is offered. `appFamilyOf`
 *     returns null for a bundle key, which is what produces this. Correct: the bundle's own price
 *     pair is deliberately absent from both configurations, because a customer who holds michi PRO
 *     *and* TCGScan Pro (two subscriptions, allowed by design) could otherwise switch one onto the
 *     bundle and pay $74.99 + $49.99 for a ledger row that can only exist once.
 *   - one of EACH app's plan                 -> undefined, same reasoning, and this is the exact
 *     customer the double-bill would hit.
 *
 * Cached for the life of the isolate: the configurations change only when the script above is run.
 * A lookup failure degrades to undefined rather than throwing — a portal that opens without the
 * switch beats a portal that will not open.
 */
const portalConfigCache = new Map<string, string | null>();
const PORTAL_CONFIG_TAG = 'tcgscan_portal_family';
/** Statuses that mean the customer still holds the plan (matches the webhook's dunning handling). */
const HOLDS_PLAN = new Set(['active', 'trialing', 'past_due', 'unpaid']);

async function portalConfigurationFor(
  stripe: Stripe,
  customerId: string,
): Promise<string | undefined> {
  try {
    const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 });
    const families = new Set(
      subs.data
        .filter((s) => HOLDS_PLAN.has(s.status))
        .map((s) => appFamilyOf(s.items?.data?.[0]?.price?.lookup_key ?? ''))
        .filter((f): f is AppFamily => f !== null),
    );
    if (families.size !== 1) return undefined;
    const family = [...families][0];

    if (!portalConfigCache.has(family)) {
      const all = await stripe.billingPortal.configurations.list({ limit: 20, active: true });
      const found = all.data.find(
        (c) => (c.metadata as Record<string, string> | null)?.[PORTAL_CONFIG_TAG] === family,
      );
      portalConfigCache.set(family, found?.id ?? null);
      if (!found) {
        console.log(
          `no portal configuration tagged ${PORTAL_CONFIG_TAG}=${family}; falling back to the account default (no plan switch). Run scripts/stripe-portal-config.mjs.`,
        );
      }
    }
    return portalConfigCache.get(family) ?? undefined;
  } catch (e) {
    console.log('portal configuration lookup failed, using the account default', (e as Error).message);
    return undefined;
  }
}

/** current_period_start lives on the subscription in older API versions, on the item in newer. */
function periodStartSecondsOf(sub: Stripe.Subscription): number | null {
  const onSub = (sub as unknown as { current_period_start?: number }).current_period_start;
  if (typeof onSub === 'number') return onSub;
  const onItem = (sub.items?.data?.[0] as unknown as { current_period_start?: number })
    ?.current_period_start;
  if (typeof onItem === 'number') return onItem;
  return typeof sub.start_date === 'number' ? sub.start_date : null;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
  });
}

/** Clamp a client-supplied return URL to an allowlisted origin (fall back to the site root). */
function safeReturnUrl(raw: unknown): string {
  try {
    const u = new URL(String(raw));
    if (ALLOWED_RETURN_ORIGINS.has(u.origin)) return u.toString();
  } catch {
    // fall through
  }
  return 'https://www.michi-maker.com/subscriptions';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method not allowed' });

  const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
  if (!stripeKey) return json(500, { error: 'STRIPE_SECRET_KEY not configured' });
  const stripe = new Stripe(stripeKey, { httpClient: Stripe.createFetchHttpClient() });

  // Resolve the caller from their JWT. Anonymous (guest) sessions can't buy.
  // getUser needs the token PASSED EXPLICITLY — with no argument it looks for a client-side
  // session, which never exists in an edge function, and errors "Auth session missing".
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const authClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    publishableKey(),
  );
  const {
    data: { user },
  } = await authClient.auth.getUser(token);
  if (!user) return json(401, { error: 'not signed in' });
  if ((user as { is_anonymous?: boolean }).is_anonymous) {
    return json(403, { error: 'sign in with a real account to purchase' });
  }

  // Service client for the billing_customers mapping (no client write policies exist).
  const service = createClient(
    Deno.env.get('SUPABASE_URL')!,
    secretKey(),
  );

  let body: {
    action?: string;
    lookupKey?: string;
    returnUrl?: string;
    binderId?: string;
    bundle?: boolean;
    /** MIC-069: the invite code this browser arrived with (/r/<code>), if any. */
    referralCode?: string;
    /** MIC-069 gap B: when the browser first opened the invite link (ms since 1970). */
    referralOpenedAt?: string | number | null;
  };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'bad json' });
  }
  const returnUrl = safeReturnUrl(body.returnUrl);

  // ── Customer Portal ─────────────────────────────────────────────────────
  if (body.action === 'portal') {
    const { data: mapping } = await service
      .from('billing_customers')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (!mapping) return json(404, { error: 'no billing history yet' });
    try {
      const configuration = await portalConfigurationFor(stripe, mapping.stripe_customer_id);
      const session = await stripe.billingPortal.sessions.create({
        customer: mapping.stripe_customer_id,
        return_url: returnUrl,
        ...(configuration ? { configuration } : {}),
      });
      return json(200, { url: session.url });
    } catch (e) {
      // The overwhelmingly common cause is no portal CONFIGURATION in this Stripe mode — the
      // portal is dashboard-configured per mode, and without one every session create throws.
      // Say so explicitly; a bare 500 here sends people hunting through app code for a Stripe
      // dashboard setting. Plan changes need `subscription_update` enabled on that config.
      const message = (e as Error).message ?? 'portal session failed';
      console.error('portal session failed', message);
      // The advice here used to say "enable subscription_update for the PRO and VIP products" in
      // the dashboard. Both halves are wrong now: VIP is retired, and the plan-switch list cannot
      // be set from the dashboard in any verifiable way (the API silently drops it on the default
      // configuration). scripts/stripe-portal-config.mjs is the route.
      return json(502, {
        error: `Stripe could not open the billing portal. If this Stripe mode has no Customer Portal configuration yet, create one at Settings → Billing → Customer portal — the plan-switch options come from the dedicated configurations that scripts/stripe-portal-config.mjs creates, not from that screen. Stripe said: ${message}`,
      });
    }
  }

  // ── Preview a plan change ───────────────────────────────────────────────
  // READ-ONLY. Returns what moving the user's existing subscription onto `lookupKey` would cost
  // them TODAY, so the upgrade CTA can quote a real prorated number instead of the vague promise
  // that they'll "only pay the difference". Stripe's create_preview builds a throwaway invoice
  // (its id is prefixed `upcoming_in`) and persists nothing.
  //
  // `preview: null` is a normal answer, not an error — no billing history, no michi subscription
  // to move, or the price is missing from this Stripe mode. Callers just omit the price line.
  if (body.action === 'preview_change') {
    const lookupKey = String(body.lookupKey ?? '');
    if (!SELLABLE.has(lookupKey)) return json(400, { error: 'unknown product' });

    const { data: mapping } = await service
      .from('billing_customers')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (!mapping) return json(200, { preview: null });

    // Scope to the requested key's own app: a bundle customer has one subscription per app.
    const family = appFamilyOf(lookupKey);
    if (!family) return json(200, { preview: null });
    const current = await activeSubscriptionFor(stripe, mapping.stripe_customer_id, family);
    const item = current?.items?.data?.[0];
    if (!current || !item) return json(200, { preview: null });

    const targets = await stripe.prices.list({ lookup_keys: [lookupKey], limit: 1 });
    const target = targets.data[0];
    if (!target) return json(200, { preview: null });
    // Already on it — nothing to preview.
    if (item.price?.id === target.id) return json(200, { preview: null });

    try {
      // createPreview replaced the older retrieveUpcoming; cast because the typing varies across
      // SDK minors and a preview that fails must degrade to "no price shown", never a 500.
      const preview = await (
        stripe.invoices as unknown as {
          createPreview: (args: unknown) => Promise<Stripe.Invoice>;
        }
      ).createPreview({
        customer: mapping.stripe_customer_id,
        subscription: current.id,
        subscription_details: {
          items: [{ id: item.id, price: target.id }],
          proration_behavior: 'create_prorations',
        },
      });
      // Stripe's own proration, summed from the lines flagged `proration` — a credit for unused
      // time on the old plan plus a charge for the new one. NOT `amount_due`: create_preview
      // returns the whole next UPCOMING invoice, so amount_due was the renewal ($99.99) plus the
      // proration ($59.55) = $159.54, which read as the upgrade price and was wildly wrong.
      //
      // The proration flag MOVED between API versions, exactly like invoice.subscription did:
      // it used to sit on the line and now hangs off parent.subscription_item_details. Checking
      // only the legacy shape matched nothing, summed to 0, and the CTA cheerfully announced
      // "nothing to pay" for a $60 upgrade. Check both.
      type PreviewLine = {
        proration?: boolean;
        amount?: number;
        parent?: { subscription_item_details?: { proration?: boolean } };
      };
      const lines =
        (preview as unknown as { lines?: { data?: PreviewLine[] } }).lines?.data ?? [];
      const isProration = (l: PreviewLine) =>
        l.proration === true || l.parent?.subscription_item_details?.proration === true;
      const prorationLines = lines.filter(isProration);
      const stripeProration = prorationLines.reduce((sum, l) => sum + (l.amount ?? 0), 0);

      // WE QUOTE BY WHOLE MONTHS, NOT BY SECOND (owner call). Stripe prorates down to the second,
      // so two days into a year it returns $59.55 where the plan is plainly "$60 — a year of VIP
      // minus a year of PRO". Whole months also match how the included-print allocation is
      // prorated (see payments-webhook termAllocationFor), so the money and the prints tell the
      // same story instead of disagreeing by a couple of days.
      //
      //   upgrade = (newPerMonth − oldPerMonth) × whole months left in the term
      //     12 months left: (999.9 − 333.25) × 12 = $60.00
      //      3 months left: (999.9 − 333.25) ×  3 = $15.00
      //
      // Only for a SAME-interval change, which is the real upgrade path (yearly → yearly). Across
      // intervals "months remaining" doesn't map — a monthly plan has at most one — so those fall
      // back to Stripe's figure rather than quoting something indefensible.
      const monthly = monthlyUpgradeMinor(item.price, target, periodStartSecondsOf(current));
      const amountDue = monthly ?? stripeProration;
      return json(200, {
        preview: {
          // Never negative in the UI — a downgrade nets a credit, which we show as "nothing to
          // pay" rather than a negative price.
          amountDue: Math.max(0, amountDue),
          currency: preview.currency ?? 'usd',
          /** Included prints across the whole term after this change (prorated). Rendered. */
          termPrints: termPrintsAfterChange(
            item.price?.lookup_key,
            lookupKey,
            target.recurring?.interval ?? null,
            periodStartSecondsOf(current),
          ),
          /** How the figure was reached, for debugging. Not rendered. */
          basis: monthly != null ? 'whole-months' : 'stripe-seconds',
          stripeProration,
          prorationLineCount: prorationLines.length,
          nextInvoiceTotal: preview.amount_due ?? 0,
          fromLookupKey: item.price?.lookup_key ?? null,
          toLookupKey: lookupKey,
        },
      });
    } catch (e) {
      console.log('plan-change preview failed', (e as Error).message);
      return json(200, { preview: null });
    }
  }

  // ── Change plan (server-driven, exact whole-month proration) ────────────
  //
  // Moves the EXISTING subscription onto a new price and charges precisely the figure the app
  // quoted. The Customer Portal can also switch plans, but it bills Stripe's second-accurate
  // proration ($59.55) rather than our whole-month price ($60.00) — so upgrades are driven here
  // instead, and the portal is left for cancellation and payment methods.
  //
  // How the exactness is achieved: `proration_behavior: 'none'` on the update, so Stripe adds no
  // proration of its own, plus one invoice item for the amount monthlyUpgradeMinor() returns —
  // the SAME function that produced the quote.
  //
  // ORDER MATTERS: charge first, switch second. If the card declines, the plan must not change;
  // the reverse order would hand out a free upgrade on every failed payment.
  if (body.action === 'change_plan') {
    const lookupKey = String(body.lookupKey ?? '');
    if (!SELLABLE.has(lookupKey)) return json(400, { error: 'unknown product' });
    // Tier products only (one-time purchases have no plan to change). Both apps are supported:
    // the change is scoped to the requested key's own family, so a bundle customer's michi and
    // tcgscan subscriptions never interfere with each other.
    const family = appFamilyOf(lookupKey);
    if (!family) return json(400, { error: 'this product has no plan to change' });

    const { data: mapping } = await service
      .from('billing_customers')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (!mapping) return json(404, { error: 'no subscription to change' });
    const customerId = mapping.stripe_customer_id;

    const current = await activeSubscriptionFor(stripe, customerId, family);
    const item = current?.items?.data?.[0];
    if (!current || !item) {
      return json(404, { error: `no active ${APP_LABEL[family]} plan to change` });
    }

    const targets = await stripe.prices.list({ lookup_keys: [lookupKey], limit: 1 });
    const target = targets.data[0];
    if (!target) return json(500, { error: 'price not found in this Stripe mode' });
    // Already there — treat as success so a double submit is harmless.
    if (item.price?.id === target.id) return json(200, { ok: true, alreadyOnPlan: true });

    const periodStartSec = periodStartSecondsOf(current);
    const amount = monthlyUpgradeMinor(item.price, target, periodStartSec);
    if (amount == null) {
      // Cross-interval (e.g. monthly → yearly) has no honest "months remaining" reading, so we
      // don't invent a price for it. The portal handles those with Stripe's own proration.
      return json(400, {
        error:
          'This plan change has to go through billing management. Open Manage billing and switch there.',
      });
    }
    if (amount < 0) {
      // A downgrade nets a credit. Refunds/credits are deliberately not automated here.
      return json(400, {
        error: 'Moving to a smaller plan is handled in billing management. Open Manage billing.',
      });
    }

    // Duplicate guard. No idempotency key: a legitimate retry after a declined card must be able
    // to try again, which a cached response would prevent. Instead we look for an invoice already
    // raised for THIS exact change and never bill it twice.
    const marker = `${current.id}:${target.id}:${periodStartSec ?? 0}`;
    const recent = await stripe.invoices.list({ customer: customerId, limit: 20 });
    const already = recent.data.find(
      (i) =>
        i.metadata?.michi_plan_change === marker && (i.status === 'paid' || i.status === 'open'),
    );

    let invoiceUrl: string | null = already?.hosted_invoice_url ?? null;
    if (amount > 0 && !already) {
      const months = Math.max(
        0,
        (target.recurring?.interval === 'year' ? 12 : 1) -
          monthsElapsed((periodStartSec ?? 0) * 1000, Date.now()),
      );
      // A standalone invoice charges the CUSTOMER's default payment method — which is routinely
      // unset even when the subscription has a card, because Checkout attaches the card to the
      // SUBSCRIPTION. That is exactly what broke the first live attempt: invoices.pay had nothing
      // to charge, so a correct $60.00 invoice was raised and immediately voided. Resolve the
      // method explicitly, preferring the card already paying for this subscription.
      let payMethod =
        typeof current.default_payment_method === 'string'
          ? current.default_payment_method
          : (current.default_payment_method?.id ?? null);
      if (!payMethod) {
        const cust = (await stripe.customers.retrieve(customerId)) as Stripe.Customer;
        const cpm = cust.invoice_settings?.default_payment_method;
        payMethod = typeof cpm === 'string' ? cpm : (cpm?.id ?? null);
      }
      if (!payMethod) {
        return json(402, {
          error:
            'We don’t have a saved payment method for this account. Add one in Manage billing, then try the upgrade again.',
        });
      }

      let invoiceId: string | undefined;
      try {
        // Customer-level pending item (no `subscription`), so the standalone invoice below sweeps
        // it rather than it waiting for the subscription's own next invoice.
        await stripe.invoiceItems.create({
          customer: customerId,
          amount,
          currency: target.currency,
          description: `Upgrade to ${target.nickname ?? lookupKey} — ${months} month${months === 1 ? '' : 's'} remaining in your term`,
          metadata: { michi_plan_change: marker, supabase_user_id: user.id },
        });
        const invoice = await stripe.invoices.create({
          customer: customerId,
          collection_method: 'charge_automatically',
          auto_advance: false,
          pending_invoice_items_behavior: 'include',
          default_payment_method: payMethod,
          description: `${APP_LABEL[family]} plan change (prorated for the rest of your term)`,
          metadata: { michi_plan_change: marker, supabase_user_id: user.id },
        });
        invoiceId = invoice.id;
        const finalized = await stripe.invoices.finalizeInvoice(invoice.id!);
        // Pass the method again — belt and braces if the invoice default didn't stick.
        const paid = await stripe.invoices.pay(finalized.id!, { payment_method: payMethod });
        if (paid.status !== 'paid') throw new Error(`invoice status ${paid.status}`);
        invoiceUrl = paid.hosted_invoice_url ?? null;
      } catch (e) {
        // Payment failed → VOID the invoice and leave the plan alone. Voiding also releases the
        // customer from the charge; the next attempt raises a fresh invoice.
        if (invoiceId) await stripe.invoices.voidInvoice(invoiceId).catch(() => {});
        const message = (e as Error).message ?? 'payment failed';
        console.error('plan change payment failed', marker, message);
        return json(402, {
          error: `We couldn’t take the payment for this upgrade, so your plan hasn’t changed. Check your payment method in Manage billing and try again. (${message})`,
        });
      }
    }

    // Paid (or nothing to pay) — now move the plan. proration_behavior 'none' because the invoice
    // above IS the proration. Passing the ITEM id replaces the price; omitting it would ADD a
    // second price and bill both.
    const updated = await stripe.subscriptions.update(current.id, {
      items: [{ id: item.id, price: target.id }],
      proration_behavior: 'none',
      metadata: {
        ...(current.metadata ?? {}),
        supabase_user_id: user.id,
        // The webhook's tier fallback reads this. Must be the TARGET product in the requested
        // app's own vocabulary (tier_* for michi, tcgscan_* for tcgscan), never assumed michi.
        michi_product: tierProductFor(lookupKey) ?? '',
      },
    });

    // The webhook will write the entitlement from customer.subscription.updated; the client polls
    // useTier().refresh() after this returns.
    return json(200, {
      ok: true,
      charged: amount,
      currency: target.currency,
      invoiceUrl,
      newLookupKey: updated.items?.data?.[0]?.price?.lookup_key ?? lookupKey,
    });
  }

  // ── Purchase history ────────────────────────────────────────────────────
  // Everything the user has PAID Stripe, newest first: subscription invoices (initial +
  // renewals, with hosted receipt links) and one-time Checkout purchases. Feeds /purchases.
  if (body.action === 'history') {
    const { data: mapping } = await service
      .from('billing_customers')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (!mapping) return json(200, { payments: [] });
    const customer = mapping.stripe_customer_id;
    const [invoices, sessions] = await Promise.all([
      stripe.invoices.list({ customer, limit: 100 }),
      stripe.checkout.sessions.list({ customer, limit: 100 }),
    ]);
    const payments = [
      ...invoices.data
        .filter((i) => (i.amount_paid ?? 0) > 0 || i.status === 'paid')
        .map((i) => ({
          id: i.id,
          kind: 'subscription',
          createdAt: i.created,
          amount: i.amount_paid ?? 0,
          currency: i.currency ?? 'usd',
          description: i.lines?.data?.[0]?.description ?? 'Subscription payment',
          status: i.status ?? 'paid',
          receiptUrl: i.hosted_invoice_url ?? null,
          binderId: null as string | null,
        })),
      ...sessions.data
        .filter((s) => s.mode === 'payment' && s.payment_status === 'paid')
        .map((s) => ({
          id: s.id,
          kind: 'one_time',
          createdAt: s.created,
          amount: s.amount_total ?? 0,
          currency: s.currency ?? 'usd',
          description:
            s.metadata?.michi_product === 'pdf_binder'
              ? 'Full-binder fill-sheet PDF (one-time unlock)'
              : 'One-time purchase',
          status: 'paid',
          receiptUrl: null as string | null,
          binderId: s.metadata?.binder_id ?? null,
        })),
    ].sort((a, b) => b.createdAt - a.createdAt);
    return json(200, { payments });
  }

  // ── MIC-069: finish making the caller's free print codes ────────────────
  // The webhook mints a code right after each grant; this catches any it missed, so /invite never
  // shows a code stuck at "being made". Only the caller's own rows. Fail-soft.
  if (body.action === 'print_codes') {
    const minted = await mintPrintCodes(stripe, service, user.id);
    return json(200, { minted });
  }

  // ── MIC-073: may this account start the holiday trial? (the app's buttons ask; checkout decides) ─
  if (body.action === 'holiday_status') {
    const end = holidayTrialEnd();
    if (!end) return json(200, { active: false, eligible: false, endsAt: null });
    const { data: hm } = await service
      .from('billing_customers')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle();
    const eligible = await holidayEligible(stripe, service, user.id, hm?.stripe_customer_id);
    // On a holiday trial right now? Drives the "cancelling ends PRO right away" warning.
    let onHolidayTrial = false;
    // On ANY michi PRO/VIP Stripe trial (holiday or 3-day)? Such a member has paid nothing yet, so
    // the subscriber thank-you pop-up is not theirs (MIC-073, owner 11-26: it is for paying subscribers).
    let onTrial = false;
    if (hm?.stripe_customer_id) {
      try {
        const subs = await stripe.subscriptions.list({ customer: hm.stripe_customer_id, status: 'trialing', limit: 10 });
        onHolidayTrial = subs.data.some((s) => s.metadata?.holiday_trial === 'true');
        onTrial = subs.data.some((s) => /^michi_(pro|vip)/.test(s.items?.data?.[0]?.price?.lookup_key ?? ''));
      } catch {
        // soft
      }
    }
    return json(200, { active: true, eligible, onHolidayTrial, onTrial, endsAt: new Date(end).toISOString() });
  }

  // ── Checkout ────────────────────────────────────────────────────────────
  if (body.action !== 'checkout') return json(400, { error: 'unknown action' });
  const lookupKey = String(body.lookupKey ?? '');
  if (!SELLABLE.has(lookupKey)) return json(400, { error: 'unknown product' });

  const prices = await stripe.prices.list({
    lookup_keys: [lookupKey],
    expand: ['data.product'],
    limit: 1,
  });
  const price = prices.data[0];
  if (!price) return json(500, { error: 'price not found in this Stripe mode' });
  const product = price.product as Stripe.Product;
  const michiProduct = product.metadata?.michi_product ?? '';
  const mode: 'subscription' | 'payment' = price.recurring ? 'subscription' : 'payment';

  // One-time binder PDF needs the binder id — the webhook grants `pdf_binder:<id>`.
  const binderId = String(body.binderId ?? '');
  if (michiProduct === 'pdf_binder' && !binderId) return json(400, { error: 'binderId required' });

  // ── Founder: one per account, 100 for michi-maker, and never on top of a live subscription ──
  const founder = isFounderKey(lookupKey);
  if (founder) {
    if (michiProduct !== 'tier_pro' && michiProduct !== 'tcgscan_pro') {
      return json(500, { error: 'the Founder price is not on a PRO product' });
    }
    const { data: mine } = await service
      .from('entitlements')
      .select('product, expires_at, interval, source')
      .eq('user_id', user.id)
      .in('product', [michiProduct, michiProduct === 'tier_pro' ? 'tier_vip' : 'tcgscan_vip']);
    const live = (mine ?? []).filter((r) => !r.expires_at || Date.parse(r.expires_at) > Date.now());
    if (live.some((r) => r.product === michiProduct && !r.expires_at && r.interval === 'lifetime')) {
      return json(409, { error: 'You already hold a Founder membership.' });
    }
    // A subscription that is still billing would go on billing after a lifetime purchase, and the
    // ledger (one row per product) would hide it. Refuse rather than double-charge.
    if (live.some((r) => r.source === 'stripe' || r.source === 'apple')) {
      return json(409, {
        error: 'You have an active membership. Cancel it first, then buy Founder when it ends; you will not lose access in between.',
      });
    }
    if (michiProduct === 'tier_pro') {
      const { count } = await service
        .from('entitlements')
        .select('user_id', { count: 'exact', head: true })
        .eq('product', 'tier_pro')
        .eq('interval', 'lifetime')
        .is('expires_at', null);
      if ((count ?? 0) >= MICHI_FOUNDER_LIMIT) return json(409, { error: 'All 100 Founder memberships are taken.' });
    }
  }

  // Reuse the mapped Stripe customer when one exists so purchases stack on one customer.
  const { data: mapping } = await service
    .from('billing_customers')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .maybeSingle();

  // ── Never sell a SECOND subscription to an existing subscriber ──────────────────────────
  //
  // Checkout in subscription mode always CREATES a subscription; it cannot upgrade one. If a PRO
  // subscriber reached here for VIP they would end up paying for both plans, and the entitlement
  // ledger would hide it: the webhook's sibling hygiene expires the PRO row, so the app shows a
  // clean VIP account while Stripe keeps billing PRO. The comparison sheet already routes
  // upgrades away from Checkout (planCta -> 'switch'); this is the backstop that makes the
  // double-charge impossible rather than merely unlikely.
  //
  // Changing plans has its own path now — `action: 'change_plan'` above, which swaps the price on
  // the existing subscription and bills the exact whole-month figure. Checkout must never be that
  // path, so this stays as the backstop that makes a duplicate subscription impossible.
  if (mode === 'subscription' && mapping?.stripe_customer_id) {
    // `status: 'all'`, then filtered by HOLDS_PLAN. Asking Stripe for 'active' alone was the
    // hole: Stripe reports a trialing subscription as `trialing`, and THIS function is what
    // creates those (the trial_end block below), so anyone inside a Stripe-side trial walked
    // straight past the duplicate guard and could start a second subscription in the same app.
    // past_due and unpaid are the same story mid-dunning: the customer still holds the plan.
    // HOLDS_PLAN is the set the portal-configuration decision already uses; the two code paths
    // disagreeing about what "holds a plan" means is what let this through.
    // limit 100 (Stripe's max) because 'all' includes every canceled subscription this customer
    // ever had, newest first: a small window could fill with dead ones and push the live plan out
    // of sight, which fails OPEN and is the exact bug being closed.
    const all = await stripe.subscriptions.list({
      customer: mapping.stripe_customer_id,
      status: 'all',
      limit: 100,
    });
    const existing = { data: all.data.filter((s) => HOLDS_PLAN.has(s.status)) };
    // Block a SECOND subscription within the SAME app only. The two apps are independent
    // (a michi tier and a tcgscan tier co-exist by design — see docs/SYNERGY.md), but PRO↔VIP
    // within one app is a plan change, never a new subscription: a second one would bill both
    // while the webhook's sibling hygiene hides it (the ledger shows one clean tier).
    const existingKeys = existing.data.map((s) => s.items?.data?.[0]?.price?.lookup_key ?? '');
    // THE BUNDLE COUNTS AS BOTH. It grants PRO in each app from one subscription, so holding it
    // blocks a single-app plan in either app, and buying it is blocked by a plan in either app:
    // every one of those pairs would bill twice for a ledger row that can only exist once.
    const holdsBundle = existingKeys.some((k) => isBundleKey(k));
    const buyingBundle = isBundleKey(lookupKey);
    const holdsMichiTier = holdsBundle || existingKeys.some((k) => k.startsWith('michi_pro') || k.startsWith('michi_vip'));
    const holdsTcgscanTier = holdsBundle || existingKeys.some((k) => k.startsWith('tcgscan_pro') || k.startsWith('tcgscan_vip'));
    const buyingMichiTier = buyingBundle || michiProduct === 'tier_pro' || michiProduct === 'tier_vip';
    const buyingTcgscanTier = buyingBundle || michiProduct === 'tcgscan_pro' || michiProduct === 'tcgscan_vip';
    if ((holdsMichiTier && buyingMichiTier) || (holdsTcgscanTier && buyingTcgscanTier)) {
      return json(409, {
        // The old wording said plan changes "aren't open yet", which stopped being true when
        // change_plan landed and the portal started switching intervals. Telling a customer a
        // capability does not exist while it sits behind the button they just pressed is worse
        // than the refusal itself.
        error:
          'You already have an active plan in this app. To move to a different one, open billing management from the Plans page rather than starting a second subscription.',
      });
    }
  }

  // Cross-app BUNDLE discount — verified SERVER-SIDE (a client claiming bundle:true gets the
  // coupon only if it actually owns an active sibling Pro; see docs/SYNERGY.md). Stripe rejects
  // `discounts` together with `allow_promotion_codes`, so a discounted checkout gives up promo codes.
  let discounts: { coupon: string }[] | undefined;
  if (body.bundle === true && !CROSS_DISCOUNT_RETIRED) {
    const coupon = Deno.env.get('STRIPE_BUNDLE_COUPON');
    const siblings = bundleSiblingsFor(lookupKey);
    if (coupon && siblings) {
      const { data: rows } = await service
        .from('entitlements')
        // `source` is required, not decorative: bundleQualifies excludes trials by it, and a select
        // that omits it would hand every row source=undefined and silently restore the trial hole.
        .select('product, expires_at, interval, source')
        .eq('user_id', user.id)
        .in('product', siblings);
      if (bundleQualifies(rows ?? [], lookupKey)) discounts = [{ coupon }];
    }
  }

  // LIMITED-TIME promotion — a flat percentage off every subscription plan (src/data/promo.ts).
  //
  // BETTER-OF, never stacked. Stripe would happily apply both, compounding 60% and 20% into 68%
  // off, which is a deeper discount than either offer promises and one nobody decided to give. The
  // bundle is always the larger of the two, so a bundle customer keeps their 60% and a promotion
  // can never quietly make an existing offer more generous than intended.
  //
  // The expiry check runs HERE because this is the clock that decides money. The client's copy of
  // the same date only decides whether a banner is painted, and a user can set their own clock.
  if (!discounts && mode === 'subscription' && promoActive()) {
    const promo = Deno.env.get('STRIPE_PROMO_COUPON');
    if (promo) discounts = [{ coupon: promo }];
  }

  const success = new URL(returnUrl);
  success.searchParams.set('checkout', 'success');
  const cancel = new URL(returnUrl);
  cancel.searchParams.set('checkout', 'cancelled');

  /**
   * A LIVE TRIAL IS HONOURED, NOT SOLD. Checkout never hands anybody a trial: this only fires for a
   * buyer who ALREADY holds a live in-app trial of the same product, and all it does is stop the
   * purchase cutting that trial short. A cold visitor sees "$49.99/year, charged today".
   *
   * There is exactly one 3-day trial per account and the "Start 3 Day Pro Trial" button is the only
   * thing that grants it. public.start_pro_trial enforces that, not this file: the pro_trials ledger
   * raises 'trial already used' on a second attempt, and a no-win-back check refuses anyone who ever
   * held a real entitlement.
   *
   * WHY IT MUST STAY ON. entitlements is PRIMARY KEY (user_id, product), so the purchase REPLACES
   * the trial row rather than sitting beside it. Without this, subscribing on day one of a 3-day
   * trial charges immediately and forfeits the rest - which punishes deciding early, and deciding
   * early is the behaviour we want.
   *
   * Looked up by (user, product, source='trial') so it only matches a real free trial of the SAME
   * tier: buying VIP while trialling PRO is a different product and correctly carries nothing.
   *
   * Briefly disabled on 2026-09-29 and restored the same day. The "2 days free" line that prompted
   * it was this block working correctly for a part-used trial; the fix was how the remainder is
   * expressed to Stripe, below, not the feature.
   */
  const CARRY_TRIAL_ONTO_CHECKOUT = true;

  let trialDays: number | undefined;
  // EVERY PRODUCT THIS PURCHASE GRANTS, not the one the Stripe metadata names.
  //
  // This used to gate on `michiProduct` and match `.eq('product', michiProduct)`. For the two-app
  // bundle that value is the empty string, because the bundle product carries no `michi_product`
  // metadata in the live catalog — so the whole block was skipped and a member who was in the
  // middle of a live PRO trial and chose to buy the bundle was charged on the spot and lost every
  // remaining free day. Precisely the outcome the comment below says must not happen, reached
  // through a field nobody thought of as load-bearing.
  //
  // `.in(...)` plus newest-first means a bundle buyer keeps the LATER of their two trials, so
  // neither app's free days are cut short by the purchase that covers both.
  const trialProducts = tierProductsFor(lookupKey);
  if (CARRY_TRIAL_ONTO_CHECKOUT && mode === 'subscription' && trialProducts.length) {
    const { data: trialRows } = await service
      .from('entitlements')
      .select('expires_at')
      .eq('user_id', user.id)
      .in('product', trialProducts)
      .eq('source', 'trial')
      .order('expires_at', { ascending: false })
      .limit(1);
    const endMs = trialRows?.[0]?.expires_at ? Date.parse(trialRows[0].expires_at) : NaN;
    if (Number.isFinite(endMs) && endMs > Date.now()) {
      // STRIPE SHOWS THE TIME LEFT, ROUNDED UP TO A WHOLE DAY (owner, 2026-09-29): 3, then 2,
      // then 1. It is a remainder, never a fresh trial.
      //
      // trial_period_days, NOT trial_end. Checkout rejects a trial_end under 48 hours out, so with
      // trial_end the back half of a 3-day trial could only ever render as "2 days free" - neither
      // the time left nor the trial length, and it drifted with how much had been spent. Raising
      // that floor to a full 3 days was worse: endMs stopped mattering at all and every buyer got
      // a fresh trial, so someone converting with 2 hours left was handed 3 more days.
      // trial_period_days has a minimum of 1, so the final day says "1 day free" and means it.
      //
      // Rounding up costs at most the tail of one day, always in the buyer's favour, and is what
      // keeps the number a whole day. There is deliberately NO upper clamp at TRIAL_DAYS: trials
      // granted before 2026-09-20 ran 14 days and some are still live, so clamping to 3 would cut
      // one short.
      const DAY_MS = 24 * 60 * 60 * 1000;
      trialDays = Math.max(1, Math.ceil((endMs - Date.now()) / DAY_MS));
    }
  }

  /**
   * THE FREE TRIAL LIVES HERE NOW (owner, 2026-10-11). The one-press, no-card trial in the app is
   * closed (start_pro_trial refuses everyone); the only way to try PRO free is this page, with a
   * card on file. Checkout shows "3 days free", then the plan's price. Stripe charges the card when
   * the trial ends unless the subscription is cancelled first, and the trial-ending reminder email
   * is Stripe's (Settings → Subscriptions and emails → trial ending).
   *
   * ONCE PER ACCOUNT, EVER, and only for someone who has never held PRO in this app:
   *   - no pro_trials row (the in-app ledger; the webhook writes one when a checkout trial starts,
   *     so the two mechanisms share one "already trialled" record);
   *   - no entitlement row for the product from any source but a trial (a lapsed subscriber, a
   *     refunded Founder or an Apple member is a win-back, and win-backs get no free days);
   *   - no Stripe subscription of this app's tier on the mapped customer, in any status, which
   *     catches a trial that was started and cancelled before its webhook landed.
   * Each app on its own terms (TCGScan joined 2026-10-12, owner): michi PRO reads pro_trials and
   * the tier_* products; TCGScan PRO reads tcgscan_pro_trials and the tcgscan_* products, so trying
   * one app never spends the other's free days. The bundle and Founder get no checkout trial.
   */
  const CHECKOUT_TRIAL_DAYS = 3;
  const TRIAL_FAMILY = {
    michi: { ledger: 'pro_trials', products: ['tier_pro', 'tier_vip'], keys: ['michi_pro', 'michi_vip'] },
    tcgscan: { ledger: 'tcgscan_pro_trials', products: ['tcgscan_pro', 'tcgscan_vip'], keys: ['tcgscan_pro', 'tcgscan_vip'] },
  } as const;
  const family = appFamilyOf(lookupKey);
  const rules = family ? TRIAL_FAMILY[family] : null;
  let checkoutTrial = false;

  /**
   * MIC-073 THE HOLIDAY TRIAL: until Dec 30, a michi PRO/VIP checkout by anyone who never paid for
   * it (past 3-day trialists included, current trials excluded; see _shared/holiday.ts) gets a
   * trial ending Jan 1 instead of 3 days. Cancelling it ends PRO at once (payments-webhook), and
   * the checkout page says so. Checked first, so the 3-day block below never runs for it.
   */
  let holidayEnd: number | null = null;
  if (
    family === 'michi' &&
    trialDays === undefined &&
    mode === 'subscription' &&
    !founder &&
    (TRIAL_FAMILY.michi.products as readonly string[]).includes(michiProduct) &&
    !isBundleKey(lookupKey)
  ) {
    const end = holidayTrialEnd();
    if (end && (await holidayEligible(stripe, service, user.id, mapping?.stripe_customer_id))) {
      holidayEnd = end;
      checkoutTrial = true;
    }
  }

  if (
    rules &&
    !holidayEnd &&
    trialDays === undefined &&
    mode === 'subscription' &&
    !founder &&
    (rules.products as readonly string[]).includes(michiProduct) &&
    !isBundleKey(lookupKey)
  ) {
    const [{ data: ledger }, { data: held }] = await Promise.all([
      service.from(rules.ledger).select('user_id').eq('user_id', user.id).maybeSingle(),
      service
        .from('entitlements')
        .select('product, source')
        .eq('user_id', user.id)
        .in('product', [...rules.products]),
    ]);
    const everPaid = (held ?? []).some((r) => r.source !== 'trial');
    let everSubscribed = false;
    if (mapping?.stripe_customer_id) {
      const subs = await stripe.subscriptions.list({
        customer: mapping.stripe_customer_id,
        status: 'all',
        limit: 100,
      });
      everSubscribed = subs.data.some((s) => {
        const k = s.items?.data?.[0]?.price?.lookup_key ?? '';
        return rules.keys.some((p) => k.startsWith(p)) || isBundleKey(k);
      });
    }
    if (!ledger && !everPaid && !everSubscribed) {
      trialDays = CHECKOUT_TRIAL_DAYS;
      checkoutTrial = true;
    }
  }

  /**
   * MIC-069 REFER A FRIEND. A friend who arrived through someone's invite link and is starting
   * THE FREE TRIAL is recorded as that person's referral, and the referral id rides on the
   * subscription so the webhook can pay out: the referrer +1 print when the trial starts, both +1
   * on the first paid invoice. Only a trial checkout counts (that is the program: "every friend
   * who signs up for a trial"), and the trial check above already means "new to PRO here".
   * One referral per invitee, ever: a second checkout reuses a pending or trialled row and never moves a
   * friend to a different inviter. FAIL-SOFT: nothing here may block a checkout.
   */
  let referralId: string | null = null;
  const referralCode = String(body.referralCode ?? '').toLowerCase();
  if (checkoutTrial && /^[a-z0-9]{6,16}$/.test(referralCode)) {
    try {
      const { data: codeRow } = await service
        .from('referral_codes')
        .select('user_id')
        .eq('code', referralCode)
        .maybeSingle();
      const inviter = (codeRow as { user_id?: string } | null)?.user_id;
      // GAP B: only an account made after its owner opened the link (referralRule.ts).
      const counts = referralCounts({
        inviterId: inviter,
        inviteeId: user.id,
        accountCreatedMs: Date.parse(user.created_at ?? ''),
        openedAtMs: body.referralOpenedAt != null ? Number(body.referralOpenedAt) : null,
        nowMs: Date.now(),
      });
      if (inviter && counts) {
        const { data: existing } = await service
          .from('referrals')
          .select('id, status')
          .eq('invitee_id', user.id)
          .maybeSingle();
        const row = existing as { id: string; status: string } | null;
        if (row) {
          referralId = reusableReferralId(row, true);
        } else {
          const { data: made } = await service
            .from('referrals')
            .insert({ inviter_id: inviter, invitee_id: user.id, code: referralCode })
            .select('id')
            .maybeSingle();
          referralId = (made as { id?: string } | null)?.id ?? null;
        }
      }
    } catch (e) {
      console.error('referral not recorded', (e as Error).message);
    }
  }
  // A friend who already started a referral and comes back (re-trials after cancelling a holiday
  // trial, or pays without a trial after a cancelled 3-day one) keeps it on the new subscription,
  // so their first payment still pays both sides ("If their friend pays, they each get another").
  // Reuse only: a new row is still made only by a trial checkout above (referralRule.ts).
  if (
    !referralId &&
    family === 'michi' &&
    mode === 'subscription' &&
    !founder &&
    (TRIAL_FAMILY.michi.products as readonly string[]).includes(michiProduct) &&
    !isBundleKey(lookupKey)
  ) {
    try {
      const { data: existing } = await service
        .from('referrals')
        .select('id, status')
        .eq('invitee_id', user.id)
        .maybeSingle();
      referralId = reusableReferralId(existing as { id: string; status: string } | null, checkoutTrial);
    } catch (e) {
      console.error('referral not reused', (e as Error).message);
    }
  }

  const params: Stripe.Checkout.SessionCreateParams = {
    mode,
    line_items: [{ price: price.id, quantity: 1 }],
    client_reference_id: user.id,
    ...(mapping
      ? { customer: mapping.stripe_customer_id }
      : { customer_email: user.email ?? undefined }),
    ...(mode === 'subscription'
      ? {
          subscription_data: {
            metadata: {
              supabase_user_id: user.id,
              michi_product: michiProduct,
              // The webhook writes the pro_trials row for exactly this flag, so the free days are
              // handed out once per account across both the old in-app trial and this one.
              ...(checkoutTrial ? { checkout_trial: 'true' } : {}),
              // MIC-069: the webhook pays out invite prints for exactly this id.
              ...(referralId ? { referral_id: referralId } : {}),
              // MIC-073: the webhook ends PRO at once when exactly this trial is cancelled.
              ...(holidayEnd ? { holiday_trial: 'true' } : {}),
            },
            // MIC-073: the holiday trial ends on a date, not after a number of days.
            ...(holidayEnd ? { trial_end: Math.floor(holidayEnd / 1000) } : {}),
            // Buying the tier you are already TRIALLING must not cut the trial short. Without
            // this, deciding early to keep PRO would charge immediately and bin the remaining free
            // days — strictly worse than waiting, which is not a choice anyone should be punished
            // for making. With it, Checkout collects the card now and the first charge lands when
            // the free trial would have ended anyway, so access never gaps.
            ...(trialDays ? { trial_period_days: trialDays } : {}),
          },
          // A trial with no card is the thing being retired; Checkout collects one up front and
          // charges it when the free days end. (Stripe's default for a trial is already 'always';
          // stated so a future default cannot quietly turn this back into a no-card trial.)
          ...(trialDays || holidayEnd ? { payment_method_collection: 'always' as const } : {}),
          // MIC-073: the cancel rule is said where the trial starts (owner review), beside the button.
          ...(holidayEnd ? { custom_text: { submit: { message: HOLIDAY_CANCEL_NOTE } } } : {}),
        }
      : statementSuffixFor(lookupKey)
        ? { payment_intent_data: { statement_descriptor_suffix: statementSuffixFor(lookupKey)! } }
        : {}),
    metadata: {
      supabase_user_id: user.id,
      michi_product: michiProduct,
      ...(binderId ? { binder_id: binderId } : {}),
      // The webhook grants a lifetime row for exactly this flag plus a PRO michi_product.
      ...(founder ? { founder: 'true' } : {}),
    },
    success_url: success.toString(),
    cancel_url: cancel.toString(),
    ...(discounts ? { discounts } : { allow_promotion_codes: true }),
  };

  /**
   * A BAD COUPON MUST NOT TAKE THE BUY BUTTON DOWN.
   *
   * Stripe validates `discounts` when it creates the session, so a coupon id that is missing,
   * expired, or configured in the other mode fails the whole call — and with it every checkout,
   * for everyone, including people buying at full price. That turns a misconfigured promotion into
   * a total outage on the one path that makes money.
   *
   * So a discount-specific failure is retried once WITHOUT the discount. Selling at list price is
   * a bad outcome; selling nothing is a much worse one. It is deliberately narrow: only errors
   * that name the coupon or discount are retried, because a card/price/customer error must still
   * surface rather than be silently retried into a full-price sale. It is logged loudly, since the
   * only symptom otherwise is revenue quietly arriving at the wrong price.
   */
  let session;
  try {
    session = await stripe.checkout.sessions.create(params);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const aboutDiscount = /coupon|discount|promotion/i.test(msg);
    if (!discounts || !aboutDiscount) throw e;
    console.error(`[stripe-checkout] discount rejected, selling at list price instead: ${msg}`);
    delete params.discounts;
    params.allow_promotion_codes = true;
    session = await stripe.checkout.sessions.create(params);
  }

  return json(200, { url: session.url });
});
