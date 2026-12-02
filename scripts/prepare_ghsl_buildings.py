"""Read only Japanese land windows from the public JRC building-surface COG."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from datetime import date
from pathlib import Path
from urllib.request import Request, urlopen

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT

from build_spatial import write
from habitat_context import REGIONS
from prepare_reference_layers import fingerprint

SOURCE = ("https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-s/r2023a/54009/10m/2018/"
          "GHS_BUILT_S_E2018_GLOBE_R2023A_54009_10_V1_0.tif")
THRESHOLD = 20


def make_region(args, region):
    target = args.out / f"{region}.tif"
    intermediate = target.with_suffix(".tmp.tif")
    root = args.rasters / region
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="60",
                      GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="2", CPL_VSIL_CURL_CHUNK_SIZE="65536"):
        with rasterio.open(root / "admin_code.tif") as admin, rasterio.open(SOURCE) as cog:
            if (cog.crs.to_authority() != ("ESRI", "54009") or cog.res != (10, 10)
                    or cog.nodata != 255 or cog.dtypes != ("uint8",)):
                raise ValueError("Unexpected JRC Mollweide building-surface product")
            if admin.crs.to_epsg() != 4326:
                raise ValueError(f"Unexpected site CRS: {region}")
            profile = dict(driver="GTiff", count=1, dtype="uint8", width=admin.width, height=admin.height,
                           crs=admin.crs, transform=admin.transform, tiled=True, compress="deflate",
                           blockxsize=1024, blockysize=1024, SPARSE_OK=True)
            land_count = valid_count = building_count = 0
            with WarpedVRT(cog, crs=admin.crs, transform=admin.transform, width=admin.width,
                           height=admin.height, resampling=Resampling.nearest) as source, rasterio.open(
                               intermediate, "w", **profile) as out:
                for _, window in out.block_windows(1):
                    land = admin.read(1, window=window) != 0
                    if not land.any():
                        continue
                    data = source.read(1, window=window)
                    if ((data > 100) & (data != 255)).any():
                        raise ValueError("Unexpected building surface value")
                    building = ((data >= THRESHOLD) & (data <= 100)).astype(np.uint8)
                    if building.any():
                        out.write(building, 1, window=window)
                    land_count += np.count_nonzero(land)
                    valid_count += np.count_nonzero(land & (data != 255))
                    building_count += np.count_nonzero(land & (building != 0))
            if not building_count or valid_count / land_count < .95:
                raise ValueError(f"Insufficient building surface coverage: {region}")
    intermediate.replace(target)
    evidence = {"region": region, "landPixels": int(land_count), "validPixels": int(valid_count),
                "buildingPixels": int(building_count), "output": fingerprint(target)}
    print(json.dumps(evidence), flush=True)
    return evidence


def prepare(args):
    args.out.mkdir(parents=True, exist_ok=False)
    with urlopen(Request(SOURCE, method="HEAD"), timeout=30) as response:
        headers = {k: response.headers[k] for k in ("ETag", "Last-Modified", "Content-Length")}
        if response.headers.get("Accept-Ranges") != "bytes":
            raise ValueError("Expected byte range support")
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        outputs = list(executor.map(lambda region: make_region(args, region), REGIONS))
    write(args.out / "sources.json", {
        "source": "European Commission, Joint Research Centre: GHS-BUILT-S R2023A, 2018",
        "license": "CC BY 4.0", "licenseURL": "https://creativecommons.org/licenses/by/4.0/",
        "catalogURL": "https://registry.opendata.aws/ghs-built-s/",
        "cog": SOURCE, "accessed": date.today().isoformat(), "input": headers, "resampling": "nearest", "minimumSourceBuiltM2": THRESHOLD,
        "outputs": outputs,
    })


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--rasters", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=4)
    prepare(parser.parse_args())
