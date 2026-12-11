module yetipure::purity;

use std::internal;
use std::string::String;
use sui::clock::Clock;
use sui::coin::Coin;
use sui::display_registry::{Self, DisplayRegistry};
use sui::event;
use sui::object::{Self, UID};
use sui::sui::SUI;
use sui::transfer;
use sui::tx_context::TxContext;

const E_INVALID_TIER: u64 = 0;
const E_INVALID_PROOF: u64 = 1;
const E_EMPTY_TIP: u64 = 2;
const E_NOT_BADGE_OWNER: u64 = 3;

/// Held by the package publisher and required for verified proof anchoring.
public struct AdminCap has key {
    id: UID,
}

/// Shared counters for anchored proofs and peer-to-peer tips.
public struct PurityRegistry has key {
    id: UID,
    total_anchored: u64,
    total_tips: u64,
}

/// A Yeti rank that cannot be transferred outside this module.
/// `key` without `store` makes the badge soulbound at the Move ability level.
public struct YetiBadge has key {
    id: UID,
    owner: address,
    handle: String,
    tier: u8,
    purity_points: u64,
    acts_count: u64,
    updated_at_ms: u64,
}

public struct PurityProofAnchored has copy, drop {
    act_id_hash: String,
    proof_sha256: String,
    walrus_blob_id: String,
    category: String,
    anchored_by: address,
}

public struct YetiTipped has copy, drop {
    act_id_hash: String,
    tipper: address,
    recipient: address,
    amount_mist: u64,
}

fun init(ctx: &mut TxContext) {
    initialize(ctx);
}

fun initialize(ctx: &mut TxContext) {
    let admin = AdminCap { id: object::new(ctx) };
    let registry = PurityRegistry {
        id: object::new(ctx),
        total_anchored: 0,
        total_tips: 0,
    };
    transfer::transfer(admin, ctx.sender());
    transfer::share_object(registry);
}

/// Creates the standard Display V2 metadata for Yeti badges once per package.
public fun setup_badge_display(
    _admin: &AdminCap,
    registry: &mut DisplayRegistry,
    ctx: &mut TxContext,
) {
    let (mut display, cap) = display_registry::new<YetiBadge>(
        registry,
        internal::permit<YetiBadge>(),
        ctx,
    );
    display_registry::set(
        &mut display,
        &cap,
        b"name".to_string(),
        b"YetiPure · {handle}".to_string(),
    );
    display_registry::set(
        &mut display,
        &cap,
        b"description".to_string(),
        b"Purity rank {tier} · {purity_points} points · {acts_count} acts".to_string(),
    );
    display_registry::set(
        &mut display,
        &cap,
        b"image_url".to_string(),
        b"https://samuelcampozano.github.io/THE-YETI-app/yeti-logo.png".to_string(),
    );
    display_registry::share(display);
    transfer::public_transfer(cap, ctx.sender());
}

/// Mints a soulbound rank badge to the specified Yeti.
public fun mint_yeti_badge(
    _admin: &AdminCap,
    owner: address,
    handle: String,
    purity_points: u64,
    acts_count: u64,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let tier = tier_for_points(purity_points);
    let badge = YetiBadge {
        id: object::new(ctx),
        owner,
        handle,
        tier,
        purity_points,
        acts_count,
        updated_at_ms: clock.timestamp_ms(),
    };
    transfer::transfer(badge, owner);
}

/// Lets a badge holder refresh their displayed community progress.
/// The application remains responsible for supplying trustworthy point totals.
public fun update_badge_progress(
    badge: &mut YetiBadge,
    purity_points: u64,
    acts_count: u64,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert!(ctx.sender() == badge.owner, E_NOT_BADGE_OWNER);
    badge.purity_points = purity_points;
    badge.acts_count = acts_count;
    badge.tier = tier_for_points(purity_points);
    badge.updated_at_ms = clock.timestamp_ms();
}

/// Anchors one verified YetiPure act and emits an event for indexers.
public fun anchor_purity_proof(
    _admin: &AdminCap,
    registry: &mut PurityRegistry,
    act_id_hash: String,
    proof_sha256: String,
    walrus_blob_id: String,
    category: String,
    ctx: &TxContext,
) {
    assert!(act_id_hash.length() == 64, E_INVALID_PROOF);
    assert!(proof_sha256.length() == 64, E_INVALID_PROOF);
    assert!(category.length() > 0, E_INVALID_PROOF);
    registry.total_anchored = registry.total_anchored + 1;
    event::emit(PurityProofAnchored {
        act_id_hash,
        proof_sha256,
        walrus_blob_id,
        category,
        anchored_by: ctx.sender(),
    });
}

/// Transfers a small SUI tip directly to the selected Yeti.
public fun tip_yeti_act(
    registry: &mut PurityRegistry,
    payment: Coin<SUI>,
    recipient: address,
    act_id_hash: String,
    ctx: &TxContext,
): u64 {
    let amount = payment.value();
    assert!(amount > 0, E_EMPTY_TIP);
    assert!(act_id_hash.length() == 64, E_INVALID_PROOF);
    registry.total_tips = registry.total_tips + 1;
    event::emit(YetiTipped {
        act_id_hash,
        tipper: ctx.sender(),
        recipient,
        amount_mist: amount,
    });
    transfer::public_transfer(payment, recipient);
    amount
}

public fun badge_owner(badge: &YetiBadge): address { badge.owner }
public fun badge_handle(badge: &YetiBadge): &String { &badge.handle }
public fun badge_tier(badge: &YetiBadge): u8 { badge.tier }
public fun badge_points(badge: &YetiBadge): u64 { badge.purity_points }
public fun badge_acts_count(badge: &YetiBadge): u64 { badge.acts_count }
public fun badge_updated_at_ms(badge: &YetiBadge): u64 { badge.updated_at_ms }
public fun total_anchored(registry: &PurityRegistry): u64 { registry.total_anchored }
public fun total_tips(registry: &PurityRegistry): u64 { registry.total_tips }

fun tier_for_points(points: u64): u8 {
    if (points >= 500) {
        3
    } else if (points >= 150) {
        2
    } else if (points >= 40) {
        1
    } else {
        0
    }
}

#[test_only]
public fun initialize_for_testing(ctx: &mut TxContext) {
    initialize(ctx);
}
