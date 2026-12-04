from decimal import Decimal
from random import Random

from django.test import SimpleTestCase

from routes.services.optimizer import InfeasibleTrip, optimize
from routes.services.routing import DrivingRoute
from routes.services.spatial import StationIndex
from routes.services.types import CAPACITY, MPG, Candidate, Point, Station


def station(ident, price, longitude=-100, latitude=40):
    return Station(
        ident,
        f"Fixture {ident}",
        "Fixture Road",
        "Test City",
        "KS",
        Decimal(price),
        Point(longitude, latitude),
        "synthetic test",
    )


def candidate(mile, price, ident=1):
    return Candidate(station(ident, price), Decimal(mile), 0.15)


def reference_cost(destination, candidates, initial):
    # Inputs use whole gallons between stations. The independent oracle enumerates pump levels.
    states = {int(initial): Decimal(0)}
    last = 0
    for mile, price in [(int(c.mile), c.station.price) for c in candidates] + [
        (destination, None)
    ]:
        consumption = (mile - last) // int(MPG)
        next_states = {}
        for tank, cost in states.items():
            arrival = tank - consumption
            if arrival < 0:
                continue
            for depart in (
                [arrival] if price is None else range(arrival, int(CAPACITY) + 1)
            ):
                total = cost if price is None else cost + price * (depart - arrival)
                next_states[depart] = min(next_states.get(depart, total), total)
        states = next_states
        last = mile
    return min(states.values()) if states else None


class FuelOptimizationTests(SimpleTestCase):
    def test_short_and_exact_range(self):
        for distance in (0, 240, 500):
            with self.subTest(distance=distance):
                result = optimize(Decimal(distance), [])
                self.assertEqual(result.cost, Decimal(0))
                self.assertEqual(result.purchases, ())
                self.assertEqual(
                    result.remaining_gallons, CAPACITY - Decimal(distance) / MPG
                )

    def test_multi_stop_and_accounting(self):
        stops = [candidate(400, 2, 1), candidate(800, 3, 2)]
        plan = optimize(Decimal(1200), stops)
        self.assertEqual(
            [purchase.candidate.station.opis_id for purchase in plan.purchases], [1, 2]
        )
        self.assertEqual(
            [purchase.gallons for purchase in plan.purchases],
            [Decimal(40), Decimal(30)],
        )
        self.assertEqual(plan.cost, Decimal(170))
        self.assertEqual(plan.consumed_gallons, Decimal(120))
        self.assertEqual(plan.remaining_gallons, Decimal(0))
        self.assertEqual(plan.purchased_gallons, Decimal(70))

    def test_cheaper_station_skips_an_expensive_purchase(self):
        stops = [candidate(150, 4, 1), candidate(300, 3, 2), candidate(450, 2, 3)]
        result = optimize(Decimal(650), stops)
        self.assertEqual([p.candidate.station.opis_id for p in result.purchases], [3])
        self.assertEqual(result.cost, Decimal(30))

    def test_co_located_candidates_and_unreachable_gap(self):
        result = optimize(Decimal(650), [candidate(480, 4, 1), candidate(480, 2, 2)])
        self.assertEqual(result.purchases[0].candidate.station.opis_id, 2)
        with self.assertRaises(InfeasibleTrip) as failure:
            optimize(Decimal(900), [candidate(590, 2, 3)])
        self.assertEqual(failure.exception.to_mile, Decimal(590))
        with self.assertRaises(InfeasibleTrip):
            optimize(Decimal(550), [])

    def test_greedy_matches_independent_dynamic_program(self):
        rng = Random(20261204)
        for case in range(100):
            distance = rng.randrange(20, 160) * 10
            initial = Decimal(rng.randrange(51))
            positions = sorted(
                rng.sample(range(0, distance, 10), min(distance // 10, 9))
            )
            stops = [
                candidate(mile, rng.randrange(1, 7), i)
                for i, mile in enumerate(positions)
            ]
            expected = reference_cost(distance, stops, initial)
            with self.subTest(case=case):
                if expected is None:
                    with self.assertRaises(InfeasibleTrip):
                        optimize(Decimal(distance), stops, initial)
                    continue
                plan = optimize(Decimal(distance), stops, initial)
                self.assertEqual(plan.cost, expected)
                self.assertEqual(
                    initial + plan.purchased_gallons,
                    plan.consumed_gallons + plan.remaining_gallons,
                )
                for purchase in plan.purchases:
                    self.assertGreaterEqual(purchase.arrival_gallons, 0)
                    self.assertLessEqual(purchase.departure_gallons, CAPACITY)


class SpatialMatchingTests(SimpleTestCase):
    def test_index_excludes_distant_points_and_places_the_stop(self):
        nearby = station(1, 3, -95, 40.005)
        far = station(2, 2, -95, 40.1)
        route = DrivingRoute((Point(-100, 40), Point(-90, 40)), 600, 36000)
        result = StationIndex([nearby, far]).along(route, 1.0)
        self.assertEqual([entry.station for entry in result], [nearby])
        self.assertEqual(result[0].mile, Decimal("300.000000"))

    def test_revisited_station_has_two_distinct_route_positions(self):
        route = DrivingRoute(
            (Point(-100, 40), Point(-90, 40), Point(-100, 40)), 1200, 70000
        )
        result = StationIndex([station(1, 2, -95, 40)]).along(route, 1.0)
        self.assertEqual([entry.mile for entry in result], [Decimal(300), Decimal(900)])
