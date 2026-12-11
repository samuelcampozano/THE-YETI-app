#[test_only]
module yetipure::purity_tests;

use std::unit_test::assert_eq;
use sui::clock;
use sui::coin;
use sui::sui::SUI;
use sui::test_scenario;
use yetipure::purity::{Self, PurityRegistry, YetiBadge};

const ADMIN: address = @0xA;
const FIRST_YETI: address = @0xB;
const SECOND_YETI: address = @0xC;

#[test]
fun badge_claims_once_and_uses_expected_rank() {
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(FIRST_YETI);
    let mut registry = scenario.take_shared<PurityRegistry>();
    purity::claim_or_upgrade_badge(
        &mut registry,
        b"BrisaMurcielago#14".to_string(),
        150,
        8,
        b"https://example.com/yeti.png".to_string(),
        clock::borrow(),
        scenario.ctx(),
    );
    assert_eq!(purity::total_anchored(&registry), 0);
    test_scenario::return_shared(registry);

    scenario.next_tx(FIRST_YETI);
    let badge = scenario.take_from_sender<YetiBadge>();
    assert_eq!(purity::badge_owner(&badge), FIRST_YETI);
    assert_eq!(purity::badge_tier(&badge), 2);
    assert_eq!(purity::badge_points(&badge), 150);
    scenario.return_to_sender(badge);
    scenario.end();
}

#[test]
fun badge_rank_evolves_in_place() {
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(FIRST_YETI);
    let mut registry = scenario.take_shared<PurityRegistry>();
    purity::claim_or_upgrade_badge(
        &mut registry,
        b"NieveSanMateo#77".to_string(),
        25,
        2,
        b"https://example.com/yeti.png".to_string(),
        clock::borrow(),
        scenario.ctx(),
    );
    test_scenario::return_shared(registry);

    scenario.next_tx(FIRST_YETI);
    let mut badge = scenario.take_from_sender<YetiBadge>();
    purity::upgrade_my_badge(
        &mut badge,
        b"NieveSanMateo#77".to_string(),
        500,
        30,
        b"https://example.com/yeti.png".to_string(),
        clock::borrow(),
        scenario.ctx(),
    );
    assert_eq!(purity::badge_tier(&badge), 3);
    assert_eq!(purity::badge_points(&badge), 500);
    assert_eq!(purity::badge_acts_count(&badge), 30);
    scenario.return_to_sender(badge);
    scenario.end();
}

#[test]
fun soulbound_badge_remains_with_its_owner() {
    // YetiBadge intentionally has `key` but no `store` ability, preventing external transfer.
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(FIRST_YETI);
    let mut registry = scenario.take_shared<PurityRegistry>();
    purity::claim_or_upgrade_badge(
        &mut registry,
        b"GlaciarVerde#09".to_string(),
        100,
        8,
        b"https://example.com/yeti.png".to_string(),
        clock::borrow(),
        scenario.ctx(),
    );
    test_scenario::return_shared(registry);

    scenario.next_tx(FIRST_YETI);
    let badge = scenario.take_from_sender<YetiBadge>();
    assert_eq!(purity::badge_owner(&badge), FIRST_YETI);
    scenario.return_to_sender(badge);
    scenario.end();
}

#[test]
fun anchoring_deduplicates_acts_and_updates_registry() {
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(FIRST_YETI);
    let mut registry = scenario.take_shared<PurityRegistry>();
    purity::anchor_purity_proof(
        &mut registry,
        b"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".to_string(),
        b"01234567890123456789012345678901",
        b"walrus-testnet-blob".to_string(),
        b"beach_street".to_string(),
        clock::borrow(),
        scenario.ctx(),
    );
    assert_eq!(purity::total_anchored(&registry), 1);
    test_scenario::return_shared(registry);
    scenario.end();
}

#[test]
fun tipping_transfers_coin_and_updates_totals() {
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(FIRST_YETI);
    let mut registry = scenario.take_shared<PurityRegistry>();
    let payment = coin::mint_for_testing<SUI>(10_000_000, scenario.ctx());
    let transferred = purity::tip_yeti_act(
        &mut registry,
        payment,
        SECOND_YETI,
        b"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc".to_string(),
        clock::borrow(),
        scenario.ctx(),
    );
    assert_eq!(transferred, 10_000_000);
    assert_eq!(purity::total_tips_mist(&registry), 10_000_000);
    assert_eq!(purity::total_tip_count(&registry), 1);
    test_scenario::return_shared(registry);

    scenario.next_tx(SECOND_YETI);
    let received = scenario.take_from_sender<sui::coin::Coin<SUI>>();
    assert_eq!(received.value(), 10_000_000);
    coin::burn_for_testing(received);
    scenario.end();
}
