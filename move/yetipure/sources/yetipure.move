module yetipure::purity;

use std::string::String;
use sui::clock::Clock;
use sui::coin::Coin;
use sui::display_registry::{Self, DisplayRegistry};
use sui::event;
use sui::sui::SUI;
use sui::table::{Self, Table};

const E_INVALID_TIER: u64 = 0;
const E_INVALID_PROOF: u64 = 1;
const E_EMPTY_TIP: u64 = 2;
const E_NOT_BADGE_OWNER: u64 = 3;
const E_BADGE_ALREADY_CLAIMED: u64 = 4;
const E_PROOF_ALREADY_ANCHORED: u64 = 5;

/// Held by the package publisher for future governance and Display setup.
public struct AdminCap has key {
    id: object::UID,
}

/// Shared registry tracks one soulbound badge per address and unique proof anchors.
public struct PurityRegistry has key {
    id: object::UID,
    badge_by_owner: Table<address, object::ID>,
    anchored_acts: Table<String, bool>,
    total_anchored: u64,
    total_tips_mist: u64,
    total_tip_count: u64,
}

/// A Yeti rank that cannot be transferred outside this module.
/// `key` without `store` makes the badge soulbound at the Move ability level.
public struct YetiBadge has key {
    id: object::UID,
    owner: address,
    handle: String,
    tier: u8,
    tier_name: String,
    purity_points: u64,
    acts_count: u64,
    image_url: String,
    updated_at_ms: u64,
}

public struct YetiBadgeClaimed has copy, drop {
    owner: address,
    badge_id: ID,
    tier: u8,
    purity_points: u64,
    timestamp_ms: u64,
}

public struct PurityProofAnchored has copy, drop {
    act_id_hash: String,
    proof_sha256: vector<u8>,
    walrus_blob_id: String,
    category: String,
    author: address,
    timestamp_ms: u64,
}

public struct YetiTipped has copy, drop {
    act_id_hash: String,
    sender: address,
    recipient: address,
    amount_mist: u64,
    timestamp_ms: u64,
}

fun init(ctx: &mut TxContext) {
    let admin = AdminCap { id: object::new(ctx) };
    let registry = PurityRegistry {
        id: object::new(ctx),
        badge_by_owner: table::new(ctx),
        anchored_acts: table::new(ctx),
        total_anchored: 0,
        total_tips_mist: 0,
        total_tip_count: 0,
    };
    transfer::transfer(admin, ctx.sender());
    transfer::share_object(registry);
}

/// Creates the standard Display V2 metadata for Yeti badges once per package.
#[allow(lint(self_transfer))]
public fun setup_badge_display(
    _admin: &AdminCap,
    registry: &mut DisplayRegistry,
    ctx: &mut TxContext,
) {
    let (mut display, cap) = display_registry::new<YetiBadge>(
        registry,
        std::internal::permit<YetiBadge>(),
        ctx,
    );
    display_registry::set(&mut display, &cap, b"name".to_string(), b"YetiPure · {handle}".to_string());
    display_registry::set(&mut display, &cap, b"description".to_string(), b"{tier_name} · {purity_points} points · {acts_count} acts".to_string());
    display_registry::set(&mut display, &cap, b"image_url".to_string(), b"{image_url}".to_string());
    display_registry::share(display);
    transfer::public_transfer(cap, ctx.sender());
}

/// Mints one soulbound badge to the calling wallet.
public fun claim_or_upgrade_badge(
    registry: &mut PurityRegistry,
    handle: String,
    purity_points: u64,
    acts_count: u64,
    badge_image_url: String,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let owner = ctx.sender();
    assert!(!table::contains(&registry.badge_by_owner, owner), E_BADGE_ALREADY_CLAIMED);
    let tier = tier_for_points(purity_points);
    let badge = YetiBadge {
        id: object::new(ctx),
        owner,
        handle,
        tier,
        tier_name: tier_name(tier),
        purity_points,
        acts_count,
        image_url: badge_image_url,
        updated_at_ms: clock.timestamp_ms(),
    };
    let badge_id = object::id(&badge);
    table::add(&mut registry.badge_by_owner, owner, badge_id);
    event::emit(YetiBadgeClaimed {
        owner,
        badge_id,
        tier,
        purity_points,
        timestamp_ms: clock.timestamp_ms(),
    });
    transfer::transfer(badge, owner);
}

