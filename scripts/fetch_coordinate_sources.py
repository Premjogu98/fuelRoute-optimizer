"""Fetch the public coordinate donor files. The private price file is supplied separately."""

import argparse
import os
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen

MIT = "https://raw.githubusercontent.com/MIT-HSCL/truckstop-resilience/master"
NTAD = (
    "https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/"
    "NTAD_Truck_Stop_Parking/FeatureServer/0/query"
    "?where=1%3D1&outFields=nhs_rest_stop,municipality,state&f=geojson"
    "&orderByFields=OBJECTID&resultRecordCount=1000&resultOffset="
)
SOURCES = {
    "mit-loves.csv": f"{MIT}/Merged_Truck_Stop_Redzone_Data(AutoRecovered).csv",
    "mit-pilot.csv": f"{MIT}/Pilot%20Locations.csv",
    "bts-0.json": f"{NTAD}0",
    "bts-1.json": f"{NTAD}1000",
}
PLACES = "https://data.alltheplaces.xyz/runs/latest/output"
SOURCES.update(
    {
        f"{feed}.geojson": f"{PLACES}/{feed}.geojson"
        for feed in (
            "loves_us",
            "pilot_flying_j",
            "travelcenters_of_america_us",
            "kwik_trip",
            "circle_k",
            "maverik",
            "road_ranger_us",
            "allsups_yesway_us",
            "speedway_us",
            "chevron_us",
            "caseys_general_store_us",
        )
    }
)
MAX_BYTES = 10 * 1024 * 1024


def fetch(url, target):
    request = Request(
        url,
        headers={"User-Agent": "FuelRouteOptimizer/1.0 (offline coordinate import)"},
    )
    with urlopen(request, timeout=40) as response:
        text = response.read(MAX_BYTES + 1)
    if not text or len(text) > MAX_BYTES:
        raise ValueError(f"{target.name}: unexpected download size")
    text.decode("utf-8-sig")
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as stream:
        staging = Path(stream.name)
        try:
            stream.write(text)
            stream.close()
            os.replace(staging, target)
        finally:
            staging.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    args.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    for name, url in SOURCES.items():
        path = args.directory / name
        if not path.exists():
            fetch(url, path)
        print(path)


if __name__ == "__main__":
    main()
