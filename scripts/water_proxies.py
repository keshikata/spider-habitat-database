"""Distance bands for coastal outlines and river-like classified water."""
import math
from pathlib import Path

import geopandas as gpd
import numpy as np
from rasterio.features import rasterize
from rasterio.windows import bounds, transform
from scipy.ndimage import distance_transform_edt, find_objects, label


def river_like_water(water, sampling):
    """Keep connected, elongated water. Treat ambiguous broad water as unknown."""
    accepted = np.zeros(water.shape, dtype=bool)
    if not water.any():
        return accepted
    labels, _ = label(water)
    for index, span in enumerate(find_objects(labels), start=1):
        if span is None:
            continue
        height = (span[0].stop - span[0].start) * sampling[0]
        width = (span[1].stop - span[1].start) * sampling[1]
        if math.hypot(width, height) < 350:
            continue
        component = labels[span] == index
        rows, cols = np.nonzero(component)
        xy = np.vstack((rows * sampling[0], cols * sampling[1]))
        across, along = np.linalg.eigvalsh(np.cov(xy))
        if along < 9 * max(across, 1):
            continue
        # Pad the component so its edges and any holes count as dry ground.
        interior = distance_transform_edt(np.pad(component, 1), sampling=sampling)[1:-1, 1:-1]
        if np.quantile(interior[component], 0.90) <= 150:
            accepted[span] |= component
    return accepted


def proximity_codes(mask, sampling):
    """Code zero means beyond 500 m. An unchanged tile therefore stays valid."""
    if not mask.any():
        return np.zeros(mask.shape, dtype=np.int32)
    distance = distance_transform_edt(~mask, sampling=sampling)
    return 3 - np.searchsorted([100, 250, 500], distance, side="left").astype(np.int32)


def water_proxies(cover, window, affine, source, sampling):
    lines = gpd.read_file(Path(source)/"coast-index.fgb", columns=[], bbox=bounds(window, affine))
    if lines.crs is None or lines.crs.to_epsg() != 4326:
        raise ValueError("Coastline and local terrain grid must use EPSG:4326")
    shore = rasterize(lines.geometry, out_shape=cover.shape, transform=transform(window, affine),
                      all_touched=True, dtype="uint8").astype(bool) if len(lines) else np.zeros(cover.shape, dtype=bool)
    coast = proximity_codes(shore, sampling)
    # Coastal water and estuaries need a separate rule. Keep only inland water here.
    river = proximity_codes(river_like_water((cover == 1) & (coast == 0), sampling), sampling)
    return coast, river
