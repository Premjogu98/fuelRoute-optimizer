from dataclasses import dataclass
from decimal import Decimal
from math import isfinite

METRES_PER_MILE = 1609.344
RANGE_MILES = Decimal(500)
MPG = Decimal(10)
CAPACITY = RANGE_MILES / MPG


@dataclass(frozen=True)
class Point:
    longitude: float
    latitude: float

    def __post_init__(self):
        if not (
            isfinite(self.longitude)
            and isfinite(self.latitude)
            and -180 <= self.longitude <= 180
            and -90 <= self.latitude <= 90
        ):
            raise ValueError("Invalid geographic coordinates.")

    def coordinates(self):
        return [self.longitude, self.latitude]


@dataclass(frozen=True)
class Station:
    opis_id: int
    name: str
    address: str
    city: str
    state: str
    price: Decimal
    point: Point
    source: str


@dataclass(frozen=True)
class Candidate:
    station: Station
    mile: Decimal
    lateral_miles: float
