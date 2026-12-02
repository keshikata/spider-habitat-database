"""Extract sea-facing outlines from the approved administrative-area input."""
import argparse
import hashlib
import json
from pathlib import Path

import geopandas as gpd
from shapely import make_valid, union_all
from shapely.geometry import LineString, Polygon

from build_spatial import write


def polygons(geometry):
    if geometry is None or geometry.is_empty:
        return
    if geometry.geom_type == "Polygon":
        yield geometry
    elif geometry.geom_type in {"MultiPolygon", "GeometryCollection"}:
        for child in geometry.geoms:
            yield from polygons(child)


def make_coast(archive, output):
    source = "zip://" + archive.resolve().as_posix() + "!N03-20250101_prefecture.shp"
    frame = gpd.read_file(source, columns=["N03_007"])
    if frame.crs is None or frame.crs.to_epsg() != 6668 or frame["N03_007"].str[:2].nunique() != 47:
        raise ValueError("Expected 47 prefectures in N03 2025 JGD2011")
    print("Dissolving N03 prefecture boundaries", flush=True)
    land = union_all([part for geom in frame.to_crs(4326).geometry
                      for part in polygons(make_valid(geom))])
    # Fill interior holes before dissolving again so islands in lakes do not form a coast.
    surface = union_all([Polygon(part.exterior) for part in polygons(land)])
    outlines = [part.exterior for part in polygons(surface)]
    if not outlines or any(not line.is_valid for line in outlines):
        raise ValueError("Invalid dissolved outlines")
    output.mkdir(parents=True, exist_ok=True)
    pieces = []
    for ring in outlines:
        xy = list(ring.coords)
        pieces.extend(LineString(xy[k:k+513]) for k in range(0, len(xy)-1, 512))
    gpd.GeoDataFrame(geometry=pieces, crs=4326).to_file(output/"coast-index.fgb", driver="FlatGeobuf")
    with archive.open("rb") as file:
        checksum = hashlib.file_digest(file, "sha256").hexdigest()
    write(output/"coast-source.json", {
        "input": "N03-20250101_GML.zip", "sha256": checksum, "crs": "EPSG:4326",
        "outlines": len(outlines), "method": "dissolved-outer-rings-v1",
        "source": "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html",
        "license": "CC BY 4.0",
    })
    print(json.dumps({"outlines": len(outlines), "output": str(output)}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    make_coast(args.archive, args.output)
