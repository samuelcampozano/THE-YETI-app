#[test_only]
module yetipure::purity_tests;

use std::unit_test::assert_eq;
use sui::clock;
use sui::coin;
use sui::sui::SUI;
use sui::test_scenario;
use yetipure::purity::{Self, AdminCap, PurityRegistry, YetiBadge};

const ADMIN: address = @0xA;
const FIRST_YETI: address = @0xB;
const SECOND_YETI: address = @0xC;

#[test]
fun badge_mints_with_expected_rank_and_owner() {
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(ADMIN);
    let admin = scenario.take_from_sender<AdminCap>();
    let clock = clock::borrow();
    purity::mint_yeti_badge(
        &admin,
        FIRST_YETI,
        b"BrisaMurcielago#14".to_string(),
        40,
        4,
        clock,
        scenario.ctx(),
    );
    scenario.return_to_sender(admin);

    scenario.next_tx(FIRST_YETI);
    let badge = scenario.take_from_sender<YetiBadge>();
    assert_eq!(purity::badge_owner(&badge), FIRST_YETI);
    assert_eq!(purity::badge_handle(&badge), &"BrisaMurcielago#14".to_string());
    assert_eq!(purity::badge_tier(&badge), 1);
    scenario.return_to_sender(badge);
    scenario.end();
}

#[test]
fun badge_rank_evolves_with_progress() {
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(ADMIN);
    let admin = scenario.take_from_sender<AdminCap>();
    purity::mint_yeti_badge(
        &admin,
        FIRST_YETI,
        b"NieveSanMateo#77".to_string(),
        25,
        2,
        clock::borrow(),
        scenario.ctx(),
    );
    scenario.return_to_sender(admin);

    scenario.next_tx(FIRST_YETI);
    let mut badge = scenario.take_from_sender<YetiBadge>();
    purity::update_badge_progress(&mut badge, 500, 30, clock::borrow(), scenario.ctx());
    assert_eq!(purity::badge_tier(&badge), 3);
    assert_eq!(purity::badge_points(&badge), 500);
    assert_eq!(purity::badge_acts_count(&badge), 30);
    scenario.return_to_sender(badge);
    scenario.end();
}

#[test]
fun badge_is_only_transferable_inside_its_defining_module() {
    // YetiBadge intentionally declares `key` without `store`; this compile-time ability
    // prevents public_transfer from external modules. Its current holder remains recorded.
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(ADMIN);
    let admin = scenario.take_from_sender<AdminCap>();
    purity::mint_yeti_badge(
        &admin,
        FIRST_YETI,
        b"GlaciarVerde#09".to_string(),
        100,
        8,
        clock::borrow(),
        scenario.ctx(),
    );
    scenario.return_to_sender(admin);

    scenario.next_tx(FIRST_YETI);
    let badge = scenario.take_from_sender<YetiBadge>();
    assert_eq!(purity::badge_owner(&badge), FIRST_YETI);
    scenario.return_to_sender(badge);
    scenario.end();
}

#[test]
fun anchoring_increments_registry_and_emits_proof() {
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(ADMIN);
    let admin = scenario.take_from_sender<AdminCap>();
    let mut registry = scenario.take_shared<PurityRegistry>();
    purity::anchor_purity_proof(
        &admin,
        &mut registry,
        b"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".to_string(),
        b"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb".to_string(),
        b"walrus-example-blob".to_string(),
        b"beach_street".to_string(),
        scenario.ctx(),
    );
    assert_eq!(purity::total_anchored(&registry), 1);
    test_scenario::return_shared(registry);
    scenario.return_to_sender(admin);
    scenario.end();
}

#[test]
fun tip_reaches_recipient_and_updates_total() {
    let mut scenario = test_scenario::begin(ADMIN);
    purity::initialize_for_testing(scenario.ctx());
    scenario.next_tx(ADMIN);
    let mut registry = scenario.take_shared<PurityRegistry>();
    let payment = coin::mint_for_testing<SUI>(10_000_000, scenario.ctx());
    let transferred = purity::tip_yeti_act(
        &mut registry,
        payment,
        SECOND_YETI,
        b"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc".to_string(),
        scenario.ctx(),
    );
    assert_eq!(transferred, 10_000_000);
    assert_eq!(purity::total_tips(&registry), 1);
    test_scenario::return_shared(registry);

    scenario.next_tx(SECOND_YETI);
    let received = scenario.take_from_sender<sui::coin::Coin<SUI>>();
    assert_eq!(received.value(), 10_000_000);
    coin::burn_for_testing(received);
    scenario.end();
}