/// Refreshes the holder's badge fields in place as their community progress changes.
public fun upgrade_my_badge(
    badge: &mut YetiBadge,
    handle: String,
    purity_points: u64,
    acts_count: u64,
    badge_image_url: String,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert!(ctx.sender() == badge.owner, E_NOT_BADGE_OWNER);
    badge.handle = handle;
    badge.purity_points = purity_points;
    badge.acts_count = acts_count;
    badge.tier = tier_for_points(purity_points);
    badge.tier_name = tier_name(badge.tier);
    badge.image_url = badge_image_url;
    badge.updated_at_ms = clock.timestamp_ms();
}

/// Anchors a unique verified YetiPure act and emits an indexable event.
public fun anchor_purity_proof(
    registry: &mut PurityRegistry,
    act_id_hash: String,
    proof_sha256: vector<u8>,
    walrus_blob_id: String,
    category: String,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert!(act_id_hash.length() == 64, E_INVALID_PROOF);
    assert!(proof_sha256.length() == 32, E_INVALID_PROOF);
    assert!(walrus_blob_id.length() > 0, E_INVALID_PROOF);
    assert!(category.length() > 0, E_INVALID_PROOF);
    assert!(!table::contains(&registry.anchored_acts, act_id_hash), E_PROOF_ALREADY_ANCHORED);
    table::add(&mut registry.anchored_acts, act_id_hash, true);
    registry.total_anchored = registry.total_anchored + 1;
    event::emit(PurityProofAnchored {
        act_id_hash,
        proof_sha256,
        walrus_blob_id,
        category,
        author: ctx.sender(),
        timestamp_ms: clock.timestamp_ms(),
    });
}

/// Transfers a small SUI tip directly to the selected Yeti.
public fun tip_yeti_act(
    registry: &mut PurityRegistry,
    payment: Coin<SUI>,
    recipient: address,
    act_id_hash: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    let amount = payment.value();
    assert!(amount > 0, E_EMPTY_TIP);
    assert!(act_id_hash.length() == 64, E_INVALID_PROOF);
    registry.total_tips_mist = registry.total_tips_mist + amount;
    registry.total_tip_count = registry.total_tip_count + 1;
    event::emit(YetiTipped {
        act_id_hash,
        sender: ctx.sender(),
        recipient,
        amount_mist: amount,
        timestamp_ms: clock.timestamp_ms(),
    });
    transfer::public_transfer(payment, recipient);
    amount
}

public fun badge_owner(badge: &YetiBadge): address { badge.owner }
public fun badge_tier(badge: &YetiBadge): u8 { badge.tier }
public fun badge_points(badge: &YetiBadge): u64 { badge.purity_points }
public fun badge_acts_count(badge: &YetiBadge): u64 { badge.acts_count }
public fun badge_updated_at_ms(badge: &YetiBadge): u64 { badge.updated_at_ms }
public fun total_anchored(registry: &PurityRegistry): u64 { registry.total_anchored }
public fun total_tips_mist(registry: &PurityRegistry): u64 { registry.total_tips_mist }
public fun total_tip_count(registry: &PurityRegistry): u64 { registry.total_tip_count }
public fun badge_id_for(registry: &PurityRegistry, owner: address): Option<object::ID> {
    if (table::contains(&registry.badge_by_owner, owner)) {
        option::some(*table::borrow(&registry.badge_by_owner, owner))
    } else {
        option::none()
    }
}

fun tier_for_points(points: u64): u8 {
    if (points >= 500) { 3 } else if (points >= 150) { 2 } else if (points >= 40) { 1 } else { 0 }
}

fun tier_name(tier: u8): String {
    assert!(tier <= 3, E_INVALID_TIER);
    if (tier == 0) { b"Thawed".to_string() }
    else if (tier == 1) { b"Snowball".to_string() }
    else if (tier == 2) { b"Glacier".to_string() }
    else { b"Mystic Yeti".to_string() }
}

#[test_only]
public fun initialize_for_testing(ctx: &mut TxContext) {
    init(ctx);
}
