from dataclasses import dataclass
from decimal import Decimal

from routes.services.types import CAPACITY, MPG, RANGE_MILES, Candidate


class InfeasibleTrip(Exception):
    def __init__(self, from_mile, to_mile, available_miles):
        super().__init__("The matched stations do not support a fuel-feasible trip.")
        self.from_mile = from_mile
        self.to_mile = to_mile
        self.available_miles = available_miles


@dataclass(frozen=True)
class Purchase:
    candidate: Candidate
    gallons: Decimal
    cost: Decimal
    arrival_gallons: Decimal
    departure_gallons: Decimal


@dataclass(frozen=True)
class FuelPlan:
    consumed_gallons: Decimal
    purchased_gallons: Decimal
    remaining_gallons: Decimal
    cost: Decimal
    purchases: tuple[Purchase, ...]


def optimize(distance_miles, candidates, initial_gallons=CAPACITY):
    if not distance_miles.is_finite() or distance_miles < 0:
        raise ValueError("Distance must be finite and nonnegative.")
    if not initial_gallons.is_finite() or not 0 <= initial_gallons <= CAPACITY:
        raise ValueError("Starting fuel must fit in the tank.")

    consumed = distance_miles / MPG
    if consumed <= initial_gallons:
        return FuelPlan(
            consumed, Decimal(0), initial_gallons - consumed, Decimal(0), ()
        )

    best_at_position = {}
    for entry in sorted(
        candidates,
        key=lambda entry: (
            entry.mile,
            entry.station.price,
            entry.lateral_miles,
            entry.station.opis_id,
        ),
    ):
        if 0 <= entry.mile < distance_miles:
            best_at_position.setdefault(entry.mile, entry)

    stops = list(best_at_position.values())
    positions = [stop.mile for stop in stops] + [distance_miles]
    prices = [stop.station.price for stop in stops] + [Decimal(0)]
    previous = Decimal(0)
    available = initial_gallons * MPG
    for position in positions:
        if position - previous > available:
            raise InfeasibleTrip(previous, position, available)
        previous, available = position, RANGE_MILES

    # The stack finds the first cheaper point ahead, including the terminal marker.
    cheaper = [None] * len(stops)
    stack = [len(stops)]
    for i in reversed(range(len(stops))):
        while stack and prices[stack[-1]] >= prices[i]:
            stack.pop()
        if stack:
            cheaper[i] = stack[-1]
        stack.append(i)

    previous = Decimal(0)
    fuel = initial_gallons
    purchases = []
    for i, stop in enumerate(stops):
        fuel -= (stop.mile - previous) / MPG
        next_i = cheaper[i]
        target = CAPACITY
        if next_i is not None:
            target = min(target, (positions[next_i] - stop.mile) / MPG)
        if fuel < target:
            gallons = target - fuel
            purchases.append(Purchase(stop, gallons, gallons * prices[i], fuel, target))
            fuel = target
        previous = stop.mile
    fuel -= (distance_miles - previous) / MPG
    return FuelPlan(
        consumed,
        sum((purchase.gallons for purchase in purchases), Decimal(0)),
        fuel,
        sum((purchase.cost for purchase in purchases), Decimal(0)),
        tuple(purchases),
    )
