"""Context masks layered on the unchanged native habitat strata."""
import argparse
import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.windows import bounds, transform
from scipy.ndimage import binary_dilation, distance_transform_edt, uniform_filter
from shapely import make_valid
from shapely.ops import unary_union

from build_spatial import write
from prepare_reference_layers import fingerprint
from prepare_water_coast import polygons

STRIDE = 1572864 * 32
FLAGS = {
    "alpine": 1, "subalpine": 2, "satoyama": 4, "island": 8,
    "marsh-near": 32, "building": 64,
    "building-near": 128, "urban-building-near": 256, "urban-disturbed": 512,
}
SUBALPINE = ("コケモモ－トウヒクラス域自然植生", "コケモモ－トウヒクラス域代償植生")
ALPINE = "高山帯自然植生域"
MARSH_EXCLUDED = ("湿原・河川・池沼植生", "塩沼地植生")
REGIONS = ("hokkaido", "tohoku", "kanto", "chubu", "kinki", "chugoku", "shikoku", "kyushu", "okinawa")


def prepare(args):
    license_items = json.loads(args.license.read_bytes())["items"]
    if len(license_items) != 8 or any("creativecommons.org/licenses/by/4.0" not in r["license"] for r in license_items):
        raise ValueError("Missing license evidence for the eight vegetation blocks")
    args.out.mkdir(parents=True, exist_ok=False)
    zone_sql = ",".join(f"'{z}'" for z in (ALPINE, *SUBALPINE))
    marsh_sql = ",".join(f"'{z}'" for z in MARSH_EXCLUDED)
    where = (f"veg_zone IN ({zone_sql}) OR legend_nm = '造成地' OR "
             f"((legend_nm LIKE '%湿原%' OR legend_nm LIKE '%ミズゴケ%') AND legend_nm NOT IN ({marsh_sql}))")
    source_rows = []
    for region in REGIONS:
        source = args.vectors / region / "vegetation.gpkg"
        frame = gpd.read_file(source, columns=["veg_zone", "legend_nm"], where=where)
        if frame.crs is None:
            raise ValueError(f"Unknown vegetation CRS: {region}")
        frame = frame.to_crs(4326)
        frame["context"] = np.select(
            [frame.veg_zone.eq(ALPINE), frame.veg_zone.isin(SUBALPINE), frame.legend_nm.eq("造成地")],
            [FLAGS["alpine"], FLAGS["subalpine"], FLAGS["urban-disturbed"]],
            default=FLAGS["marsh-near"],
        )
        invalid = ~frame.geometry.is_valid
        frame.loc[invalid, "geometry"] = frame.loc[invalid, "geometry"].map(
            lambda g: unary_union(list(polygons(make_valid(g)))) if g is not None else None)
        frame = frame.loc[frame.geometry.notna() & ~frame.geometry.is_empty, ["context", "geometry"]]
        if not frame.geometry.is_valid.all() or not frame.geom_type.isin(("Polygon", "MultiPolygon")).all():
            raise ValueError(f"Expected valid vegetation polygons: {region}")
        target = args.out / f"{region}.fgb"
        frame.to_file(target, driver="FlatGeobuf")
        source_rows.append({"region": region, "input": fingerprint(source), "output": fingerprint(target),
                            "counts": {int(k): int(n) for k, n in frame.context.value_counts().items()},
                            "repairedOrEmpty": int(invalid.sum())})
        print(region, len(frame), flush=True)
    write(args.out / "sources.json", {"vegetation": license_items, "inputs": source_rows})


def neighbourhood(mask, sampling, radius=250):
    size = tuple(2 * round(radius / metres) + 1 for metres in sampling)
    return uniform_filter(mask.astype(np.float32), size=size, mode="constant")


def near(mask, sampling, metres):
    if not np.any(mask):
        return mask
    return distance_transform_edt(~mask, sampling=sampling) <= metres


def landscape(cover, coast, veg, sampling):
    forest = np.isin(cover, (6, 7, 8, 9, 11))
    farm = np.isin(cover, (3, 4))
    developed = cover == 2
    forest_capable = neighbourhood(forest, sampling) >= .10
    farmer_capable = neighbourhood(farm, sampling) >= .10
    built_share = neighbourhood(developed, sampling)
    satoyama = forest_capable & farmer_capable & (built_share < .20)

    # Use explicit inland marsh vegetation or a wetland reaching such vegetation.
    marsh_vegetation = (veg & FLAGS["marsh-near"] != 0) & (coast == 0)
    marsh = marsh_vegetation | ((cover == 13) & near(marsh_vegetation, sampling, 50) & (coast == 0))
    disturbed = (veg & FLAGS["urban-disturbed"] != 0) & (built_share >= .20)
    result = veg & (FLAGS["alpine"] | FLAGS["subalpine"])
    for name, mask in (("satoyama", satoyama),
                       ("marsh-near", near(marsh, sampling, 100) & ~marsh),
                       ("urban-disturbed", disturbed)):
        result |= np.where(mask, FLAGS[name], 0).astype(np.uint16)
    return result


def context_flags(cover, coast, window, affine, source, region, sampling):
    frame = gpd.read_file(Path(source) / f"{region}.fgb", columns=["context"], bbox=bounds(window, affine))
    if frame.crs is None or frame.crs.to_epsg() != 4326 or not frame.context.isin(FLAGS.values()).all():
        raise ValueError("Unexpected context vegetation input")
    # Alpine takes precedence in rare source overlaps. Other overlaps remain independent.
    grid = np.zeros(cover.shape, dtype=np.uint16)
    affine = transform(window, affine)
    for code in (FLAGS["subalpine"], FLAGS["alpine"], FLAGS["marsh-near"], FLAGS["urban-disturbed"]):
        geometries = frame.loc[frame.context == code, "geometry"]
        if len(geometries):
            bit = rasterize(geometries, out_shape=cover.shape, transform=affine, dtype="uint8") != 0
            if code == FLAGS["alpine"]:
                grid[bit] &= 65535 ^ FLAGS["subalpine"]
            grid[bit] |= code
    result = landscape(cover, coast, grid, sampling)
    buildings = Path(source) / "buildings"
    if buildings.is_dir():
        with rasterio.open(buildings / f"{region}.tif") as dataset:
            if dataset.crs.to_epsg() != 4326 or not affine.almost_equals(transform(window, dataset.transform)):
                raise ValueError("Building data are not aligned to the land cover")
            footprint = dataset.read(1, window=window, boundless=True, fill_value=0) == 1
        around = near(footprint, sampling, 100)
        urban = neighbourhood(footprint, sampling) >= .10
        for name, mask in (("building", footprint), ("building-near", around), ("urban-building-near", around & urban)):
            result |= np.where(mask, FLAGS[name], 0).astype(np.uint16)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("vectors", "license", "out"):
        parser.add_argument("--" + name, type=Path, required=True)
    prepare(parser.parse_args())
