import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from water_proxies import proximity_codes, river_like_water


class WaterProxyTests(unittest.TestCase):
    def test_elongated_channel_and_broad_lake(self):
        water = np.zeros((180, 220), dtype=bool)
        water[15:155, 15:32] = True
        water[40:145, 80:195] = True
        river = river_like_water(water, (10, 10))
        self.assertTrue(river[15:155, 15:32].all())
        self.assertFalse(river[40:145, 80:195].any())
        self.assertFalse(river[~water].any())

    def test_distances_nest_and_no_target_is_far(self):
        targets = np.zeros((3, 70), dtype=bool)
        self.assertFalse(proximity_codes(targets, (10, 10)).any())
        targets[1, 0] = True
        bands = proximity_codes(targets, (10, 10))
        self.assertEqual([int(bands[1,x]) for x in [0, 10, 11, 25, 26, 50, 51]], [3, 3, 2, 2, 1, 1, 0])
